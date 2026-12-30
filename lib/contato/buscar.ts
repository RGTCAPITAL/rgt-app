import type { SupabaseClient } from '@supabase/supabase-js';

import { hojeEmSaoPaulo } from '@/lib/datas';
import { buscarPorCnj } from '@/lib/djen/client';
import { papelAntesDoNome } from '@/lib/djen/papeis';
import { inicioDoDia, numeroDoAmbiente } from '@/lib/triagem/limites';
import { consultarTribunal, juditSemSaldo } from '@/lib/triagem/tribunal';

import { consolidar } from './consolidar';
import { lerCredilink } from './credilink';
import { DIRECTDATA_ENDPOINT_PLUS, DIRECTDATA_PRECO_PLUS, lerDirectData } from './directdata';
import { mesmoNome, nomeParaCredilink } from './nomes';
import { cpfDe, cpfValido } from './normalizar';
import { NOME_FONTE, type ContatoConsolidado, type Fonte, type ResultadoFonte } from './tipos';

/**
 * Busca de contato do credor: acha o CPF (cadastro, texto do Diário, consulta
 * do tribunal), chama UMA fonte de telefone e guarda o resultado consolidado em
 * contato_buscas. Só roda no servidor: a senha ou o token vai na URL.
 *
 * Qual fonte: CONTATO_FONTE=credilink (padrão) ou directdata. Decisão do Mateo
 * (18/12/2026): uma ou outra, nunca as duas juntas. A Direct Data só busca por
 * CPF; a Credilink, sem CPF, ainda tenta pelo nome ("a confirmar").
 */

const URL_CREDILINK =
  'https://consulta.confirmeonline.com.br/IntegracaoRest/webresources/integracao/completo';
const TEMPO_MAX_MS = 20_000;
const TEMPO_MAX_DD_MS = 40_000;
/** Preço de referência por consulta (plano de R$ 750 com 1.000). */
export const CUSTO_CREDILINK_BRL = 0.75;

export type CpfOrigem = 'cadastro' | 'diario' | 'judit' | 'credilink_nome';
export type BuscaPor = 'cpf' | 'nome' | 'nome_telefone';

export function credilinkConfigurada(): boolean {
  return Boolean(
    process.env.CREDILINK_USUARIO && process.env.CREDILINK_SENHA && process.env.CREDILINK_SIGLA,
  );
}

export function directDataConfigurada(): boolean {
  return Boolean(process.env.DIRECTD_TOKEN);
}

/** A fonte de telefone em uso. Valor desconhecido não vira outra fonte: dá erro. */
export function fonteDoContato(): Fonte | null {
  const f = (process.env.CONTATO_FONTE ?? '').trim().toLowerCase() || 'credilink';
  return f === 'credilink' || f === 'directdata' ? f : null;
}

export function contatoConfigurado(): boolean {
  const f = fonteDoContato();
  return f === 'directdata' ? directDataConfigurada() : f === 'credilink' && credilinkConfigurada();
}

/** Teto de buscas pagas por dia, do botão e do automático somados. */
export const limiteDeBuscasDia = (): number => numeroDoAmbiente('CONTATO_LIMITE_DIA', 100);

/**
 * Só isto pode ficar entre o nome do credor e o CPF dele. Lista do que PODE, não
 * do que não pode: a regra antiga só barrava "advogado", "perito" e parecidos, e
 * o nome de outra pessoa sem rótulo passava. Palavra fora daqui = pode ser outra
 * pessoa, e o CPF fica para a próxima fonte. Errar para menos custa uma consulta;
 * errar para mais põe o estagiário para ligar para quem não é o credor.
 */
const PODE_FICAR_NO_MEIO: ReadonlySet<string> = new Set(
  (
    'CPF CNPJ MF CIC RG CI SSP SDS SJS SESP DETRAN IFP CTPS CNH NR NUM NUMERO SOB SOBRE COM DO DA DE DOS DAS NO NA OU EM AO ' +
    'IDENTIDADE CARTEIRA CEDULA REGISTRO GERAL ORGAO EXPEDIDOR EXPEDIDA EMITIDA DOCUMENTO CADASTRO PESSOA PESSOAS FISICA FISICAS MINISTERIO FAZENDA RECEITA FEDERAL ' +
    'INSCRITO INSCRITA INSCRICAO PORTADOR PORTADORA TITULAR ' +
    'BENEFICIARIO BENEFICIARIA CREDOR CREDORA AUTOR AUTORA EXEQUENTE REQUERENTE RECLAMANTE ' +
    'BRASILEIRO BRASILEIRA MAIOR CAPAZ SOLTEIRO SOLTEIRA CASADO CASADA VIUVO VIUVA DIVORCIADO DIVORCIADA SEPARADO SEPARADA JUDICIALMENTE UNIAO ESTAVEL CONVIVENTE ESTADO CIVIL ' +
    'APOSENTADO APOSENTADA PENSIONISTA AGRICULTOR AGRICULTORA LAVRADOR LAVRADORA TRABALHADOR TRABALHADORA RURAL SERVIDOR SERVIDORA FUNCIONARIO FUNCIONARIA PUBLICO PUBLICA MUNICIPAL ESTADUAL PROFESSOR PROFESSORA DOMESTICA LAR MOTORISTA PEDREIRO COMERCIANTE COMERCIARIO COMERCIARIA VENDEDOR VENDEDORA ENFERMEIRO ENFERMEIRA TECNICO TECNICA ENFERMAGEM MEDICO MEDICA ENGENHEIRO ENGENHEIRA BANCARIO BANCARIA AUXILIAR ADMINISTRATIVO ADMINISTRATIVA DESEMPREGADO DESEMPREGADA ESTUDANTE AUTONOMO AUTONOMA MILITAR POLICIAL ' +
    'JA QUALIFICADO QUALIFICADA RESIDENTE DOMICILIADO DOMICILIADA MACEIO NASCIDO NASCIDA ' +
    'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'
  ).split(' '),
);

/** Papel de quem NÃO é o credor. */
const PAPEL_DE_OUTRO =
  'ADVOGAD[OA]S?|OAB|ADV|PATRON[OA]|PERIT[OA]S?|CURADOR[A]?|REPRESENTANTES?|PROCURADOR(?:A|ES)?|INVENTARIANTE|TUTOR[A]?|GENITOR[A]?|CESSIONARI[OA]';
const RE_PAPEL_DE_OUTRO = new RegExp(`\\b(?:${PAPEL_DE_OUTRO})\\b`);
/** "ADVOGADO DA AUTORA ANA": não dá pra saber de quem é o papel; esse trecho não conta. */
const RE_PAPEL_ANTES_DO_NOME = new RegExp(
  `\\b(?:${PAPEL_DE_OUTRO})(?:\\([AOS]+\\))*(?:\\s+D[OAE]S?(?:\\([AOS]+\\))*\\s+[A-Z]+(?:\\([AOS]+\\))*)?[\\s:.,-]*$`,
);

/** "casada com FULANO, CPF": o CPF pode ser do cônjuge. */
const RE_CONJUGE = /\b(?:CASAD[OA]|CONVIVENTE|ESTAVEL|VIUV[OA])\s+(?:COM|D[EOA])\b/;
/** "FULANA REQUERENTE: CPF ...": começou outro campo, já é outra pessoa. */
const RE_OUTRO_CAMPO =
  /(?<!\bD[OA]S?(?:\([AO]\))?\s)\b(?:AUTORA?|EXEQUENTE|REQUERENTE|RECLAMANTE|CREDORA?|BENEFICIARI[OA])\s*:/;

/**
 * Palavras que vêm coladas antes do nome sem fazer parte dele ("EM FAVOR DE
 * ANA", "BENEFICIÁRIO ANA"). Qualquer outra pode ser o começo de um nome maior:
 * "MARIA ANA SOUZA LIMA" não é "ANA SOUZA LIMA".
 */
const PODE_VIR_ANTES: ReadonlySet<string> = new Set(
  (
    'FAVOR NOME EXEQUENDO ESPOLIO HABILITACAO POR EM AO AOS PELO PELA PARA QUE COMO E SR SRA DONA ' +
    'AUTOR AUTORA EXEQUENTE REQUERENTE RECLAMANTE BENEFICIARIO BENEFICIARIA CREDOR CREDORA CEDENTE TITULAR PARTE ' +
    'AGRAVADO AGRAVADA RECORRIDO RECORRIDA APELADO APELADA EMBARGADO EMBARGADA INTERESSADO INTERESSADA ' +
    'SERVIDOR SERVIDORA FUNCIONARIO FUNCIONARIA APOSENTADO APOSENTADA PENSIONISTA SEGURADO SEGURADA ' +
    'SUBSTITUIDO SUBSTITUIDA SUCESSOR SUCESSORA HERDEIRO HERDEIRA HABILITADO HABILITADA FALECIDO FALECIDA ' +
    'PRINCIPAL PROCESSUAL CPF RELATORIO DESPACHO DECISAO SENTENCA INTIMACAO CREDITO VALOR PRECATORIO REQUISITORIO'
  ).split(' '),
);
/** O nome procurado é só o fim do nome de outra pessoa? */
function podeSerNomeMaior(antes: string): boolean {
  const m = /([A-Z]{2,}) (?:D[EOA]S? )?$/.exec(antes);
  if (!m || /^D[EOA]S?$/.test(m[1]!)) return false;
  return !PODE_VIR_ANTES.has(m[1]!);
}

/** Entre o nome e o CPF só há qualificação ("brasileira, casada, CPF nº")? */
function meioLimpo(meio: string, formatado: boolean): boolean {
  if (RE_CONJUGE.test(meio) || RE_OUTRO_CAMPO.test(meio)) return false;
  if ((meio.match(/[A-Z]{2,}/g) ?? []).some((p) => !PODE_FICAR_NO_MEIO.has(p))) return false;
  const cpfs = meio.match(/\bCPF\b/g)?.length ?? 0;
  // Dois "CPF" no meio: o primeiro era o do credor, escondido ou com erro.
  if (cpfs > 1) return false;
  if (cpfs === 1) return !/\bCPF\b.*[\d*]/.test(meio);
  // Sem a palavra CPF, 11 algarismos seguidos podem ser telefone ou conta.
  return formatado && !/[\d*]/.test(meio);
}

/**
 * "529... ANA SOUZA  111... PAULO REIS": numa tabela sem pontuação não dá pra
 * saber se o CPF é o da esquerda ou o da direita do nome.
 */
const coladoNoAnterior = (meio: string): boolean => /^[\s:|()–-]*$/.test(meio);
/** "CPF 000.000.000-00, OAB/AL 1234": é o CPF de um advogado. */
const RE_OAB_DEPOIS_DO_CPF = /^[\s,.;:()-]{0,6}OAB\b/;

/**
 * Acha o CPF do credor no texto do Diário (grátis). Só aceita o que vem escrito
 * logo depois do nome dele, sem ninguém no meio. Na dúvida devolve null: nome
 * com papel de representante ou advogado, dois CPFs para o mesmo nome, ou o
 * mesmo CPF ligado a um advogado em outro trecho.
 */
export function cpfNoTexto(texto: string, nomeCredor: string): string | null {
  const t = texto
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;|&#\d+;/gi, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ');
  const nome = nomeParaCredilink(nomeCredor);
  if (!nome) return null;

  const achados: { cpf: string; pos: number; fim: number; formatado: boolean }[] = [];
  for (const m of t.matchAll(/\b(\d{3}\.?\d{3}\.?\d{3}-?\d{2})\b/g)) {
    const cpf = m[1].replace(/\D/g, '');
    if (cpfValido(cpf))
      achados.push({ cpf, pos: m.index, fim: m.index + m[1].length, formatado: /\D/.test(m[1]) });
  }

  const doCredor = new Set<string>();
  for (let p = t.indexOf(nome); p >= 0; p = t.indexOf(nome, p + 1)) {
    const fim = p + nome.length;
    if (/[A-Z]/.test(t[p - 1] ?? ' ') || /[A-Z]/.test(t[fim] ?? ' ')) continue;
    const antes = t.slice(Math.max(0, p - 90), p);
    if (papelAntesDoNome(antes)) return null;
    if (RE_PAPEL_ANTES_DO_NOME.test(antes) || podeSerNomeMaior(antes)) continue;
    const anterior = achados.findLast((x) => x.fim <= p);
    if (anterior && coladoNoAnterior(t.slice(anterior.fim, p))) continue;
    const perto = achados.find((x) => x.pos > p && x.pos - fim < 120);
    if (!perto || !meioLimpo(t.slice(fim, perto.pos), perto.formatado)) continue;
    if (RE_OAB_DEPOIS_DO_CPF.test(t.slice(perto.fim, perto.fim + 12))) return null;
    doCredor.add(perto.cpf);
  }
  if (doCredor.size !== 1) return null;

  const [cpf] = doCredor;
  const deOutro = achados.some((x, i) => {
    if (x.cpf !== cpf) return false;
    const antes = t.slice(Math.max(achados[i - 1]?.fim ?? 0, x.pos - 160), x.pos);
    const depoisDoNome = antes.lastIndexOf(nome);
    return RE_PAPEL_DE_OUTRO.test(depoisDoNome < 0 ? antes : antes.slice(depoisDoNome));
  });
  return deOutro ? null : cpf;
}

type Parte = { name?: string; person_type?: string; side?: string; main_document?: string };

/** Partes de qualquer resposta da Judit guardada (o formato tem níveis variados). */
function partesDoPayload(payload: unknown): Parte[] {
  const partes: Parte[] = [];
  const visitar = (v: unknown, fundo: number) => {
    if (!v || typeof v !== 'object' || fundo > 8) return;
    if (Array.isArray(v)) {
      for (const x of v) visitar(x, fundo + 1);
      return;
    }
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.parties)) partes.push(...(o.parties as Parte[]));
    for (const k of Object.keys(o)) if (k !== 'parties') visitar(o[k], fundo + 1);
  };
  visitar(payload, 0);
  return partes;
}

/** CPF do credor nas consultas do tribunal já pagas desse processo (lado ativo, pessoa física). */
export async function cpfNaJudit(
  sb: SupabaseClient,
  numeroProcesso: string,
  nomeCredor: string,
): Promise<string | null> {
  const { data } = await sb
    .from('dd_judit_consultas')
    .select('payload_bruto')
    .eq('numero_processo', numeroProcesso.replace(/\D/g, ''))
    .order('created_at', { ascending: false })
    .limit(5);
  const nome = nomeParaCredilink(nomeCredor);
  const candidatos: { cpf: string; nome: string }[] = [];
  const recorridos: typeof candidatos = [];
  for (const linha of data ?? []) {
    for (const p of partesDoPayload(linha.payload_bruto)) {
      const doc = String(p.main_document ?? '').replace(/\D/g, '');
      if (doc.length !== 11 || !cpfValido(doc)) continue;
      // A Judit lista os advogados junto com as partes, no mesmo lado do credor.
      const papel = nomeParaCredilink(p.person_type ?? '');
      if (RE_PAPEL_DE_OUTRO.test(papel) || /\b(?:LAWYER|ATTORNEY|DEFENSOR[A]?)\b/.test(papel))
        continue;
      const candidato = { cpf: doc, nome: nomeParaCredilink(p.name ?? '') };
      if (p.side && !/active|ativo|autor/i.test(p.side)) {
        // Quando quem recorre é o Estado, o credor vira o AGRAVADO/RECORRIDO:
        // do outro lado só vale com o nome inteiro igual, e nunca advogado.
        const credorRecorrido = /agravad|recorrid|apelad|embargad|requerid/i.test(
          p.person_type ?? '',
        );
        if (credorRecorrido && nome && candidato.nome === nome) recorridos.push(candidato);
        continue;
      }
      candidatos.push(candidato);
    }
  }
  const iguais = candidatos.filter((c) => c.nome === nome);
  const cpfsIguais = new Set((iguais.length ? iguais : recorridos).map((c) => c.cpf));
  // Dois homônimos com CPFs diferentes no mesmo processo: não escolhe um.
  if (cpfsIguais.size) return cpfsIguais.size === 1 ? [...cpfsIguais][0]! : null;
  // Só o primeiro nome igual, ou ser o único da lista, trazia o CPF de outra parte.
  // E duas pessoas de nome parecido (irmãs no mesmo processo): não escolhe uma.
  const parecidos = new Set(candidatos.filter((c) => mesmoNome(c.nome, nome)).map((c) => c.cpf));
  return parecidos.size === 1 ? [...parecidos][0]! : null;
}

export type RespostaFonte = { status: number; json: unknown; ms: number; erro: string | null };

/** Uma chamada à API. Nunca loga a URL (tem a senha). Nunca lança. */
export async function chamarCredilink(q: {
  cpf?: string | null;
  nome?: string | null;
  telefone?: string | null;
}): Promise<RespostaFonte> {
  const p = new URLSearchParams({
    usuario: process.env.CREDILINK_USUARIO ?? '',
    senha: process.env.CREDILINK_SENHA ?? '',
    sigla: process.env.CREDILINK_SIGLA ?? '',
    cpfcnpj: q.cpf ?? '',
    nome: q.nome ? nomeParaCredilink(q.nome) : '',
    telefone: q.telefone?.replace(/\D/g, '') ?? '',
  });
  const t0 = Date.now();
  try {
    const r = await fetch(`${URL_CREDILINK}?${p}`, {
      signal: AbortSignal.timeout(TEMPO_MAX_MS),
      cache: 'no-store',
    });
    const texto = await r.text();
    let json: unknown = null;
    try {
      json = JSON.parse(texto);
    } catch {
      json = null;
    }
    return {
      status: r.status,
      json,
      ms: Date.now() - t0,
      erro: r.ok && json ? null : `resposta inesperada (HTTP ${r.status})`,
    };
  } catch (e) {
    const nome = e instanceof Error ? e.name : 'erro';
    return { status: 0, json: null, ms: Date.now() - t0, erro: `falha de rede (${nome})` };
  }
}

/** "Não achei essa pessoa" é resposta; qualquer outra recusa (saldo, token) é falha. */
const RE_DD_NAO_ACHOU =
  /n[aã]o\s+(foi\s+)?(encontrad|localizad)|inexistente|sem (registro|resultado)/i;

/** Uma consulta por CPF na Direct Data. Nunca loga a URL (tem o token). Nunca lança. */
export async function chamarDirectData(cpf: string): Promise<RespostaFonte> {
  const p = new URLSearchParams({ CPF: cpf, TOKEN: process.env.DIRECTD_TOKEN ?? '' });
  const t0 = Date.now();
  const falha = (status: number, erro: string): RespostaFonte => ({
    status,
    json: null,
    ms: Date.now() - t0,
    erro,
  });
  try {
    const r = await fetch(`${DIRECTDATA_ENDPOINT_PLUS}?${p}`, {
      signal: AbortSignal.timeout(TEMPO_MAX_DD_MS),
      cache: 'no-store',
    });
    const json = (await r.json().catch(() => null)) as {
      metaDados?: { resultado?: string; mensagem?: string };
    } | null;
    if (!r.ok || !json) return falha(r.status, `resposta inesperada (HTTP ${r.status})`);
    const { resultado = '', mensagem = '' } = json.metaDados ?? {};
    if (!/sucesso/i.test(resultado) && !RE_DD_NAO_ACHOU.test(`${resultado} ${mensagem}`))
      return falha(r.status, 'recusou a consulta (fonte de contato fora do ar ou sem acesso)');
    return { status: r.status, json, ms: Date.now() - t0, erro: null };
  } catch (e) {
    return falha(0, `falha de rede (${e instanceof Error ? e.name : 'erro'})`);
  }
}

export type PedidoBusca = {
  leadId?: string | null;
  prospeccaoId?: string | null;
  nome: string;
  numeroProcesso?: string | null;
  cpf?: string | null;
  /** Texto das publicações do Diário, pra achar o CPF de graça. */
  textoDiario?: string | null;
  criadoPor: string | null;
  /** Sem CPF no cadastro nem no Diário: pode pagar a consulta do tribunal (Judit) pra achar. */
  pagarJudit?: boolean;
};

export type ResultadoBusca =
  | {
      ok: true;
      fonte: Fonte;
      buscaPor: BuscaPor;
      cpfOrigem: CpfOrigem | null;
      encontrado: boolean;
      motivo: string | null;
      contato: ContatoConsolidado | null;
      nomeAchado: string | null;
      cpfAchado: string | null;
      situacaoReceita: string | null;
      /** Pelo nome (homônimo) ou CPF do cadastro com outro nome: conferir antes de ligar. */
      aConfirmar: boolean;
      ms: number;
    }
  /** `semSaldo`: faltou o CPF porque o saldo da consulta ao tribunal acabou. */
  | { ok: false; erro: string; semSaldo?: boolean };

/**
 * O texto do Diário do processo, pra procurar o CPF: o guardado ou, sem ele,
 * direto do Diário (grátis). Quase todo processo do Banco não tem texto
 * guardado: só olhar o banco dava "sem CPF" e pagava a Judit à toa.
 */
export async function textoDoDiario(sb: SupabaseClient, numero: string): Promise<string | null> {
  const { data } = await sb
    .from('djen_publicacoes')
    .select('texto')
    .eq('numero_processo', numero)
    .limit(20)
    .returns<{ texto: string | null }[]>();
  const guardado = (data ?? []).map((p) => p.texto ?? '').join('\n');
  if (guardado.trim()) return guardado;
  try {
    const pubs = await buscarPorCnj(numero);
    return pubs.map((p) => p.texto).join('\n') || null;
  } catch (e) {
    console.error('[contato] Diário não respondeu:', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Acha o CPF, chama a fonte em uso, consolida e grava em contato_buscas. */
export async function buscarContato(
  sb: SupabaseClient,
  pedido: PedidoBusca,
): Promise<ResultadoBusca> {
  const fonte = fonteDoContato();
  if (!fonte) return { ok: false, erro: 'CONTATO_FONTE inválida: use credilink ou directdata.' };
  if (!contatoConfigurado()) return { ok: false, erro: `${NOME_FONTE[fonte]} não configurada.` };
  if (!pedido.leadId && !pedido.prospeccaoId) return { ok: false, erro: 'Sem credor.' };

  // Teto do dia, antes de gastar. Sem conseguir contar, não gasta.
  const { count, error: erroConta } = await sb
    .from('contato_buscas')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', inicioDoDia(hojeEmSaoPaulo()))
    .gt('custo_brl', 0);
  if (erroConta || count === null)
    return { ok: false, erro: 'Não consegui conferir o limite de buscas do dia.' };
  if (count >= limiteDeBuscasDia())
    return {
      ok: false,
      erro: `Limite de ${limiteDeBuscasDia()} buscas de contato por dia atingido.`,
    };

  const custo = fonte === 'directdata' ? DIRECTDATA_PRECO_PLUS : CUSTO_CREDILINK_BRL;
  const numero = pedido.numeroProcesso?.replace(/\D/g, '') || null;
  // Da fonte mais barata pra mais cara. A próxima só roda se a anterior não
  // achou CPF ou achou o de outra pessoa.
  const fontes: [CpfOrigem, () => Promise<string | null>][] = [
    ['cadastro', async () => cpfDe(pedido.cpf ?? '')],
    [
      'diario',
      async () => (pedido.textoDiario ? cpfNoTexto(pedido.textoDiario, pedido.nome) : null),
    ],
    ['judit', async () => (numero ? cpfNaJudit(sb, numero, pedido.nome) : null)],
    [
      'judit',
      async () => {
        if (!numero || !pedido.pagarJudit) return null;
        // Consulta paga, com o mesmo teto do dia da triagem; guarda e reaproveita.
        await consultarTribunal(sb, numero, pedido.criadoPor, inicioDoDia(hojeEmSaoPaulo()));
        return cpfNaJudit(sb, numero, pedido.nome);
      },
    ],
  ];

  let cpf: string | null = null;
  let cpfOrigem: CpfOrigem | null = null;
  let r: RespostaFonte | null = null;
  let lido: ResultadoFonte | null = null;
  let nomeDiferente = false;
  let chamadas = 0;
  const recusados = new Set<string>();
  for (const [origem, achar] of fontes) {
    const c = await achar();
    if (!c || recusados.has(c)) continue;
    r = fonte === 'directdata' ? await chamarDirectData(c) : await chamarCredilink({ cpf: c });
    if (!r.erro) chamadas++;
    if (r.erro) lido = null;
    else if (fonte === 'directdata') lido = lerDirectData(r.json);
    else lido = lerCredilink(r.json, { cpf: c, obitoContratado: true });
    cpf = c;
    cpfOrigem = origem;
    // O CPF é de quem? Nome diferente = telefone de advogado ou de outra parte.
    // O do cadastro foi digitado por uma pessoa: fica, marcado "a confirmar".
    nomeDiferente = Boolean(lido?.encontrado) && !mesmoNome(lido?.nome, pedido.nome);
    if (!nomeDiferente || origem === 'cadastro') break;
    recusados.add(c);
    cpf = cpfOrigem = r = lido = null;
    nomeDiferente = false;
  }

  // A Direct Data não busca pelo nome: sem CPF, para aqui. Fica gravado com
  // `erro`, pra tentar de novo quando o CPF aparecer.
  if (!r && fonte === 'directdata') {
    const semSaldo =
      Boolean(numero && pedido.pagarJudit) && (await juditSemSaldo(sb).catch(() => false));
    const motivo = semSaldo
      ? 'sem o CPF do credor (a consulta ao tribunal não respondeu)'
      : 'sem o CPF do credor (a Direct Data só busca pelo CPF)';
    const { error } = await sb.from('contato_buscas').insert({
      lead_id: pedido.leadId ?? null,
      prospeccao_id: pedido.prospeccaoId ?? null,
      fonte,
      busca_por: 'cpf',
      cpf_origem: null,
      encontrado: false,
      motivo,
      resultado: null,
      // CPF de outra pessoa, já pago: repetir a busca daria o mesmo, e pagaria de novo.
      erro: semSaldo ? 'judit_sem_saldo' : recusados.size > 0 ? 'cpf_de_outro' : 'sem_cpf',
      custo_brl: chamadas * custo,
      ms: null,
      criado_por: pedido.criadoPor,
    });
    if (error) console.error('[contato] não gravou a busca:', error.message);
    if (semSaldo) return { ok: false, erro: motivo, semSaldo };
    return {
      ok: true,
      fonte,
      buscaPor: 'cpf',
      cpfOrigem: null,
      encontrado: false,
      motivo,
      contato: null,
      nomeAchado: null,
      cpfAchado: null,
      situacaoReceita: null,
      aConfirmar: false,
      ms: 0,
    };
  }

  const buscaPor: BuscaPor = cpf ? 'cpf' : 'nome';
  if (!r) {
    if (!nomeParaCredilink(pedido.nome)) return { ok: false, erro: 'Sem CPF e sem nome.' };
    r = await chamarCredilink({ nome: pedido.nome });
    if (!r.erro) {
      chamadas++;
      lido = lerCredilink(r.json, { cpf: '', obitoContratado: true });
      if (lido.cpf) cpfOrigem = 'credilink_nome';
    }
  }
  const contato = lido?.encontrado
    ? consolidar([lido], new Date().toISOString().slice(0, 10))
    : null;

  const { error } = await sb.from('contato_buscas').insert({
    lead_id: pedido.leadId ?? null,
    prospeccao_id: pedido.prospeccaoId ?? null,
    fonte,
    busca_por: buscaPor,
    cpf_origem: cpfOrigem,
    encontrado: Boolean(lido?.encontrado),
    motivo: lido?.motivo ?? null,
    resultado: contato
      ? { ...contato, cpf: lido?.cpf ?? null, situacaoReceita: lido?.situacaoReceita ?? null }
      : null,
    erro: r.erro,
    custo_brl: chamadas * custo,
    ms: r.ms,
    criado_por: pedido.criadoPor,
  });
  if (error) console.error('[contato] não gravou a busca:', error.message);
  if (r.erro) return { ok: false, erro: `${NOME_FONTE[fonte]}: ${r.erro}` };

  return {
    ok: true,
    fonte,
    buscaPor,
    cpfOrigem,
    encontrado: Boolean(lido?.encontrado),
    motivo: lido?.motivo ?? null,
    contato,
    nomeAchado: lido?.nome ?? null,
    cpfAchado: lido?.cpf ?? null,
    situacaoReceita: lido?.situacaoReceita ?? null,
    aConfirmar: buscaPor === 'nome' || nomeDiferente,
    ms: r.ms,
  };
}
