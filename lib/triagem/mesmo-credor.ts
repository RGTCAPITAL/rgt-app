import type { SupabaseClient } from '@supabase/supabase-js';

import { mascararCnj, normalizarCnj } from '@/lib/djen/mappers';
import { STATUS_NA_FILA } from '@/lib/prospeccao/fila';
import { CAMPOS_BANCO, serve, type LinhaBanco } from './fila-leitura';
import { reais, referenciaDe } from './freios';
import type { Leitura } from './analisar';
import type { Decisao, ResultadoTriagem } from './schema';

/**
 * Vários precatórios pequenos da mesma pessoa somam (Renato, 18/12/2026: "tem
 * um credor, ele tem três precatórios de 30.000, aí eu compro"). Quando o
 * problema de um processo é só o valor, procura outros da mesma pessoa no Banco
 * e, se achar, manda a gestão olhar o conjunto.
 *
 * O Banco não tem CPF, então a busca é pelo nome e pode ser outra pessoa com o
 * mesmo nome: por isso nunca aprova sozinha, só vira "Conferir".
 */

/** Soma a partir da qual o conjunto interessa: o menor valor que o Renato disse que compra. */
export const SOMA_QUE_INTERESSA = 50_000;
/** Nome em mais processos que isso é escritório, empresa ou erro de leitura. */
const MAX_OUTROS = 10;

export type Outro = { numero: string; valor: number | null };

/** O problema deste processo é só o valor? */
export function soFaltaValor(r: ResultadoTriagem): boolean {
  const referencia = referenciaDe(r.esfera);
  if (referencia === null || r.tipo === 'rpv') return false;
  if (r.decisao === 'DESCARTAR') return r.so_valor_baixo === true;
  return (
    r.decisao === 'CONFERIR' &&
    r.quem_resolve === 'regra_da_rgt' &&
    r.valor_do_credor > 0 &&
    r.valor_do_credor < referencia
  );
}

/** Puro: o resultado já contando os outros processos do mesmo nome. */
export function somar(r: ResultadoTriagem, outros: readonly Outro[]): ResultadoTriagem {
  if (outros.length === 0 || outros.length > MAX_OUTROS) return r;
  const semValor = outros.filter((o) => o.valor === null).length;
  const soma = r.valor_do_credor + outros.reduce((t, o) => t + (o.valor ?? 0), 0);
  // Todos os valores conhecidos e o conjunto continua pequeno: fica como estava.
  if (semValor === 0 && soma < SOMA_QUE_INTERESSA) return r;
  const lista = outros.map((o) => mascararCnj(o.numero)).join(', ');
  const total = soma > 0 ? ` Somados, dão ${reais(soma)}` : '';
  const faltam =
    semValor > 0
      ? `${total ? ', sem contar' : ' Falta o valor de'} ${semValor}${total ? ' ainda sem valor' : ''}`
      : '';
  return {
    ...r,
    decisao: 'CONFERIR',
    quem_resolve: 'regra_da_rgt',
    gancho_para_ligacao: '',
    pendencias: [
      `O mesmo nome aparece em mais ${outros.length} ${outros.length === 1 ? 'processo' : 'processos'} do Banco: ${lista}.${total}${faltam}${total || faltam ? '.' : ''} Confirme se é a mesma pessoa: juntos podem valer a compra.`,
      ...r.pendencias,
    ],
  };
}

/** Os outros processos do Banco com o mesmo nome de credor que ainda servem. */
async function outrosDoCredor(
  sb: SupabaseClient,
  prospeccaoId: string,
  credor: string,
): Promise<Outro[]> {
  // Sem % e _ (curingas do ilike): a comparação é do nome inteiro.
  const nome = credor.trim().replace(/[\\%_]/g, '\\$&');
  const { data, error } = await sb
    .from('prospeccao_precatorios')
    .select(`${CAMPOS_BANCO}, valor_face`)
    .ilike('cedente_nome_provavel', nome)
    .in('status', [...STATUS_NA_FILA])
    .order('id')
    .limit(50)
    .returns<(LinhaBanco & { valor_face: number | null })[]>();
  if (error) throw new Error(error.message);
  const { data: proprio, error: e2 } = await sb
    .from('prospeccao_precatorios')
    .select('numero_processo')
    .eq('id', prospeccaoId)
    .maybeSingle<{ numero_processo: string }>();
  if (e2) throw new Error(e2.message);
  const este = normalizarCnj(proprio?.numero_processo ?? '');
  const linhas = (data ?? []).filter(
    (l) =>
      l.id !== prospeccaoId &&
      normalizarCnj(l.numero_processo) !== este &&
      l.tipo_requisicao !== 'RPV' &&
      serve(l, 'novo'),
  );
  if (linhas.length === 0) return [];

  const { data: leituras, error: e3 } = await sb
    .from('processo_triagens')
    .select('prospeccao_id, decisao, resultado')
    .in(
      'prospeccao_id',
      linhas.map((l) => l.id),
    )
    .not('decisao', 'is', null)
    .order('created_at', { ascending: false })
    .returns<{ prospeccao_id: string; decisao: Decisao; resultado: ResultadoTriagem }[]>();
  if (e3) throw new Error(e3.message);

  const porNumero = new Map<string, Outro>();
  for (const l of linhas) {
    const ultima = (leituras ?? []).find((x) => x.prospeccao_id === l.id);
    // Pago, vendido, RPV: não soma. Tirado só pelo valor, soma.
    if (ultima?.decisao === 'DESCARTAR' && !ultima.resultado.so_valor_baixo) continue;
    const numero = normalizarCnj(l.numero_processo);
    const lido = ultima ? ultima.resultado.valor_do_credor : 0;
    const valor = lido > 0 ? lido : l.valor_face === null ? null : Number(l.valor_face);
    const ja = porNumero.get(numero);
    if (!ja || ja.valor === null) porNumero.set(numero, { numero, valor });
  }
  return [...porNumero.values()];
}

/** Nunca lança: a leitura já foi paga e precisa ser gravada de qualquer jeito. */
export async function comMesmoCredor<T extends Leitura>(
  sb: SupabaseClient,
  prospeccaoId: string,
  leitura: T,
): Promise<T> {
  if (!leitura.ok || !soFaltaValor(leitura.resultado)) return leitura;
  const credor = leitura.resultado.credor.trim();
  // Nome solto ("Maria") ou iniciais de processo em segredo não identificam ninguém.
  if (credor.length < 10 || credor.split(/\s+/).length < 2) return leitura;
  try {
    const outros = await outrosDoCredor(sb, prospeccaoId, credor);
    return { ...leitura, resultado: somar(leitura.resultado, outros) };
  } catch (e) {
    console.error('[triagem] não somou os processos do credor:', e);
    return leitura;
  }
}
