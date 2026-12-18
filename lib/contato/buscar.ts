import type { SupabaseClient } from '@supabase/supabase-js';

import { hojeEmSaoPaulo } from '@/lib/datas';
import { buscarPorCnj } from '@/lib/djen/client';
import { inicioDoDia } from '@/lib/triagem/limites';
import { consultarTribunal } from '@/lib/triagem/tribunal';

import { consolidar } from './consolidar';
import { lerCredilink } from './credilink';
import { cpfDe } from './normalizar';
import type { ContatoConsolidado, ResultadoFonte } from './tipos';

/**
 * Busca de contato do credor na Credilink: acha o CPF (cadastro, texto do
 * Diário, consulta do tribunal já paga), chama a API e guarda o resultado
 * consolidado em contato_buscas. Só roda no servidor: a senha vai na URL.
 */

const URL_CREDILINK =
  'https://consulta.confirmeonline.com.br/IntegracaoRest/webresources/integracao/completo';
const TEMPO_MAX_MS = 20_000;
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

function cpfValido(c: string): boolean {
  if (!/^\d{11}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

/**
 * CPF do credor escrito no texto do Diário. Com um CPF válido só, é ele; com
 * vários, o primeiro que aparece logo depois do nome do credor.
 */
export function cpfNoTexto(texto: string, nomeCredor: string): string | null {
  const t = texto
    .replace(/<[^>]+>/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ');
  const achados: { cpf: string; pos: number }[] = [];
  for (const m of t.matchAll(/\b(\d{3}\.?\d{3}\.?\d{3}-?\d{2})\b/g)) {
    const cpf = m[1].replace(/\D/g, '');
    if (cpfValido(cpf)) achados.push({ cpf, pos: m.index ?? 0 });
  }
  const distintos = [...new Set(achados.map((a) => a.cpf))];
  if (distintos.length === 1) return distintos[0];
  if (distintos.length === 0) return null;
  const nome = nomeParaCredilink(nomeCredor);
  if (!nome) return null;
  let p = t.indexOf(nome);
  while (p >= 0) {
    const perto = achados.find((a) => a.pos > p && a.pos - p < nome.length + 120);
    if (perto) return perto.cpf;
    p = t.indexOf(nome, p + 1);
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
  const primeiro = nome.split(' ')[0] ?? '';
  const candidatos: { cpf: string; nome: string }[] = [];
  for (const linha of data ?? []) {
    for (const p of partesDoPayload(linha.payload_bruto)) {
      const doc = String(p.main_document ?? '').replace(/\D/g, '');
      if (doc.length !== 11 || !cpfValido(doc)) continue;
      if (p.side && !/active|ativo|autor/i.test(p.side)) continue;
      candidatos.push({ cpf: doc, nome: nomeParaCredilink(p.name ?? '') });
    }
  }
  const igual = candidatos.find((c) => c.nome === nome);
  if (igual) return igual.cpf;
  const parecido = candidatos.find((c) => primeiro && c.nome.startsWith(primeiro));
  if (parecido) return parecido.cpf;
  return candidatos.length === 1 ? candidatos[0].cpf : null;
}

export type RespostaCredilink = { status: number; json: unknown; ms: number; erro: string | null };

/** Uma chamada à API. Nunca loga a URL (tem a senha). Nunca lança. */
export async function chamarCredilink(q: {
  cpf?: string | null;
  nome?: string | null;
  telefone?: string | null;
}): Promise<RespostaCredilink> {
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
      buscaPor: BuscaPor;
      cpfOrigem: CpfOrigem | null;
      encontrado: boolean;
      motivo: string | null;
      contato: ContatoConsolidado | null;
      nomeAchado: string | null;
      cpfAchado: string | null;
      situacaoReceita: string | null;
      /** Pelo nome: pode ser homônimo, conferir antes de ligar. */
      aConfirmar: boolean;
      ms: number;
    }
  | { ok: false; erro: string };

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

/** Acha o CPF, chama a Credilink, consolida e grava em contato_buscas. */
export async function buscarContato(
  sb: SupabaseClient,
  pedido: PedidoBusca,
): Promise<ResultadoBusca> {
  if (!credilinkConfigurada()) return { ok: false, erro: 'Credilink não configurada.' };
  if (!pedido.leadId && !pedido.prospeccaoId) return { ok: false, erro: 'Sem credor.' };

  let cpf = cpfDe(pedido.cpf ?? '');
  let cpfOrigem: CpfOrigem | null = cpf ? 'cadastro' : null;
  if (!cpf && pedido.textoDiario) {
    cpf = cpfNoTexto(pedido.textoDiario, pedido.nome);
    if (cpf) cpfOrigem = 'diario';
  }
  if (!cpf && pedido.numeroProcesso) {
    cpf = await cpfNaJudit(sb, pedido.numeroProcesso, pedido.nome);
    if (cpf) cpfOrigem = 'judit';
  }

  if (!cpf && pedido.numeroProcesso && pedido.pagarJudit) {
    // Consulta paga, com o mesmo teto do dia da triagem; guarda e reaproveita.
    await consultarTribunal(
      sb,
      pedido.numeroProcesso.replace(/\D/g, ''),
      pedido.criadoPor,
      inicioDoDia(hojeEmSaoPaulo()),
    );
    cpf = await cpfNaJudit(sb, pedido.numeroProcesso, pedido.nome);
    if (cpf) cpfOrigem = 'judit';
  }

  const buscaPor: BuscaPor = cpf ? 'cpf' : 'nome';
  if (!cpf && !nomeParaCredilink(pedido.nome)) return { ok: false, erro: 'Sem CPF e sem nome.' };
  const r = await chamarCredilink(cpf ? { cpf } : { nome: pedido.nome });

  let lido: ResultadoFonte | null = null;
  if (!r.erro) lido = lerCredilink(r.json, { cpf: cpf ?? '', obitoContratado: true });
  const contato = lido?.encontrado
    ? consolidar([lido], new Date().toISOString().slice(0, 10))
    : null;
  if (!cpf && lido?.cpf) cpfOrigem = 'credilink_nome';

  const { error } = await sb.from('contato_buscas').insert({
    lead_id: pedido.leadId ?? null,
    prospeccao_id: pedido.prospeccaoId ?? null,
    fonte: 'credilink',
    busca_por: buscaPor,
    cpf_origem: cpfOrigem,
    encontrado: Boolean(lido?.encontrado),
    motivo: lido?.motivo ?? null,
    resultado: contato
      ? { ...contato, cpf: lido?.cpf ?? null, situacaoReceita: lido?.situacaoReceita ?? null }
      : null,
    erro: r.erro,
    custo_brl: r.erro ? 0 : CUSTO_CREDILINK_BRL,
    ms: r.ms,
    criado_por: pedido.criadoPor,
  });
  if (error) console.error('[contato] não gravou a busca:', error.message);
  if (r.erro) return { ok: false, erro: `Credilink: ${r.erro}` };

  return {
    ok: true,
    buscaPor,
    cpfOrigem,
    encontrado: Boolean(lido?.encontrado),
    motivo: lido?.motivo ?? null,
    contato,
    nomeAchado: lido?.nome ?? null,
    cpfAchado: lido?.cpf ?? null,
    situacaoReceita: lido?.situacaoReceita ?? null,
    aConfirmar: buscaPor === 'nome',
    ms: r.ms,
  };
}
