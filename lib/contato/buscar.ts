import type { SupabaseClient } from '@supabase/supabase-js';

import { hojeEmSaoPaulo } from '@/lib/datas';
import { buscarPorCnj } from '@/lib/djen/client';
import { inicioDoDia, numeroDoAmbiente } from '@/lib/triagem/limites';
import { consultarTribunal, juditSemSaldo } from '@/lib/triagem/tribunal';

import { consolidar } from './consolidar';
import { lerCredilink } from './credilink';
import { DIRECTDATA_ENDPOINT_PLUS, DIRECTDATA_PRECO_PLUS, lerDirectData } from './directdata';
import { cpfDe } from './normalizar';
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

/**
 * Tira as sobras que o Diário cola no nome do credor: UF no fim ("- AL"),
 * "curador", "espólio de", "representado por..." e o que vem em parênteses.
 */
export function limparNomeDoDiario(nome: string): string {
  return nome
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+-\s*[A-Za-z]{2}\s*$/, ' ')
    .replace(/^\s*esp[oó]lio\s+(de|do|da)\s+/i, ' ')
    .replace(/\b(representad[oa]|assistid[oa]|neste ato)\b.*$/i, ' ')
    .replace(/\s+(curador[a]?|inventariante|herdeir[oa]s?|sucessor[a]?|e outros?)\s*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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

/** Nome do jeito que a Credilink casa: maiúsculo, sem acento, só letras. */
export function nomeParaCredilink(nome: string): string {
  return limparNomeDoDiario(nome)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PARTICULAS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);
/** Pedaços do nome sem partículas, tolerando grafia (Souza/Sousa, Thiago/Tiago). */
const pedacos = (nome: string) =>
  nomeParaCredilink(nome)
    .split(' ')
    .filter((x) => x && !PARTICULAS.has(x))
    .map((x) =>
      x
        .replace(/PH/g, 'F')
        .replace(/H/g, '')
        .replace(/Z/g, 'S')
        .replace(/Y/g, 'I')
        .replace(/W/g, 'V')
        .replace(/(.)\1/g, '$1'),
    );

/**
 * Os dois nomes são da mesma pessoa? Mesmo primeiro nome e o mais curto inteiro
 * dentro do mais longo (nome de casada, sobrenome cortado). Na dúvida, não:
 * telefone de outra pessoa é pior que ficar sem telefone.
 */
export function mesmoNome(a: string | null | undefined, b: string | null | undefined): boolean {
  const [x, y] = [pedacos(a ?? ''), pedacos(b ?? '')].sort((m, n) => m.length - n.length);
  if (x.length < 2 || x[0] !== y[0]) return false;
  return x.every((n) => y.includes(n));
}

export function cpfValido(c: string): boolean {
  if (!/^\d{11}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

/** Entre o nome do credor e o CPF: se aparece isto, o CPF já é de outra pessoa. */
const OUTRA_PESSOA = /ADVOGAD|\bOAB\b|\bADV\b|PERIT|CURADOR|REPRESENTAD|INVENTARIANTE|EM FAVOR D/;

/**
 * CPF do credor escrito no texto do Diário: o primeiro logo depois do nome
 * dele. CPF sozinho no texto não basta: em 18/12/2026 o único era o do
 * advogado (a decisão manda pagar os honorários a ele, com CPF).
 */
export function cpfNoTexto(texto: string, nomeCredor: string): string | null {
  const t = texto
    .replace(/<[^>]+>/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ');
  const nome = nomeParaCredilink(nomeCredor);
  if (!nome) return null;
  const achados: { cpf: string; pos: number }[] = [];
  for (const m of t.matchAll(/\b(\d{3}\.?\d{3}\.?\d{3}-?\d{2})\b/g)) {
    const cpf = m[1].replace(/\D/g, '');
    if (cpfValido(cpf)) achados.push({ cpf, pos: m.index ?? 0 });
  }
  for (let p = t.indexOf(nome); p >= 0; p = t.indexOf(nome, p + 1)) {
    const fim = p + nome.length;
    const perto = achados.find((x) => x.pos > p && x.pos - fim < 120);
    if (perto && !OUTRA_PESSOA.test(t.slice(fim, perto.pos))) return perto.cpf;
  }
  return null;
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
  const igual = candidatos.find((c) => c.nome === nome) ?? recorridos[0];
  if (igual) return igual.cpf;
  // Só o primeiro nome igual, ou ser o único da lista, trazia o CPF de outra parte.
  return candidatos.find((c) => mesmoNome(c.nome, nome))?.cpf ?? null;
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
      erro: semSaldo ? 'judit_sem_saldo' : 'sem_cpf',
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
