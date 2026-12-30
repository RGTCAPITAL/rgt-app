import type { SupabaseClient } from '@supabase/supabase-js';
import { semVendidos } from '@/lib/conferencia/carregar';
import { buscarPorCnj } from '@/lib/djen/client';
import { mascararCnj, normalizarCnj } from '@/lib/djen/mappers';
import { devedorQueNaoCompra, estadoPeloNome } from '@/lib/djen/devedor-publico';
import { CODIGOS_ALERTA_GRAVE } from '@/lib/djen/red-flags';
import { estadoDoDevedor } from '@/lib/prospeccao/nota';
import { STATUS_NA_FILA } from '@/lib/prospeccao/fila';
import { telefoneParaLigar, type BuscaGravada } from '@/lib/contato/telefone-para-ligar';
import { lerEmLotes, lerTudo } from '@/lib/regras/executar';
import { FALHAS_DO_PROCESSO, type Leitura, TETO_LEITURA_USD } from './analisar';
import { credorConfirmado } from './credor-confere';
import { gastoDesde } from './limites';
import { esperaConta, olhar, type Olhada } from './olhada';
import {
  CAMPOS_OLHADA,
  OLHADA_VALE_MS,
  olhadaDaLinha,
  type ColunasOlhada,
} from './olhada-guardada';
import type { Decisao } from './schema';
import { consultasGuardadas, type EstadoConsulta } from './tribunal';

/**
 * A leitura automática: pega os processos do Banco e passa cada um pela mesma
 * sequência do botão "Analisar" (lib/triagem/ler.ts), gravando em
 * processo_triagens. Desenho e decisões em RGT-OS
 * processes/fluxo-de-desenvolvimento.md (17/12/2026).
 *
 * Ordem (cada passada só começa quando a anterior acaba):
 *   1. "Conferir" que só esperava os dados do tribunal, enquanto houver
 *      consulta à Judit no dia (o tribunal é consultado antes da IA);
 *   2. nunca lidos, pela olhada grátis no texto do Diário (olhada.ts): os
 *      prontos (valor acima do mínimo no texto) são lidos assim que aparecem;
 *      os maduros, só depois que o Banco inteiro foi olhado. Dentro de cada
 *      nível, maior nota primeiro;
 *   3. "Acompanhar" com publicação nova no Diário desde a última leitura;
 *   4. RPV nunca lidas (só de estado: a federal espera a operação só de RPV);
 *   5. nunca lidos com alerta fraco (cessão ou penhora que pode ser só de
 *      parte do crédito): a IA barata tira barato os que são do crédito todo;
 *   6. os crus da passada 2 (Juizado Especial, valor baixo, sentença recente,
 *      e os que parecem já pagos, que a IA barata confirma). Quem ainda espera
 *      a conta ser aprovada não é lido: a olhada volta nele a cada 3 dias.
 * Nunca lê: processo que saiu do Banco (alguém distribuiu ou descartou),
 * alerta forte (vendido, fundo, pago), dívida de município, dívida de estado
 * que não é Alagoas (regra do Renato, 17/12/2026), dívida dos Correios ou da
 * CASAL (30/12/2026), e decisão de pessoa.
 *
 * Para quando:
 *   - meta:   há `metaProntos` "Vale ligar" com telefone esperando a gestão;
 *   - contato: os que têm telefone e os que esperam a busca já enchem a meta:
 *     ler mais só empilharia aprovado sem telefone;
 *   - limite: o gasto do dia chegou no teto da leitura automática;
 *   - erros:  3 falhas seguidas do sistema (sem saldo, IA fora do ar, banco);
 *   - acabou: não sobrou nada para ler;
 *   - tempo/max: a volta terminou, quem chama repete.
 */

/** A linha que reserva o processo enquanto alguém lê. */
export const LENDO = 'lendo';
/** Reserva do robô mais velha que isso é de leitura que morreu (a leitura tem prazo de 5 min). */
export const RESERVA_VALE_MS = 30 * 60_000;
/** Reserva do botão: a página morre em 5 min, então depois de 6 a reserva é de leitura morta. */
export const RESERVA_BOTAO_VALE_MS = 6 * 60_000;
/**
 * Custo que a reserva já nasce carregando, trocado pelo real no fim: leitura
 * que morre no meio continua contando no limite do dia. É o teto da leitura,
 * que analisar.ts não deixa passar (confere o pior custo antes de cada chamada).
 */
export const CUSTO_RESERVA_USD = TETO_LEITURA_USD;
/** Falhas recentes do mesmo processo antes de desistir dele por uma semana. */
export const MAX_TENTATIVAS = 3;
export const JANELA_TENTATIVAS_MS = 7 * 24 * 3600_000;
/** Falha que custou mais que isso não é repetida sozinha: precisa de uma pessoa. */
export const FALHA_CARA_USD = 0.05;
/** "Acompanhar" só é relido com publicação nova e pelo menos isso depois da leitura. */
export const RELER_ACOMPANHAR_MS = 7 * 24 * 3600_000;
/** "Vale ligar" mais velho que isso não conta na meta: ficou parado. */
export const PRONTO_VALE_MS = 7 * 24 * 3600_000;
/** Falhas seguidas do sistema antes de parar a volta. */
export const MAX_ERROS_SEGUIDOS = 3;
/** Marca de decisão tomada por uma pessoa: a leitura automática nunca relê. */
export const MODELO_PESSOA = 'pessoa';
export const ERRO_NAO_GRAVOU = 'A IA leu, mas não deu para guardar o resultado.';

const PAGINA = 200;
/** Alerta grave que pode ser só de parte do crédito (honorários cedidos, penhora parcial). */
const ALERTA_FRACO = ['3a', '8'];
/** Os outros graves: vendido, fundo, pago. A fila nunca lê. */
export const ALERTA_FORTE = [...CODIGOS_ALERTA_GRAVE].filter((c) => !ALERTA_FRACO.includes(c));
const ALERTAS = [...CODIGOS_ALERTA_GRAVE];

export type Parada = 'meta' | 'contato' | 'limite' | 'erros' | 'acabou' | 'tempo' | 'max';

export type LeituraAnterior = {
  id: string;
  decisao: Decisao | null;
  erro: string | null;
  modelo: string;
  custo_usd: number | string;
  criado_por: string | null;
  quem_resolve: string | null;
  /** Da decisão da IA: 'federal', 'estadual'… */
  esfera: string | null;
  devedor: string | null;
  /** Quem a IA disse que é o credor (credor-confere.ts). */
  credor?: string | null;
  /** Da leitura: o processo que a IA quis consultar no tribunal, e se viu os dados ('true'). */
  tribunal_numero?: string | null;
  tribunal_viu?: string | null;
  created_at: string;
};

export type Passada = 'tribunal' | 'novo' | 'acompanhar' | 'rpv' | 'alerta';

export type Candidato = {
  id: string;
  numero_processo: string;
  /** Reler com a IA forte, sem a barata na frente. */
  direto: boolean;
  passada: Passada;
  /** A última decisão quando foi escolhido: se mudar até a reserva, alguém leu antes. */
  ultimaDecisaoId: string | null;
  /** Se der "vale ligar", a gestão consegue distribuir (tem o nome, sem alerta grave). */
  contaNaMeta: boolean;
  /** Passada 2: o que a olhada grátis achou, pra mostrar por que veio nesta ordem. */
  olhada?: Olhada;
  /** Passada 1: o processo (20 dígitos) cuja consulta ao tribunal a releitura usa. */
  cnjTribunal?: string;
};

/** O que as leituras anteriores dizem sobre ler de novo. */
export type Situacao =
  | 'ocupado' // alguém está lendo agora
  | 'bloqueado' // falhou demais, ou falhou caro, ou decisão de pessoa
  | 'novo' // nunca teve decisão
  | 'acompanhar' // última decisão: ainda é cedo
  | 'tribunal' // última decisão: conferir, só faltava o tribunal (uma vez)
  | 'decidido';

const ms = (l: { created_at: string }) => Date.parse(l.created_at);

/** Reserva de alguém que ainda está lendo. A do botão morre antes (a página tem 5 min). */
export function reservaViva(
  l: Pick<LeituraAnterior, 'erro' | 'criado_por' | 'created_at'>,
  agora: number,
): boolean {
  const vale = l.criado_por ? RESERVA_BOTAO_VALE_MS : RESERVA_VALE_MS;
  return l.erro === LENDO && agora - ms(l) < vale;
}

/** Classifica o processo pelas leituras que ele já teve (em ordem de data). */
export function situacao(anteriores: LeituraAnterior[], agora: number): Situacao {
  if (anteriores.some((l) => reservaViva(l, agora))) return 'ocupado';

  let ultima = -1;
  anteriores.forEach((l, i) => {
    if (l.decisao) ultima = i;
  });
  const falhas = anteriores.slice(ultima + 1).filter((l) => l.erro);
  // Reserva que morreu conta como tentativa, mas não como falha cara: pode ter
  // morrido antes de gastar (o custo dela é só a estimativa). A falha do
  // próprio processo já para abaixo; a do sistema (IA fora, demora) que saiu
  // cara espera a janela e tenta mais uma vez. Duas caras, para.
  const caras = falhas.filter((l) => l.erro !== LENDO && Number(l.custo_usd) > FALHA_CARA_USD);
  const cara = caras.length >= 2 || caras.some((l) => agora - ms(l) < JANELA_TENTATIVAS_MS);
  const doProcesso = falhas.some((l) => l.erro !== null && FALHAS_DO_PROCESSO.has(l.erro));
  const recentes = falhas.filter((l) => agora - ms(l) < JANELA_TENTATIVAS_MS).length;
  if (cara || doProcesso || recentes >= MAX_TENTATIVAS) return 'bloqueado';

  if (ultima < 0) return 'novo';
  const d = anteriores[ultima];
  if (d.modelo === MODELO_PESSOA) return 'bloqueado';
  if (d.decisao === 'ACOMPANHAR') return 'acompanhar';
  if (d.decisao === 'CONFERIR' && d.quem_resolve === 'dados_do_tribunal') {
    // A IA viu os dados do tribunal e mesmo assim pediu: reler daria o mesmo.
    if (d.tribunal_viu === 'true') return 'decidido';
    const vezes = anteriores.filter(
      (l) => l.decisao === 'CONFERIR' && l.quem_resolve === 'dados_do_tribunal',
    ).length;
    return vezes === 1 ? 'tribunal' : 'decidido';
  }
  return 'decidido';
}

export const ultimaDecisao = (anteriores: LeituraAnterior[]) =>
  [...anteriores].reverse().find((l) => l.decisao) ?? null;

export type LinhaBanco = {
  id: string;
  numero_processo: string;
  esfera: string | null;
  ente_devedor_nome: string | null;
  tribunal: string | null;
  cedente_nome_provavel: string | null;
  tipo_requisicao: string | null;
  red_flags: string[];
  numero_precatorio?: string | null;
  qtd_rps?: number;
} & ColunasOlhada;

export const CAMPOS_BANCO = `id, numero_processo, esfera, ente_devedor_nome, tribunal, cedente_nome_provavel, tipo_requisicao, red_flags, numero_precatorio, qtd_rps, ${CAMPOS_OLHADA}`;

/** Passadas 2, 4 e 5: uma página do Banco na ordem da nota. */
function paginaDoBanco(sb: SupabaseClient, passada: 'novo' | 'rpv' | 'alerta', de: number) {
  let q = sb
    .from('prospeccao_precatorios')
    .select(CAMPOS_BANCO)
    .in('status', [...STATUS_NA_FILA]);
  if (passada === 'alerta') {
    q = q.overlaps('red_flags', ALERTA_FRACO).not('red_flags', 'ov', `{${ALERTA_FORTE.join(',')}}`);
  } else {
    q = q.not('red_flags', 'ov', `{${ALERTAS.join(',')}}`);
    // Uma chamada `.or` só: duas na mesma consulta não são confiáveis no PostgREST.
    q =
      passada === 'rpv'
        ? q.eq('tipo_requisicao', 'RPV')
        : q.or('tipo_requisicao.is.null,tipo_requisicao.neq.RPV');
  }
  return q
    .order('nota_processo', { ascending: false })
    .order('valor_face', { ascending: false, nullsFirst: false })
    .order('id')
    .range(de, de + PAGINA - 1)
    .returns<LinhaBanco[]>();
}

/** Processo que a fila pode ler nesta passada. */
export function serve(l: LinhaBanco, passada: Passada): boolean {
  if (l.esfera === 'Municipal') return false;
  if (devedorQueNaoCompra(l.ente_devedor_nome)) return false;
  if (l.red_flags.some((c) => ALERTA_FORTE.includes(c))) return false;
  // De estado, só Alagoas (pelo devedor ou, sem ele, pelo tribunal estadual).
  // Sem como saber, a IA descobre lendo.
  if (l.esfera === 'Estadual' && estadoDoDevedor(l) === 'outro') return false;
  // Sem devedor num TJ de fora de Alagoas: é do Estado ou de um município dele.
  if (!l.esfera && /^TJ/.test(l.tribunal ?? '') && estadoDoDevedor(l) === 'outro') return false;
  // O Renato quer comprar RPV federal numa operação à parte (30/12/2026): até ela
  // existir, fica guardada sem gastar leitura.
  if (passada === 'rpv' && l.esfera === 'Federal') return false;
  return true;
}

/** Dívida do Estado de Alagoas, que tem mínimo menor. */
export const deAlagoas = (l: LinhaBanco) =>
  l.esfera !== 'Federal' && estadoDoDevedor(l) === 'alagoas';

/** Se der "vale ligar", aparece pra gestão distribuir: tem o nome e nenhum alerta grave. */
export const contaNaMeta = (l: LinhaBanco) =>
  Boolean(l.cedente_nome_provavel?.trim()) && !l.red_flags.some((c) => ALERTAS.includes(c));

const CAMPOS_LEITURA =
  'id, prospeccao_id, decisao, erro, modelo, custo_usd, created_at, criado_por, quem_resolve:resultado->>quem_resolve, esfera:resultado->>esfera, devedor:resultado->>devedor, credor:resultado->>credor, tribunal_numero:resultado->tribunal->>numero, tribunal_viu:resultado->tribunal->>viu_dados';

export async function leiturasDe(
  sb: SupabaseClient,
  ids: string[],
): Promise<Map<string, LeituraAnterior[]>> {
  const linhas = await lerEmLotes<LeituraAnterior & { prospeccao_id: string }>(
    'leituras anteriores',
    ids,
    (lote, de, ate) =>
      sb
        .from('processo_triagens')
        .select(CAMPOS_LEITURA)
        .in('prospeccao_id', lote)
        .order('created_at')
        .order('id')
        .range(de, ate),
  );
  const porProcesso = new Map<string, LeituraAnterior[]>();
  for (const l of linhas) {
    const lista = porProcesso.get(l.prospeccao_id) ?? [];
    lista.push(l);
    porProcesso.set(l.prospeccao_id, lista);
  }
  return porProcesso;
}

/** Processos que já tiveram alguma leitura com esta decisão. */
async function idsComDecisao(sb: SupabaseClient, decisao: Decisao): Promise<string[]> {
  const linhas = await lerTudo<{ prospeccao_id: string }>(`processos com ${decisao}`, (de, ate) =>
    sb
      .from('processo_triagens')
      .select('id, prospeccao_id')
      .eq('decisao', decisao)
      .order('id')
      .range(de, ate),
  );
  return [...new Set(linhas.map((l) => l.prospeccao_id))];
}

/** As linhas desses ids que ainda estão no Banco e o credor não vendeu, na ordem da nota. */
async function noBanco(sb: SupabaseClient, ids: string[]): Promise<LinhaBanco[]> {
  const linhas = await lerEmLotes<LinhaBanco & { nota: number }>(
    'processos no banco',
    ids,
    (lote, de, ate) =>
      sb
        .from('prospeccao_precatorios')
        .select(`${CAMPOS_BANCO}, nota:nota_processo`)
        .in('id', lote)
        .in('status', [...STATUS_NA_FILA])
        .order('id')
        .range(de, ate),
  );
  return semVendidos(
    sb,
    linhas.sort((a, b) => b.nota - a.nota),
  );
}

export type OpcoesCandidatos = {
  /**
   * Consultas à Judit que ainda cabem hoje pra leitura automática. A passada 1
   * solta no máximo esse número de quem vai pagar (e desconta aqui, que é
   * compartilhado: a fila é refeita no fim da volta e um contador local
   * voltaria cheio). Sem isto (tribunal desligado), pula a passada 1.
   */
  vagasTribunal?: { n: number };
  /** Saiu publicação no Diário depois de `desde` (ISO)? Sem isto, pula a passada 3. */
  publicacaoNova?: (numero: string, desde: string) => Promise<boolean>;
  /**
   * O que já existe da consulta ao tribunal de cada processo (20 dígitos). Com
   * isto, a passada 1 só desconta vaga de quem vai pagar e pula consulta travada.
   */
  consultasDoTribunal?: (cnjs: string[]) => Promise<Map<string, EstadoConsulta>>;
  /**
   * Consultas ao Diário por volta na passada 3 (cada uma espera uns 3 s pelo
   * limite do Diário): passado isso, a volta segue pras passadas 4 e 5 e a
   * próxima volta continua de onde parou.
   */
  maxConferenciasDiario?: number;
  /**
   * A olhada grátis no texto do Diário, que ordena a passada 2. Sem isto, a
   * passada 2 segue só a nota do Banco.
   */
  olhar?: (p: { id: string; numero: string; deAlagoas: boolean }) => Promise<Olhada | null>;
  /** Conta as consultas ao Diário feitas (a volta andou mesmo sem ler nada). */
  conferidos?: { n: number };
};

const MAX_CONFERENCIAS_DIARIO = 10;

/** Dia (AAAA-MM-DD) em Brasília de uma data ISO. */
export function diaEmBrasilia(iso: string | number): string {
  return new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

/**
 * Grátis: consulta o Diário. Conta a publicação do mesmo dia da leitura (pode
 * ter saído depois dela): no pior caso, uma releitura a mais. Sem resposta =
 * não relê (não gasta à toa).
 */
export async function publicacaoNovaNoDiario(numero: string, desde: string): Promise<boolean> {
  try {
    const pubs = await buscarPorCnj(normalizarCnj(numero));
    const dia = diaEmBrasilia(desde);
    return pubs.some((p) => p.dataDisponibilizacao.slice(0, 10) >= dia);
  } catch {
    return false;
  }
}

/**
 * "Acompanhar" já conferido hoje sem publicação nova: não pergunta de novo ao
 * Diário nas outras voltas do dia (o servidor fica de pé a noite toda).
 * Chave: processo + decisão; valor: o dia da conferência.
 */
const semNovidadeHoje = new Map<string, string>();

/**
 * O que a olhada grátis já viu nesta sessão, pra não perguntar de novo ao
 * Diário. O que vale entre sessões é o que está no Banco (olhada-guardada.ts);
 * isto cobre a simulação, que não grava.
 */
const olhadas = new Map<string, { o: Olhada; em: number }>();
/** Tantas seguidas sem resposta = o Diário caiu: para a volta em vez de ler às cegas. */
const MAX_SEM_RESPOSTA = 3;

/** Grátis: olha o texto no Diário, sem gravar (a simulação). null = o Diário não respondeu. */
export async function olharNoDiario(p: {
  id: string;
  numero: string;
  deAlagoas: boolean;
}): Promise<Olhada | null> {
  try {
    return olhar(await buscarPorCnj(normalizarCnj(p.numero)), p.deAlagoas);
  } catch (e) {
    console.error('[olhada] Diário não respondeu:', e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Passada 2 na ordem da olhada. Solta os prontos (nível 1) assim que aparecem
 * e devolve os outros em `espera`. `completa` = todos foram olhados: antes
 * disso, ler um maduro seria gastar com ele na frente de um pronto.
 */
export async function* prontosPrimeiro<T extends { id: string }>(
  novos: AsyncIterable<T>,
  ver: (p: T) => Promise<Olhada | null>,
  parar: () => boolean,
  espera: { maduros: [T, Olhada][]; crus: [T, Olhada][]; completa: boolean },
  agora: number,
): AsyncGenerator<[T, Olhada]> {
  let semResposta = 0;
  for await (const p of novos) {
    const guardada = olhadas.get(p.id);
    let o = guardada && agora - guardada.em < OLHADA_VALE_MS ? guardada.o : null;
    if (!o) {
      if (parar()) return;
      o = await ver(p);
      if (o) {
        semResposta = 0;
        olhadas.set(p.id, { o, em: agora });
      } else {
        // Sem guardar: a próxima volta olha de novo. Um só não trava a fila.
        if (++semResposta >= MAX_SEM_RESPOSTA) throw new Error('olhada: o Diário não responde');
        o = { nivel: 2, motivo: 'o Diário não respondeu à olhada' };
      }
    }
    if (o.nivel === 1) yield [p, o];
    else (o.nivel === 2 ? espera.maduros : espera.crus).push([p, o]);
  }
  espera.completa = !parar();
}

/**
 * Passada 1: o tribunal não devolveu dados hoje (resposta que não veio,
 * pedido recusado, limite). Tenta uma vez por dia. Quem marca é quem tentou
 * de verdade (a rota), não a escolha da fila: a simulação não marca.
 */
const tribunalSemRespostaHoje = new Map<string, string>();

/** A pré-consulta da passada 1 voltou sem dados: só tenta de novo amanhã. */
export function tribunalSemResposta(prospeccaoId: string, agora: number = Date.now()): void {
  tribunalSemRespostaHoje.set(prospeccaoId, diaEmBrasilia(agora));
}

/**
 * O mesmo processo pode estar em duas linhas do Banco (planilhas de lotes
 * diferentes). Esta não é lida se: nunca foi lida e outra já foi (ou está
 * sendo, ou falhou); ou outra está sendo lida agora; ou as duas já foram
 * lidas e a outra tem a decisão mais nova (empate: a de menor id segue).
 */
export async function lidoNoutraLinha(
  sb: SupabaseClient,
  agora: number,
  l: LinhaBanco,
  minhas: LeituraAnterior[],
): Promise<boolean> {
  const cnj = normalizarCnj(l.numero_processo);
  if (cnj.length !== 20) return false;
  const formas = [...new Set([l.numero_processo, cnj, mascararCnj(cnj)])];
  const { data, error } = await sb
    .from('prospeccao_precatorios')
    .select('id')
    .in('numero_processo', formas)
    .neq('id', l.id)
    .returns<{ id: string }[]>();
  if (error) throw new Error(`fila de leitura: ${error.message}`);
  if (!data?.length) return false;
  const ant = await leiturasDe(
    sb,
    data.map((x) => x.id),
  );
  const minha = ultimaDecisao(minhas);
  return data.some((x) => {
    const delas = ant.get(x.id) ?? [];
    const s = situacao(delas, agora);
    if (s === 'novo') return false;
    if (!minha || s === 'ocupado') return true;
    const dela = ultimaDecisao(delas);
    if (!dela) return false;
    return ms(dela) > ms(minha) || (ms(dela) === ms(minha) && x.id < l.id);
  });
}

/**
 * Os próximos a ler, passada por passada. Preguiçoso: só busca a página
 * seguinte quando a anterior acabou. `parar` é conferido antes de cada página
 * e de cada consulta ao Diário: a volta tem tempo marcado.
 */
export async function* candidatos(
  sb: SupabaseClient,
  agora: number,
  o: OpcoesCandidatos,
  parar: () => boolean = () => false,
): AsyncGenerator<Candidato> {
  const comoCandidato = (l: LinhaBanco, ant: LeituraAnterior[], passada: Passada): Candidato => ({
    id: l.id,
    numero_processo: l.numero_processo,
    direto: passada === 'tribunal',
    passada,
    ultimaDecisaoId: ultimaDecisao(ant)?.id ?? null,
    contaNaMeta: contaNaMeta(l),
  });

  const hoje = diaEmBrasilia(agora);

  // 1. Conferir que só esperava o tribunal. Roda mesmo sem vaga: quem já tem
  // a consulta paga (pronta ou esperando a resposta) lê de graça.
  const vagas = o.vagasTribunal;
  if (vagas) {
    const linhas = (await noBanco(sb, await idsComDecisao(sb, 'CONFERIR'))).filter((l) =>
      serve(l, 'tribunal'),
    );
    const ant = await leiturasDe(
      sb,
      linhas.map((l) => l.id),
    );
    const daVez = linhas.filter((l) => {
      const a = ant.get(l.id) ?? [];
      return situacao(a, agora) === 'tribunal' && !devedorQueNaoCompra(ultimaDecisao(a)?.devedor);
    });
    // O número que a IA quis consultar (pode ser o processo de origem citado).
    const cnjDe = (l: LinhaBanco) =>
      ultimaDecisao(ant.get(l.id) ?? [])?.tribunal_numero || normalizarCnj(l.numero_processo);
    const consultas = o.consultasDoTribunal
      ? await o.consultasDoTribunal([...new Set(daVez.map(cnjDe))])
      : new Map<string, EstadoConsulta>();
    for (const l of daVez) {
      if (parar()) return;
      const a = ant.get(l.id) ?? [];
      const cnjTribunal = cnjDe(l);
      const consulta = consultas.get(cnjTribunal);
      if (consulta === 'travada') continue;
      if (tribunalSemRespostaHoje.get(l.id) === hoje) continue;
      // Só quem ainda não tem consulta vai pagar: os outros leem de graça.
      const paga = consulta === undefined;
      if (paga && vagas.n <= 0) continue;
      if (await lidoNoutraLinha(sb, agora, l, a)) continue;
      if (paga) vagas.n--;
      yield { ...comoCandidato(l, a, 'tribunal'), cnjTribunal };
    }
  }

  /** Nunca lidos desta passada, página por página, na ordem da nota. */
  async function* novosDoBanco(
    passada: 'novo' | 'rpv' | 'alerta',
  ): AsyncGenerator<{ id: string; l: LinhaBanco; a: LeituraAnterior[] }> {
    for (let de = 0; ; de += PAGINA) {
      if (parar()) return;
      const { data, error } = await paginaDoBanco(sb, passada, de);
      if (error) throw new Error(`fila de leitura: ${error.message}`);
      const linhas = await semVendidos(
        sb,
        (data ?? []).filter((l) => serve(l, passada)),
      );
      const ant = await leiturasDe(
        sb,
        linhas.map((l) => l.id),
      );
      for (const l of linhas) {
        const a = ant.get(l.id) ?? [];
        if (situacao(a, agora) === 'novo') yield { id: l.id, l, a };
      }
      if ((data ?? []).length < PAGINA) return;
    }
  }

  type Novo = { id: string; l: LinhaBanco; a: LeituraAnterior[] };
  const espera = {
    maduros: [] as [Novo, Olhada][],
    crus: [] as [Novo, Olhada][],
    completa: false,
  };
  const soltar = async function* (lista: Iterable<[Novo, Olhada]>): AsyncGenerator<Candidato> {
    for (const [{ l, a }, olhada] of lista) {
      if (parar()) return;
      if (await lidoNoutraLinha(sb, agora, l, a)) continue;
      yield { ...comoCandidato(l, a, 'novo'), olhada };
    }
  };

  // 2, 4 e 5 varrem o Banco na ordem da nota; a 3 vai entre a 2 e a 4.
  for (const passada of ['novo', 'acompanhar', 'rpv', 'alerta'] as const) {
    if (passada === 'acompanhar') {
      if (!o.publicacaoNova) continue;
      const linhas = (await noBanco(sb, await idsComDecisao(sb, 'ACOMPANHAR'))).filter((l) =>
        serve(l, passada),
      );
      const ant = await leiturasDe(
        sb,
        linhas.map((l) => l.id),
      );
      let conferencias = 0;
      for (const l of linhas) {
        const a = ant.get(l.id) ?? [];
        if (situacao(a, agora) !== 'acompanhar') continue;
        const ultima = ultimaDecisao(a)!;
        // A IA já disse que quem deve não serve: esperar não muda isso.
        if (ultima.esfera === 'municipal') continue;
        if (ultima.esfera === 'estadual' && estadoPeloNome(ultima.devedor) === 'outro') continue;
        if (devedorQueNaoCompra(ultima.devedor)) continue;
        if (agora - ms(ultima) < RELER_ACOMPANHAR_MS) continue;
        const chave = `${l.id}:${ultima.id}`;
        if (semNovidadeHoje.get(chave) === hoje) continue;
        if (parar()) return;
        // Antes do Diário: a outra linha do mesmo processo é a que segue.
        if (await lidoNoutraLinha(sb, agora, l, a)) {
          semNovidadeHoje.set(chave, hoje);
          continue;
        }
        if (conferencias >= (o.maxConferenciasDiario ?? MAX_CONFERENCIAS_DIARIO)) break;
        conferencias++;
        if (o.conferidos) o.conferidos.n++;
        if (!(await o.publicacaoNova(l.numero_processo, ultima.created_at))) {
          semNovidadeHoje.set(chave, hoje);
          continue;
        }
        yield comoCandidato(l, a, 'acompanhar');
      }
      continue;
    }
    const ver = o.olhar;
    if (passada === 'novo' && ver) {
      const prontos = prontosPrimeiro(
        novosDoBanco('novo'),
        async ({ l }) => {
          const guardada = olhadaDaLinha(l, agora);
          if (guardada) return guardada;
          if (o.conferidos) o.conferidos.n++;
          return ver({ id: l.id, numero: l.numero_processo, deAlagoas: deAlagoas(l) });
        },
        parar,
        espera,
        agora,
      );
      for await (const p of prontos) yield* soltar([p]);
      // Falta olhar gente: a próxima volta continua daqui.
      if (!espera.completa) return;
      yield* soltar(espera.maduros);
      continue;
    }
    for await (const { l, a } of novosDoBanco(passada)) {
      if (await lidoNoutraLinha(sb, agora, l, a)) continue;
      yield comoCandidato(l, a, passada);
    }
  }
  // 6. Os crus, quando não sobrou mais nada.
  yield* soltar(espera.crus.filter(([, o]) => !esperaConta(o)));
}

/** O estoque de "Vale ligar" no Banco. */
export type Estoque = {
  /** Dá pra distribuir hoje: tem o telefone do credor. */
  prontos: number;
  /** Aprovado, mas a busca do telefone ainda não foi feita ou falhou. */
  esperando: number;
};

/**
 * Dos aprovados, quem já tem telefone e quem ainda espera a busca. Quem foi
 * buscado e não tem telefone (falecido, não achado, só parente, tribunal sem o
 * CPF) não conta em nenhum: não enche a pasta de ninguém.
 */
export async function separarEstoque(
  sb: SupabaseClient,
  aprovados: { id: string; numero_processo: string }[],
  agora: number,
): Promise<Estoque> {
  const buscas = await lerEmLotes<BuscaGravada & { prospeccao_id: string; erro: string | null }>(
    'contato do estoque',
    aprovados.map((p) => p.id),
    (lote, de, ate) =>
      sb
        .from('contato_buscas')
        .select('id, prospeccao_id, busca_por, encontrado, resultado, erro')
        .in('prospeccao_id', lote)
        .order('created_at', { ascending: false })
        .order('id')
        .range(de, ate),
  );
  // A mesma regra da lista "Prontos para distribuir": vale a última que deu certo.
  const valida = new Map<string, BuscaGravada>();
  const semCpf = new Set<string>();
  for (const b of buscas) {
    if (b.erro === 'sem_cpf' || b.erro === 'cpf_de_outro') semCpf.add(b.prospeccao_id);
    if (!b.erro && !valida.has(b.prospeccao_id)) valida.set(b.prospeccao_id, b);
  }
  const cnj = (p: { numero_processo: string }) => normalizarCnj(p.numero_processo);
  const semBusca = aprovados.filter((p) => !valida.has(p.id));
  const consultas = await consultasGuardadas(sb, [...new Set(semBusca.map(cnj))], agora);

  const prontos = new Set<string>();
  const esperando = new Set<string>();
  for (const p of aprovados) {
    const k = cnj(p) || p.id;
    const b = valida.get(p.id);
    if (b) {
      if (telefoneParaLigar(b).telefone) prontos.add(k);
    } else if (!(semCpf.has(p.id) && consultas.get(cnj(p)) === 'pronta')) esperando.add(k);
  }
  // O mesmo processo em duas linhas do Banco é um credor só.
  for (const k of prontos) esperando.delete(k);
  return { prontos: prontos.size, esperando: esperando.size };
}

/**
 * Quantos "Vale ligar" estão esperando a gestão: a última decisão é BOM, da
 * última semana, o processo ainda está no Banco, tem o nome do credor (sem ele
 * a distribuição recusa) e nenhum alerta grave (a lista "Para distribuir" os
 * esconde). Decisão antiga de estado que não é Alagoas não conta, nem nome do
 * Banco diferente do que a IA leu.
 *
 * `exigeTelefone: false` = a busca de telefone está desligada: todo aprovado
 * conta como pronto, senão a leitura nunca pararia.
 */
export async function estoqueNoBanco(
  sb: SupabaseClient,
  agora: number,
  exigeTelefone: boolean,
): Promise<Estoque> {
  const ids = await idsComDecisao(sb, 'BOM');
  if (ids.length === 0) return { prontos: 0, esperando: 0 };
  const noBanco = await lerEmLotes<
    Pick<LinhaBanco, 'id' | 'numero_processo' | 'numero_precatorio' | 'qtd_rps'> & {
      cedente_nome_provavel: string;
    }
  >('vale ligar no banco', ids, (lote, de, ate) =>
    sb
      .from('prospeccao_precatorios')
      .select('id, numero_processo, numero_precatorio, qtd_rps, cedente_nome_provavel')
      .in('id', lote)
      .in('status', [...STATUS_NA_FILA])
      .not('cedente_nome_provavel', 'is', null)
      .neq('cedente_nome_provavel', '')
      .not('red_flags', 'ov', `{${ALERTAS.join(',')}}`)
      .order('id')
      .range(de, ate),
  );
  const distribuiveis = await semVendidos(sb, noBanco);
  const ant = await leiturasDe(
    sb,
    distribuiveis.map((p) => p.id),
  );
  const prontos = distribuiveis.filter((p) => {
    const u = ultimaDecisao(ant.get(p.id) ?? []);
    if (u?.decisao !== 'BOM' || agora - ms(u) >= PRONTO_VALE_MS) return false;
    // Nome que não bate com a leitura vai pra "Com dúvida": ninguém busca o telefone.
    if (!credorConfirmado(p.cedente_nome_provavel, u.credor)) return false;
    if (devedorQueNaoCompra(u.devedor)) return false;
    return u.esfera !== 'estadual' || estadoPeloNome(u.devedor) !== 'outro';
  });
  if (exigeTelefone) return separarEstoque(sb, prontos, agora);
  // O mesmo processo em duas linhas do Banco é um credor só.
  const unicos = new Set(prontos.map((p) => normalizarCnj(p.numero_processo) || p.id));
  return { prontos: unicos.size, esperando: 0 };
}

/**
 * Todo processo cuja última decisão é "Vale ligar", do mais novo pro mais
 * velho, distribuído ou não, menos o que o credor já vendeu e o que a RGT não
 * compra mais. É a lista de quem a busca só de telefone refaz.
 */
export async function todosValeLigar(
  sb: SupabaseClient,
): Promise<{ id: string; numero: string; credor: string }[]> {
  const ids = await idsComDecisao(sb, 'BOM');
  if (ids.length === 0) return [];
  const ant = await leiturasDe(sb, ids);
  const quando = new Map<string, number>();
  const lido = new Map<string, string | null | undefined>();
  for (const id of ids) {
    const u = ultimaDecisao(ant.get(id) ?? []);
    if (u?.decisao !== 'BOM' || devedorQueNaoCompra(u.devedor)) continue;
    quando.set(id, ms(u));
    lido.set(id, u.credor);
  }
  const linhas = await lerEmLotes<{
    id: string;
    numero_processo: string;
    numero_precatorio: string | null;
    qtd_rps: number;
    cedente_nome_provavel: string;
  }>('vale ligar', [...quando.keys()], (lote, de, ate) =>
    sb
      .from('prospeccao_precatorios')
      .select('id, numero_processo, numero_precatorio, qtd_rps, cedente_nome_provavel')
      .in('id', lote)
      .not('cedente_nome_provavel', 'is', null)
      .neq('cedente_nome_provavel', '')
      .order('id')
      .range(de, ate),
  );
  const daVez = await semVendidos(
    sb,
    linhas
      // Nome do Banco diferente do que a IA leu: uma pessoa confere antes.
      .filter((l) => credorConfirmado(l.cedente_nome_provavel, lido.get(l.id)))
      .sort((a, b) => quando.get(b.id)! - quando.get(a.id)!),
  );
  // O mesmo processo em duas linhas do Banco é um credor só.
  const vistos = new Set<string>();
  return daVez.flatMap((l) => {
    const numero = l.numero_processo.replace(/\D/g, '');
    if (vistos.has(numero)) return [];
    vistos.add(numero);
    return [{ id: l.id, numero, credor: l.cedente_nome_provavel }];
  });
}

export type Reserva =
  { ok: true; id: string } | { ok: false; motivo: 'ocupado' | 'mudou' | 'limite' };

/**
 * Reserva o processo antes de gastar, já com o custo estimado. Confere de
 * novo, com a reserva feita, se ainda faz sentido ler: outra leitura pode ter
 * reservado antes, terminado entre a escolha e agora, ou o gasto do dia (que
 * já soma esta reserva) pode ter passado do limite.
 *
 * `ultimaDecisaoId` undefined = quem pediu foi uma pessoa (o botão), que lê
 * mesmo com decisão; só não lê junto com outra leitura.
 */
export async function reservar(
  sb: SupabaseClient,
  prospeccaoId: string,
  quem: {
    criadoPor: string | null;
    ultimaDecisaoId?: string | null;
    limite?: { usd: number; gastoDoDia: () => Promise<number> };
  },
): Promise<Reserva> {
  const { data: nova, error } = await sb
    .from('processo_triagens')
    .insert({
      prospeccao_id: prospeccaoId,
      erro: LENDO,
      modelo: 'reserva',
      custo_usd: CUSTO_RESERVA_USD,
      criado_por: quem.criadoPor,
    })
    .select('id, created_at')
    .single<{ id: string; created_at: string }>();
  if (error) throw new Error(`reserva: ${error.message}`);

  const largar = async (motivo: 'ocupado' | 'mudou' | 'limite'): Promise<Reserva> => {
    await sb.from('processo_triagens').delete().eq('id', nova.id);
    return { ok: false, motivo };
  };
  try {
    const todas = (await leiturasDe(sb, [prospeccaoId])).get(prospeccaoId) ?? [];
    const agora = Date.now();
    const outras = todas.filter((l) => l.id !== nova.id);
    // Qualquer outra reserva viva: larga. Se duas reservarem no mesmo instante,
    // as duas largam e ninguém lê agora (a fila volta nele depois); o contrário,
    // as duas lendo, gastaria em dobro.
    if (outras.some((l) => reservaViva(l, agora))) return await largar('ocupado');
    if (quem.ultimaDecisaoId !== undefined) {
      // Alguém decidiu desde a escolha, ou o processo travou: a escolha não vale mais.
      if ((ultimaDecisao(outras)?.id ?? null) !== quem.ultimaDecisaoId)
        return await largar('mudou');
      if (situacao(outras, agora) === 'bloqueado') return await largar('mudou');
    }
    // Duas voltas (ou o botão e a volta) ao mesmo tempo não se enxergam na
    // memória: o banco, que já tem esta reserva, decide.
    if (quem.limite && (await quem.limite.gastoDoDia()) > quem.limite.usd + 1e-9)
      return await largar('limite');
    return { ok: true, id: nova.id };
  } catch (e) {
    await sb.from('processo_triagens').delete().eq('id', nova.id);
    throw e;
  }
}

type Campos = {
  decisao: Decisao | null;
  resultado: unknown;
  erro: string | null;
  modelo: string;
  custo_usd: number;
};

/** 'so_custo': o resultado não coube, mas o custo real e a falha ficaram gravados. */
export type Gravacao = 'gravou' | 'so_custo' | 'nao';

const dormir = (msEspera: number) => new Promise((ok) => setTimeout(ok, msEspera));

/**
 * Troca a reserva pelo resultado, insistindo (o dinheiro já foi gasto). Se não
 * der, grava pelo menos o custo real e uma falha: assim o limite do dia vê o
 * gasto e o processo não é lido de novo sozinho (falha cara).
 */
export async function gravarLeitura(
  sb: SupabaseClient,
  reserva: string,
  campos: Campos,
  esperas: readonly number[] = [1_000, 4_000, 15_000],
): Promise<Gravacao> {
  for (let i = 0; ; i++) {
    const { error } = await sb.from('processo_triagens').update(campos).eq('id', reserva);
    if (!error) return 'gravou';
    console.error('[triagem] não gravou a leitura:', error.message, reserva);
    if (i >= esperas.length) break;
    await dormir(esperas[i]);
  }
  const { error } = await sb
    .from('processo_triagens')
    .update({
      decisao: null,
      resultado: null,
      erro: ERRO_NAO_GRAVOU,
      modelo: campos.modelo,
      custo_usd: campos.custo_usd,
    })
    .eq('id', reserva);
  return error ? 'nao' : 'so_custo';
}

/** O resultado de uma leitura, no formato da linha. */
export function camposDaLeitura(leitura: Leitura & { modelo: string }): Campos {
  return {
    decisao: leitura.ok ? leitura.resultado.decisao : null,
    resultado: leitura.ok ? leitura.resultado : null,
    erro: leitura.ok ? null : leitura.erro,
    modelo: leitura.modelo,
    custo_usd: leitura.custoUsd,
  };
}

export type Lido = {
  numero: string;
  passada: Passada;
  decisao: Decisao | null;
  erro: string | null;
  custoUsd: number;
};

export type ResultadoVolta = {
  parou: Parada;
  lidos: Lido[];
  gastoDia: number;
  limiteUsd: number;
  prontos: number;
  /** Aprovados que ainda esperam a busca do telefone. */
  esperando: number;
  meta: number;
};

export type OpcoesVolta = {
  limiteUsdDia: number;
  metaProntos: number;
  /** Só conta como pronto quem tem telefone (a busca de contato está ligada). */
  exigeTelefone?: boolean;
  /** Não começa leitura nova depois disso (as que já começaram terminam). */
  tempoMs: number;
  paralelo: number;
  /** Teto de leituras nesta volta. */
  maxLeituras?: number;
  /**
   * A sequência de leitura de um processo (lib/triagem/ler.ts). null = não
   * leu e não gastou (ex.: o tribunal não respondeu na passada 1): a reserva
   * é desfeita e o processo volta pra fila.
   */
  ler: (c: Candidato) => Promise<(Leitura & { modelo: string }) | null>;
  /** Quem chamou desistiu (fechou a conexão): não começa leitura nova. */
  deveParar?: () => boolean;
  agora?: () => number;
};

/** O que a volta precisa do banco. Separado pra testar sem banco. */
export type BancoDaVolta = {
  gastoDoDia: () => Promise<number>;
  estoque: (agora: number) => Promise<Estoque>;
  candidatos: (agora: number, parar: () => boolean) => AsyncGenerator<Candidato>;
  reservar: (c: Candidato) => Promise<Reserva>;
  gravar: (reserva: string, campos: Campos) => Promise<Gravacao>;
  largar: (reserva: string) => Promise<void>;
};

export function bancoDaVolta(
  sb: SupabaseClient,
  inicioDoDia: string,
  o: OpcoesCandidatos,
  limiteUsdDia: number,
  exigeTelefone: boolean,
): BancoDaVolta {
  const gastoDoDia = () => gastoDesde(sb, inicioDoDia);
  return {
    gastoDoDia,
    estoque: (agora) => estoqueNoBanco(sb, agora, exigeTelefone),
    candidatos: (agora, parar) => candidatos(sb, agora, o, parar),
    reservar: (c) =>
      reservar(sb, c.id, {
        criadoPor: null,
        ultimaDecisaoId: c.ultimaDecisaoId,
        limite: { usd: limiteUsdDia, gastoDoDia },
      }),
    gravar: (reserva, campos) => gravarLeitura(sb, reserva, campos),
    largar: async (reserva) => {
      await sb.from('processo_triagens').delete().eq('id', reserva);
    },
  };
}

/**
 * Uma volta da leitura automática. Não lança por causa de um processo: falha
 * de leitura vira linha com erro. Só lança se nem o gasto do dia dá pra saber.
 */
export async function rodarVolta(banco: BancoDaVolta, o: OpcoesVolta): Promise<ResultadoVolta> {
  const agora = o.agora ?? Date.now;
  const inicio = agora();
  const lidos: Lido[] = [];
  // O gasto do banco já inclui as reservas de outras leituras em andamento.
  let gastoDia = await banco.gastoDoDia();
  let { prontos, esperando } = await banco.estoque(inicio);
  let iniciadas = 0;
  /** Leituras com verba separada (escolhendo, reservando ou lendo). */
  let emAndamento = 0;
  let errosSeguidos = 0;
  let parou: Parada | null = null;
  const tentados = new Set<string>();
  // O mesmo processo pode estar em duas linhas do Banco (planilhas diferentes).
  const numeros = new Set<string>();

  const acabouOTempo = () => agora() - inicio >= o.tempoMs || Boolean(o.deveParar?.());
  let fila = banco.candidatos(inicio, acabouOTempo);
  let varreuDeNovo = false;
  let filaAcabou = false;
  let filaQuebrou = false;

  /** Por que não começar outra leitura agora, ou null se pode. */
  const motivoParaParar = (): Parada | null => {
    if (parou === 'acabou' || parou === 'erros') return parou;
    if (prontos >= o.metaProntos) return 'meta';
    if (prontos + esperando >= o.metaProntos) return 'contato';
    if (gastoDia + CUSTO_RESERVA_USD > o.limiteUsdDia) return 'limite';
    if (errosSeguidos >= MAX_ERROS_SEGUIDOS) return 'erros';
    if (o.maxLeituras !== undefined && iniciadas >= o.maxLeituras) return 'max';
    if (acabouOTempo()) return 'tempo';
    return null;
  };

  /**
   * Limite e máximo vistos com leituras em andamento são estimativa: cada uma
   * conta o teto (e costuma gastar bem menos) e pode nem chegar a ler (outro
   * reservou antes). Quem vê isso só sai; a última a terminar, com a conta
   * certa, é que diz por que a volta parou.
   */
  const sair = (motivo: Parada) => {
    if ((motivo === 'limite' || motivo === 'max') && emAndamento > 0) return;
    parou ??= motivo;
  };

  // As leituras andam juntas, mas a escolha do próximo é uma de cada vez: o
  // gerador não pode ser puxado por dois ao mesmo tempo.
  let vez: Promise<unknown> = Promise.resolve();
  const proximo = (): Promise<Candidato | null> => {
    const r = vez.then(async () => {
      for (;;) {
        if (filaAcabou) return null;
        let n: IteratorResult<Candidato>;
        try {
          n = await fila.next();
        } catch (e) {
          filaAcabou = true;
          filaQuebrou = true;
          throw e;
        }
        if (n.done) {
          if (acabouOTempo()) return null;
          // O Banco muda durante a varredura (distribuição, robô): uma linha
          // pode ter escapado. Antes de dizer "acabou", varre mais uma vez.
          if (varreuDeNovo) {
            filaAcabou = true;
            return null;
          }
          varreuDeNovo = true;
          fila = banco.candidatos(agora(), acabouOTempo);
          continue;
        }
        const numero = normalizarCnj(n.value.numero_processo) || n.value.numero_processo;
        if (tentados.has(n.value.id) || numeros.has(numero)) continue;
        tentados.add(n.value.id);
        numeros.add(numero);
        return n.value;
      }
    });
    vez = r.catch(() => undefined);
    return r;
  };

  /** Lê um candidato. true = reservou e a verba separada foi usada. */
  const lerUm = async (c: Candidato): Promise<boolean> => {
    const reserva = await banco.reservar(c);
    if (!reserva.ok) {
      // O banco, que vê todas as leituras do dia, disse que não cabe: para,
      // em vez de tentar o próximo. Se era só estimativa, o fim da volta vê.
      if (reserva.motivo === 'limite') parou ??= 'limite';
      return false;
    }
    let leitura: (Leitura & { modelo: string }) | null;
    try {
      leitura = await o.ler(c);
    } catch (e) {
      console.error('[leitura automática] a leitura lançou:', e);
      leitura = {
        ok: false,
        erro: 'Falha inesperada na leitura.',
        sistemico: true,
        custoUsd: 0,
        modelo: 'leitura-automatica',
      };
    }
    if (!leitura) {
      await banco.largar(reserva.id);
      return false;
    }
    const gravou = await banco.gravar(reserva.id, camposDaLeitura(leitura));
    // A reserva já tinha somado a estimativa. Gravado (ou só o custo), vale o
    // real; sem gravar nada, no banco fica a estimativa, ou o real se for maior.
    gastoDia +=
      gravou === 'nao'
        ? Math.max(0, leitura.custoUsd - CUSTO_RESERVA_USD)
        : leitura.custoUsd - CUSTO_RESERVA_USD;
    const falhaDoSistema = gravou !== 'gravou' || (!leitura.ok && leitura.sistemico === true);
    errosSeguidos = falhaDoSistema ? errosSeguidos + 1 : 0;
    if (leitura.ok && gravou === 'gravou' && leitura.resultado.decisao === 'BOM' && c.contaNaMeta) {
      // O telefone é buscado depois da volta: até lá, espera.
      if (o.exigeTelefone) esperando++;
      else prontos++;
    }
    lidos.push({
      numero: c.numero_processo,
      passada: c.passada,
      decisao: leitura.ok ? leitura.resultado.decisao : null,
      erro: !leitura.ok ? leitura.erro : gravou === 'gravou' ? null : 'não gravou',
      custoUsd: leitura.custoUsd,
    });
    return true;
  };

  const trabalhador = async (): Promise<void> => {
    for (;;) {
      const motivo = motivoParaParar();
      if (motivo) {
        sair(motivo);
        return;
      }
      // Separa a verba antes de esperar o banco: os outros já veem esta leitura.
      gastoDia += CUSTO_RESERVA_USD;
      iniciadas++;
      emAndamento++;
      let usou = false;
      let saiu = false;
      try {
        const c = await proximo();
        if (!c) {
          sair(filaQuebrou ? 'erros' : acabouOTempo() ? 'tempo' : 'acabou');
          saiu = true;
        } else if (acabouOTempo() || errosSeguidos >= MAX_ERROS_SEGUIDOS) {
          // A escolha pode demorar (Diário, páginas): confere de novo antes de gastar.
          sair(acabouOTempo() ? 'tempo' : 'erros');
          saiu = true;
        } else {
          usou = await lerUm(c);
          if (parou) saiu = true;
        }
      } catch (e) {
        // Banco fora do ar no meio: conta como falha do sistema.
        console.error('[leitura automática] falhou:', e);
        errosSeguidos++;
        if (filaQuebrou) sair('erros');
      } finally {
        emAndamento--;
        // Não leu (fila vazia, reserva de outro, erro antes de ler): devolve a verba.
        if (!usou) {
          gastoDia -= CUSTO_RESERVA_USD;
          iniciadas--;
        }
      }
      if (saiu) return;
    }
  };

  await Promise.all(Array.from({ length: Math.max(1, o.paralelo) }, trabalhador));

  // Confere com o banco: o botão pode ter gastado ao mesmo tempo, e as
  // paradas por estimativa podem não valer mais.
  gastoDia = await banco.gastoDoDia().catch(() => gastoDia);
  ({ prontos, esperando } = await banco.estoque(agora()).catch(() => ({ prontos, esperando })));
  // `parou` muda dentro dos trabalhadores: o TypeScript não vê.
  let final = (parou as Parada | null) ?? 'tempo';
  if (final === 'limite' && gastoDia + CUSTO_RESERVA_USD <= o.limiteUsdDia) final = 'tempo';
  if (final === 'meta' && prontos < o.metaProntos) final = 'tempo';
  // Quem saiu aprovado agora ainda vai ter o telefone buscado: a próxima volta
  // reconta. Só para de vez se já começou com a fila do telefone cheia.
  if (
    final === 'contato' &&
    (prontos + esperando < o.metaProntos || lidos.some((l) => l.decisao === 'BOM'))
  )
    final = 'tempo';
  return {
    parou: final,
    lidos,
    gastoDia,
    limiteUsd: o.limiteUsdDia,
    prontos,
    esperando,
    meta: o.metaProntos,
  };
}

/** Os próximos `n` que a fila leria, sem reservar nem gastar (simulação). */
export async function proximosDaFila(
  sb: SupabaseClient,
  n: number,
  o: OpcoesCandidatos,
  agora: number = Date.now(),
  parar?: () => boolean,
): Promise<Candidato[]> {
  const lista: Candidato[] = [];
  for await (const c of candidatos(sb, agora, o, parar)) {
    lista.push(c);
    if (lista.length >= n) break;
  }
  return lista;
}
