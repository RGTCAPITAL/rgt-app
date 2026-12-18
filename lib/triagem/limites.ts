import { APIConnectionError, APIConnectionTimeoutError, APIError } from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { lerTudo } from '@/lib/regras/executar';

/**
 * Os tetos de gasto da IA de triagem, iguais pro botão "Analisar" e pra
 * leitura automática: os dois gastam do mesmo saldo.
 */

/** Número de uma variável de ambiente. Vazio ou inválido = padrão; 0 vale. */
export function numeroDoAmbiente(nome: string, padrao: number): number {
  const v = process.env[nome];
  if (v === undefined || v.trim() === '') return padrao;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : padrao;
}

/**
 * Chamada da IA barata (Haiku, rápida): no máximo 90 s, sem nova tentativa do
 * SDK (ela repetiria uma chamada já cobrada sem contar o gasto); a nova
 * tentativa é feita no código, só pra erro que não cobrou. A IA forte tem
 * prazo próprio, em analisar.ts.
 */
export const CHAMADA_IA = { timeout: 90_000, maxRetries: 0 } as const;

/**
 * Teto de texto que vai pra IA de uma vez (publicações ou tribunal). O Diário
 * aceita até 30 publicações de 60 mil letras: sem corte, uma chamada sozinha
 * podia custar dólares. As publicações vêm da mais nova pra mais velha, então
 * o corte tira as mais antigas.
 */
export const MAX_TEXTO_PRA_IA = 150_000;

/**
 * Teto da resposta do tribunal que vai pra IA. A conta que libera a consulta
 * paga reserva esse tamanho: sem o corte, uma resposta com vários processos
 * passaria do teto da leitura e os dados pagos nem seriam lidos.
 */
export const MAX_TEXTO_TRIBUNAL = 40_000;

/** Corta o texto no teto, avisando a IA do corte (o começo é o mais novo). */
export function cortarTexto(texto: string, max: number = MAX_TEXTO_PRA_IA): string {
  if (texto.length <= max) return texto;
  return `${texto.slice(0, max)}\n[... cortado: o mais antigo ficou de fora]`;
}

/**
 * Contas de token pra estimar o pior custo antes de chamar a IA. O texto dos
 * processos tem muito número, data e nome em maiúsculas: 2,5 letras por token
 * fica acima do que o Opus e o Haiku contam.
 */
export const tokensDe = (letras: number) => Math.ceil(letras / 2.5);

/** O pedido nem saiu desta máquina (rede ou endereço fora do ar): não foi cobrado. */
const NAO_SAIU = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH']);

function codigoDaCausa(e: unknown): string | undefined {
  for (let c: unknown = e, i = 0; c && i < 4; i++) {
    const codigo = (c as { code?: unknown }).code;
    if (typeof codigo === 'string') return codigo;
    c = (c as { cause?: unknown }).cause;
  }
  return undefined;
}

/**
 * Tempo esgotado antes disso é na conexão (o Node desiste de conectar em 10 s,
 * e o SDK não guarda a causa): o pedido nem saiu. O prazo das chamadas da IA
 * é sempre bem maior (30 s ou mais).
 */
const TEMPO_DE_CONECTAR_MS = 15_000;

/**
 * Erro de conexão que pode ter sido cobrado: a chamada chegou na IA e caiu no
 * meio (tempo esgotado, conexão cortada). Quem chama soma o pior custo.
 * `demorouMs`: quanto a chamada levou até o erro.
 */
export function podeTerCobrado(e: unknown, demorouMs = Infinity): boolean {
  if (!(e instanceof APIConnectionError)) return false;
  if (e instanceof APIConnectionTimeoutError) return demorouMs >= TEMPO_DE_CONECTAR_MS;
  const codigo = codigoDaCausa(e.cause);
  return !(codigo && NAO_SAIU.has(codigo));
}

/** Erro passageiro, recusado antes de processar, ou pedido que nem saiu: vale uma nova tentativa. */
export function passageiro(e: unknown, demorouMs = Infinity): boolean {
  if (e instanceof APIConnectionError) return !podeTerCobrado(e, demorouMs);
  return e instanceof APIError && [429, 500, 502, 503, 529].includes(e.status ?? 0);
}

/** Teto de gasto com a IA por dia, somando todo mundo. */
export const limiteUsdDia = (): number => numeroDoAmbiente('TRIAGEM_LIMITE_USD_DIA', 5);

/** Meia-noite de Brasília do dia `hoje` (AAAA-MM-DD). */
export const inicioDoDia = (hoje: string): string => `${hoje}T00:00:00-03:00`;

/**
 * Quanto a triagem já gastou desde `desde`. Em páginas: a leitura automática
 * grava centenas de linhas por dia, e o banco corta a resposta em 1.000 sem
 * avisar, o que esconderia gasto. Lança se não conseguir ler: sem saber o
 * gasto, ninguém gasta.
 */
export async function gastoDesde(sb: SupabaseClient, desde: string): Promise<number> {
  const linhas = await lerTudo<{ custo_usd: number | string }>('gasto da triagem', (de, ate) =>
    sb
      .from('processo_triagens')
      .select('id, custo_usd')
      .gte('created_at', desde)
      .order('id')
      .range(de, ate),
  );
  return linhas.reduce((a, l) => a + Number(l.custo_usd), 0);
}
