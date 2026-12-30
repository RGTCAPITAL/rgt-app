import type { SupabaseClient } from '@supabase/supabase-js';

import { semVendidos } from '@/lib/conferencia/carregar';
import {
  devedorQueNaoCompra,
  normalizarNome,
  soFiscalizaOuRepresenta,
} from '@/lib/djen/devedor-publico';
import { normalizarCnj } from '@/lib/djen/mappers';
import { STATUS_NA_FILA } from '@/lib/prospeccao/fila';
import { lerEmLotes, lerTudo } from '@/lib/regras/executar';
import {
  ALERTA_FORTE,
  CAMPOS_BANCO,
  contaNaMeta,
  deAlagoas,
  gravarLeitura,
  leiturasDe,
  lidoNoutraLinha,
  reservar,
  rodarVolta,
  serve,
  situacao,
  ultimaDecisao,
  type Candidato,
  type Lido,
  type LinhaBanco,
  type OpcoesVolta,
} from '@/lib/triagem/fila-leitura';
import { gastoDesde } from '@/lib/triagem/limites';
import { esperaConta, jaPago, type Olhada } from '@/lib/triagem/olhada';
import {
  faseDaOlhada,
  olhadaDaLinha,
  olharEGuardar,
  valorCitado,
  type OlhadaGuardada,
} from '@/lib/triagem/olhada-guardada';
import { buscaSchema, proximaVez, SEM_ASSUNTO, type Busca, type Devedor } from './busca';

/**
 * A busca programada rodando, em voltas de ~2 min (quem chama repete):
 *   1. encontrar: percorre o Banco, olha cada processo no Diário de graça e
 *      separa os que combinam com a busca, até a quantidade pedida. Os fracos
 *      (Juizado, valor baixo, sentença) só entram se faltarem bons. Já pago
 *      nunca entra, e quem espera a conta, só se a busca pedir essa fase;
 *   2. ler: a IA lê os separados, os mais promissores primeiro, até o limite
 *      do dia da leitura automática. Bateu no limite, continua no dia seguinte.
 * Tudo fica no banco: a volta seguinte continua de onde parou.
 *
 * Só procura no que o robô do Diário já trouxe para o Banco.
 */

const PAGINA = 200;
const HORA_MS = 3600_000;
/** Repetição que perdeu a hora por mais que isso espera a próxima vez. */
export const ATRASO_MAXIMO_MS = 12 * HORA_MS;
/** Tantas seguidas sem resposta = o Diário caiu. */
const MAX_SEM_RESPOSTA = 3;

/** Por que uma busca terminou. O texto de cada um está na tela. */
export type Fim = 'quantidade' | 'acabou' | 'so_busca' | 'pausada' | 'nova_vez';
/** Vai em `parou` com a busca ainda aberta: o dia acabou, continua no outro. */
export const AMANHA = 'amanha';

export type Execucao = { id: string; buscaId: string; iniciadaEm: string; campos: Busca };

/** De quem é a dívida, em uma das opções da tela. null = a RGT não compra. */
export function devedorDe(l: LinhaBanco): Devedor | null {
  if (devedorQueNaoCompra(l.ente_devedor_nome)) return null;
  if (deAlagoas(l)) return 'alagoas';
  const nome = normalizarNome(l.ente_devedor_nome ?? '')
    .toUpperCase()
    .trim();
  if (l.esfera === 'Municipal') return null;
  if (!nome || !l.esfera) return 'nao_identificado';
  const federal = l.esfera === 'Federal';
  if (
    federal &&
    /SEGURO SOCIAL|SEGURO NACIONAL|SEGURIDADE SOCIAL|PREVIDENCIA SOCIAL|\bINSS\b/.test(nome)
  )
    return 'inss';
  if (federal && /^UNIAO\b|FAZENDA NACIONAL|ADVOCACIA[ -]GERAL DA UNIAO|^MINISTERIO D/.test(nome))
    return 'uniao';
  // Ministério Público ou Defensoria guardados no lugar do devedor.
  if (soFiscalizaOuRepresenta(l.ente_devedor_nome)) return 'nao_identificado';
  if (l.esfera !== 'Federal') return null;
  if (/UNIVERSIDADE|INSTITUTO FEDERAL|CENTRO FEDERAL DE EDUCACAO|COLEGIO PEDRO II/.test(nome))
    return 'ensino';
  return 'outros_federais';
}

/** A dívida é de quem a busca pediu? Nada escolhido = qualquer um que a RGT compra. */
export function doDevedor(l: LinhaBanco, devedores: readonly Devedor[]): boolean {
  const d = devedorDe(l);
  return d !== null && (devedores.length === 0 || devedores.includes(d));
}

/** A olhada grátis combina com a busca? */
export function combina(
  b: Pick<Busca, 'assuntos' | 'fases' | 'valorMinimo' | 'valorMaximo'>,
  o: Pick<OlhadaGuardada, 'assuntos' | 'motivo'>,
  alagoas = false,
): boolean {
  const assuntos = o.assuntos.length > 0 ? o.assuntos : [SEM_ASSUNTO];
  if (b.assuntos.length > 0 && !b.assuntos.some((a) => assuntos.includes(a))) return false;
  const fase = faseDaOlhada(o);
  // Do Estado de Alagoas a RGT só compra precatório já pedido.
  if (alagoas && fase !== 'precatorio') return false;
  if (b.fases.length > 0 && !(fase && b.fases.includes(fase))) return false;
  // Sem valor no texto, a IA é que descobre: só sai quem mostra valor de fora.
  const valor = valorCitado(o);
  if (valor === null) return true;
  return valor >= (b.valorMinimo ?? 0) && valor <= (b.valorMaximo ?? Infinity);
}

/**
 * A busca que já deu a hora ou, sem nenhuma, a que ficou no meio com menos
 * leituras (assim uma busca grande não segura as outras). null = nada a fazer.
 */
export async function abrirExecucao(sb: SupabaseClient, agora: Date): Promise<Execucao | null> {
  type Linha = {
    id: string;
    busca_id: string;
    iniciada_em: string;
    busca: { campos: unknown; ativa: boolean };
  };
  const abertas = await sb
    .from('busca_execucoes')
    .select('id, busca_id, iniciada_em, busca:buscas_programadas!inner(campos, ativa)')
    .eq('status', 'rodando')
    .order('lidos')
    .order('iniciada_em')
    .returns<Linha[]>();
  if (abertas.error) throw new Error(`buscas abertas: ${abertas.error.message}`);
  let noMeio: Execucao | null = null;
  for (const e of abertas.data) {
    const campos = buscaSchema.safeParse(e.busca.campos);
    if (!campos.success) await fechar(sb, e.id, { erro: 'Os campos da busca não são válidos.' });
    else if (!e.busca.ativa) await fechar(sb, e.id, { parou: 'pausada' });
    else
      noMeio ??= {
        id: e.id,
        buscaId: e.busca_id,
        iniciadaEm: e.iniciada_em,
        campos: campos.data,
      };
  }

  const daVez = await sb
    .from('buscas_programadas')
    .select('id, campos, proxima_em')
    .eq('ativa', true)
    .lte('proxima_em', agora.toISOString())
    .order('proxima_em')
    .returns<{ id: string; campos: unknown; proxima_em: string }[]>();
  if (daVez.error) throw new Error(`buscas da vez: ${daVez.error.message}`);
  for (const b of daVez.data) {
    const campos = buscaSchema.safeParse(b.campos);
    if (!campos.success) {
      console.error('[busca programada] campos inválidos:', b.id);
      continue;
    }
    // Perdeu a hora por muito: vale a vez mais recente, que pode ser a de hoje.
    const marcadaAntes = new Date(b.proxima_em);
    const corte = new Date(agora.getTime() - ATRASO_MAXIMO_MS);
    const marcada =
      (marcadaAntes < corte && proximaVez(campos.data, corte, marcadaAntes)) || marcadaAntes;
    const jaDeuAHora = marcada <= agora;
    // Marca a próxima antes de começar: se cair no meio, perde uma vez em vez
    // de gastar duas. O filtro pelo horário antigo deixa só um pegar.
    const { data: peguei, error } = await sb
      .from('buscas_programadas')
      .update({
        proxima_em: jaDeuAHora
          ? (proximaVez(campos.data, agora, marcada)?.toISOString() ?? null)
          : marcada.toISOString(),
      })
      .eq('id', b.id)
      .eq('ativa', true)
      .eq('proxima_em', b.proxima_em)
      .select('id');
    if (error) throw new Error(`marcar a próxima vez: ${error.message}`);
    if (!peguei?.length) continue;
    if (!jaDeuAHora) continue;
    // A vez passada ainda não tinha acabado: o que faltou ler entra nesta.
    for (const e of abertas.data)
      if (e.busca_id === b.id) await fechar(sb, e.id, { parou: 'nova_vez' });
    const nova = await sb
      .from('busca_execucoes')
      .insert({ busca_id: b.id })
      .select('id, iniciada_em')
      .single<{ id: string; iniciada_em: string }>();
    if (nova.error) throw new Error(`começar a busca: ${nova.error.message}`);
    return {
      id: nova.data.id,
      buscaId: b.id,
      iniciadaEm: nova.data.iniciada_em,
      campos: campos.data,
    };
  }
  return noMeio;
}

async function fechar(sb: SupabaseClient, id: string, f: { parou: Fim } | { erro: string }) {
  const { error } = await sb
    .from('busca_execucoes')
    .update({
      status: 'erro' in f ? 'erro' : 'feita',
      parou: 'parou' in f ? f.parou : null,
      erro: 'erro' in f ? f.erro : null,
      terminada_em: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) throw new Error(`fechar a busca: ${error.message}`);
}

const idsDa = async (sb: SupabaseClient, execucoes: string[]): Promise<Set<string>> =>
  new Set(
    (
      await lerEmLotes<{ prospeccao_id: string }>('processos da busca', execucoes, (lote, a, b) =>
        sb
          .from('busca_processos')
          .select('execucao_id, prospeccao_id')
          .in('execucao_id', lote)
          .order('execucao_id')
          .order('prospeccao_id')
          .range(a, b),
      )
    ).map((x) => x.prospeccao_id),
  );

/** Quem o Diário não respondeu várias vezes: para de segurar a busca por causa dele. */
const semResposta = new Map<string, number>();

/** Separa os processos que combinam. `completa` = chegou na quantidade ou olhou o Banco todo. */
export async function encontrar(
  sb: SupabaseClient,
  e: Execucao,
  agora: number,
  parar: () => boolean,
  ver: typeof olharEGuardar = olharEGuardar,
): Promise<{ completa: boolean; encontrados: number; olhados: number }> {
  const b = e.campos;
  const tem = await idsDa(sb, [e.id]);
  const outras = await lerTudo<{ id: string }>('outras vezes da busca', (x, y) =>
    sb
      .from('busca_execucoes')
      .select('id')
      .eq('busca_id', e.buscaId)
      .neq('id', e.id)
      .order('id')
      .range(x, y),
  );
  const antes = await idsDa(
    sb,
    outras.map((x) => x.id),
  );
  const numeros = new Set<string>();
  let olhados = 0;
  let seguidas = 0;
  let faltou = false;
  const fim = (completa: boolean) => ({ completa, encontrados: tem.size, olhados });
  const fracos: string[] = [];
  const separar = async (id: string) => {
    const { error } = await sb
      .from('busca_processos')
      .upsert(
        { execucao_id: e.id, prospeccao_id: id },
        { onConflict: 'execucao_id,prospeccao_id', ignoreDuplicates: true },
      );
    if (error) throw new Error(`guardar o encontrado: ${error.message}`);
    tem.add(id);
  };

  for (let de = 0; ; de += PAGINA) {
    if (tem.size >= b.quantos) return fim(true);
    if (parar()) return fim(false);
    let q = sb
      .from('prospeccao_precatorios')
      .select(CAMPOS_BANCO)
      .in('status', [...STATUS_NA_FILA])
      .not('red_flags', 'ov', `{${ALERTA_FORTE.join(',')}}`);
    // Município a RGT não compra. O resto quem decide é devedorDe.
    q = q.or('esfera.is.null,esfera.neq.Municipal');
    if (b.tribunais.length > 0) q = q.in('tribunal', b.tribunais);
    const { data, error } = await q
      .order('nota_processo', { ascending: false })
      .order('id')
      .range(de, de + PAGINA - 1)
      .returns<LinhaBanco[]>();
    if (error) throw new Error(`procurar no Banco: ${error.message}`);
    const linhas = await semVendidos(
      sb,
      data.filter(
        (l) => l.tipo_requisicao !== 'RPV' && serve(l, 'novo') && doDevedor(l, b.devedores),
      ),
    );
    const leituras = await leiturasDe(
      sb,
      linhas.map((l) => l.id),
    );
    for (const l of linhas) {
      const numero = normalizarCnj(l.numero_processo) || l.id;
      if (tem.has(l.id)) {
        numeros.add(numero);
        continue;
      }
      if (tem.size >= b.quantos) return fim(true);
      // O mesmo processo pode estar em duas linhas do Banco.
      if (numeros.has(numero)) continue;
      const anteriores = leituras.get(l.id) ?? [];
      const decisao = ultimaDecisao(anteriores)?.decisao;
      // Já lido e não aprovado está na aba dele. Aprovado conta, sem pagar de
      // novo, a não ser que esta busca já tenha trazido.
      if (
        decisao ? decisao !== 'BOM' || antes.has(l.id) : situacao(anteriores, agora) === 'bloqueado'
      )
        continue;

      let o = olhadaDaLinha(l, agora);
      if (!o) {
        if (parar()) return fim(false);
        o = await ver(sb, { id: l.id, numero: l.numero_processo, deAlagoas: deAlagoas(l) });
        olhados++;
        if (!o) {
          if (++seguidas >= MAX_SEM_RESPOSTA) throw new Error('o Diário não responde');
          const vezes = (semResposta.get(l.id) ?? 0) + 1;
          semResposta.set(l.id, vezes);
          if (vezes < MAX_SEM_RESPOSTA) faltou = true;
          continue;
        }
        seguidas = 0;
      }
      if (!combina(b, o, deAlagoas(l))) continue;
      // Aprovado pela IA vale mais que a regra da olhada.
      if (decisao !== 'BOM' && (jaPago(o) || (esperaConta(o) && b.fases.length === 0))) continue;
      if (o.nivel === 3 && decisao !== 'BOM') fracos.push(l.id);
      else await separar(l.id);
      numeros.add(numero);
    }
    if (data.length < PAGINA) {
      if (faltou) return fim(false);
      for (const id of fracos.slice(0, Math.max(0, b.quantos - tem.size))) await separar(id);
      return fim(true);
    }
  }
}

/** Os separados que ninguém leu, os mais promissores primeiro. */
async function* paraLer(
  sb: SupabaseClient,
  ids: string[],
  agora: number,
  parar: () => boolean,
): AsyncGenerator<Candidato> {
  const separados = await lerEmLotes<LinhaBanco & { nota: number }>(
    'separados da busca',
    ids,
    (lote, a, b) =>
      sb
        .from('prospeccao_precatorios')
        .select(`${CAMPOS_BANCO}, nota:nota_processo`)
        .in('id', lote)
        .in('status', [...STATUS_NA_FILA])
        .order('id')
        .range(a, b),
  );
  const linhas = await semVendidos(sb, separados);
  linhas.sort((a, b) => (a.olhada_nivel ?? 3) - (b.olhada_nivel ?? 3) || b.nota - a.nota);
  const leituras = await leiturasDe(
    sb,
    linhas.map((l) => l.id),
  );
  for (const l of linhas) {
    if (parar()) return;
    const anteriores = leituras.get(l.id) ?? [];
    if (situacao(anteriores, agora) !== 'novo') continue;
    if (await lidoNoutraLinha(sb, agora, l, anteriores)) continue;
    yield {
      id: l.id,
      numero_processo: l.numero_processo,
      direto: false,
      passada: 'novo',
      ultimaDecisaoId: null,
      contaNaMeta: contaNaMeta(l),
      olhada: {
        nivel: (l.olhada_nivel ?? 3) as Olhada['nivel'],
        motivo: l.olhada_motivo ?? '',
      },
    };
  }
}

type Numeros = { encontrados: number; lidos: number; vale_ligar: number; gasto_usd: number };

/** Os números do cartão, contados no banco: valem mesmo se uma volta morreu no meio. */
export async function contar(
  sb: SupabaseClient,
  e: Pick<Execucao, 'id' | 'iniciadaEm'>,
): Promise<Numeros> {
  const ids = [...(await idsDa(sb, [e.id]))];
  const leituras = await leiturasDe(sb, ids);
  const desde = Date.parse(e.iniciadaEm);
  let lidos = 0;
  let vale = 0;
  let gasto = 0;
  for (const id of ids) {
    const todas = leituras.get(id) ?? [];
    const daqui = todas.filter((l) => Date.parse(l.created_at) >= desde);
    gasto += daqui.reduce((t, l) => t + Number(l.custo_usd), 0);
    if (daqui.some((l) => l.decisao)) lidos++;
    if (ultimaDecisao(todas)?.decisao === 'BOM') vale++;
  }
  return {
    encontrados: ids.length,
    lidos,
    vale_ligar: vale,
    gasto_usd: Math.round(gasto * 1e5) / 1e5,
  };
}

export type ResultadoDaVolta = {
  busca: string;
  /** null = ainda não terminou: chame de novo. */
  fim: Fim | null;
  /** O limite do dia da leitura automática acabou: só continua amanhã. */
  esperar: boolean;
  /** Parou por falha (Diário ou IA fora): continua depois. */
  falha: string | null;
  olhados: number;
  /** Só os desta volta; `lidos` é o total da busca. */
  lidosAgora: Lido[];
} & Numeros;

/** Uma volta. null = nenhuma busca para rodar agora. */
export async function voltaDaBusca(
  sb: SupabaseClient,
  o: {
    inicioDoDia: string;
    limiteUsdDia: number;
    tempoMs: number;
    paralelo: number;
    ler: OpcoesVolta['ler'];
    deveParar?: () => boolean;
    /** Só separa, sem a IA ler (teste). */
    semLer?: boolean;
    agora?: () => number;
    ver?: typeof olharEGuardar;
  },
): Promise<ResultadoDaVolta | null> {
  const relogio = o.agora ?? Date.now;
  const inicio = relogio();
  const acabou = () => relogio() - inicio >= o.tempoMs || Boolean(o.deveParar?.());
  const e = await abrirExecucao(sb, new Date(inicio));
  if (!e) return null;

  let fim: Fim | null = null;
  let esperar = false;
  let falha: string | null = null;
  let olhados = 0;
  let lidos: Lido[] = [];
  try {
    const achou = await encontrar(sb, e, inicio, acabou, o.ver);
    olhados = achou.olhados;
    if (achou.completa && o.semLer) fim = 'so_busca';
    else if (achou.completa && !acabou()) {
      const ids = [...(await idsDa(sb, [e.id]))];
      const gastoDoDia = () => gastoDesde(sb, o.inicioDoDia);
      const r = await rodarVolta(
        {
          gastoDoDia,
          estoque: async () => ({ prontos: 0, esperando: 0 }),
          candidatos: (agora, parar) => paraLer(sb, ids, agora, parar),
          reservar: async (c) => {
            // Pausada ou excluída no meio: não começa outra leitura.
            if (!(await aindaVale(sb, e.id))) return { ok: false, motivo: 'limite' };
            return reservar(sb, c.id, {
              criadoPor: null,
              ultimaDecisaoId: c.ultimaDecisaoId,
              limite: { usd: o.limiteUsdDia, gastoDoDia },
            });
          },
          gravar: (reserva, campos) => gravarLeitura(sb, reserva, campos),
          largar: async (reserva) => {
            await sb.from('processo_triagens').delete().eq('id', reserva);
          },
        },
        {
          limiteUsdDia: o.limiteUsdDia,
          metaProntos: Infinity,
          tempoMs: Math.max(0, o.tempoMs - (relogio() - inicio)),
          paralelo: o.paralelo,
          deveParar: o.deveParar,
          agora: relogio,
          ler: o.ler,
        },
      );
      lidos = r.lidos;
      if (r.parou === 'acabou')
        fim = achou.encontrados >= e.campos.quantos ? 'quantidade' : 'acabou';
      else if (!(await aindaVale(sb, e.id))) fim = 'pausada';
      else if (r.parou === 'erros')
        falha = 'A IA ou o banco falharam três vezes seguidas. Continua na próxima volta.';
      else if (r.parou === 'limite') esperar = true;
    }
  } catch (erro) {
    console.error('[busca programada] a volta falhou:', erro);
    falha = `Parou no meio: ${erro instanceof Error ? erro.message : 'falha inesperada'}.`;
  }

  const numeros = await contar(sb, e);
  const { error } = await sb
    .from('busca_execucoes')
    .update({ ...numeros, erro: falha, parou: esperar ? AMANHA : null })
    .eq('id', e.id);
  if (error) throw new Error(`números da busca: ${error.message}`);
  if (fim) await fechar(sb, e.id, { parou: fim });
  return { busca: e.buscaId, fim, esperar, falha, olhados, lidosAgora: lidos, ...numeros };
}

/** A busca não foi pausada nem excluída. */
async function aindaVale(sb: SupabaseClient, execucaoId: string): Promise<boolean> {
  const { data, error } = await sb
    .from('busca_execucoes')
    .select('id, busca:buscas_programadas!inner(ativa)')
    .eq('id', execucaoId)
    .maybeSingle<{ id: string; busca: { ativa: boolean } }>();
  if (error) throw new Error(`conferir a busca: ${error.message}`);
  return data?.busca.ativa === true;
}
