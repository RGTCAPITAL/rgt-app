import type { SupabaseClient } from '@supabase/supabase-js';
import { coletarTribunal } from './coleta-diaria';
import { SIGLAS_VALIDAS } from './tribunais';

/**
 * A parte do robô noturno que mexe no banco (a busca e a triagem ficam em
 * coleta-diaria.ts). Cada (dia, tribunal) é uma linha em `diario_coletas`:
 * pendente → rodando → feito | erro. Quem chama vai pedindo a próxima até a
 * fila acabar ou o tempo dele acabar; a próxima chamada continua de onde parou.
 *
 * Processo que já está no banco (vindo de qualquer lote) não entra de novo.
 * O que entra fica com `fonte_lote = 'diario:<dia>'` — é por aí que a tela
 * sabe que veio do Diário e de que noite.
 */

export const LOTE_DIARIO = (dia: string) => `diario:${dia}`;

/** Cria as linhas pendentes de um dia (todas as siglas, ou as pedidas). */
export async function prepararDia(
  sb: SupabaseClient,
  dia: string,
  tribunais: readonly string[] = [...SIGLAS_VALIDAS],
): Promise<number> {
  const linhas = tribunais
    .filter((t) => SIGLAS_VALIDAS.has(t))
    .map((tribunal) => ({ dia, tribunal, status: 'pendente' }));
  const { error, count } = await sb
    .from('diario_coletas')
    .upsert(linhas, { onConflict: 'dia,tribunal', ignoreDuplicates: true, count: 'exact' });
  if (error) throw new Error(`prepararDia: ${error.message}`);
  return count ?? 0;
}

export type ResumoTribunal = {
  dia: string;
  tribunal: string;
  publicacoes: number;
  processos: number;
  novos: number;
  jaNoBanco: number;
  descartados: Record<string, number>;
};

/** Pega a próxima pendente, busca no Diário e grava. Null = fila vazia. */
export async function processarProxima(sb: SupabaseClient): Promise<ResumoTribunal | null> {
  const { data: prox } = await sb
    .from('diario_coletas')
    .select('id, dia, tribunal')
    .eq('status', 'pendente')
    .order('dia')
    .order('tribunal')
    .limit(1)
    .maybeSingle<{ id: string; dia: string; tribunal: string }>();
  if (!prox) return null;

  // Marca como rodando só se ainda estiver pendente (duas execuções juntas não
  // pegam o mesmo tribunal).
  const { data: peguei } = await sb
    .from('diario_coletas')
    .update({ status: 'rodando', iniciado_em: new Date().toISOString(), erro: null })
    .eq('id', prox.id)
    .eq('status', 'pendente')
    .select('id');
  if (!peguei?.length) return processarProxima(sb);

  try {
    const r = await coletarTribunal(prox.tribunal, prox.dia);

    // O que já existe no banco, em qualquer lote.
    const cnjs = r.entram.map((p) => p.numero_processo);
    const existentes = new Set<string>();
    for (let i = 0; i < cnjs.length; i += 500) {
      const { data, error } = await sb
        .from('prospeccao_precatorios')
        .select('numero_processo')
        .in('numero_processo', cnjs.slice(i, i + 500));
      if (error) throw new Error(`consulta de existentes: ${error.message}`);
      for (const d of data ?? []) existentes.add(d.numero_processo);
    }

    const agora = new Date().toISOString();
    const novos = r.entram
      .filter((p) => !existentes.has(p.numero_processo))
      .map((p) => ({
        ...p,
        fonte_lote: LOTE_DIARIO(prox.dia),
        status: 'enriquecido',
        judit_status: 'ok',
        judit_enriquecido_em: agora,
      }));
    for (let i = 0; i < novos.length; i += 500) {
      const { error } = await sb.from('prospeccao_precatorios').upsert(novos.slice(i, i + 500), {
        onConflict: 'numero_processo,fonte_lote',
        ignoreDuplicates: true,
      });
      if (error) throw new Error(`gravação: ${error.message}`);
    }

    await sb
      .from('diario_coletas')
      .update({
        status: 'feito',
        publicacoes: r.publicacoes,
        processos: r.processos,
        novos: novos.length,
        descartados: r.descartados,
        cortado: r.cortado,
        terminado_em: new Date().toISOString(),
      })
      .eq('id', prox.id);

    return {
      dia: prox.dia,
      tribunal: prox.tribunal,
      publicacoes: r.publicacoes,
      processos: r.processos,
      novos: novos.length,
      jaNoBanco: r.entram.length - novos.length,
      descartados: r.descartados,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sb
      .from('diario_coletas')
      .update({ status: 'erro', erro: msg.slice(0, 500), terminado_em: new Date().toISOString() })
      .eq('id', prox.id);
    return {
      dia: prox.dia,
      tribunal: prox.tribunal,
      publicacoes: 0,
      processos: 0,
      novos: 0,
      jaNoBanco: 0,
      descartados: { erro: 1 },
    };
  }
}

/** Põe de volta na fila os tribunais que deram erro num dia (o Diário às vezes
 * responde "sistema muito ocupado"). Devolve quantos voltaram. */
export async function retentarErros(sb: SupabaseClient, dia: string): Promise<number> {
  const { data, error } = await sb
    .from('diario_coletas')
    .update({ status: 'pendente' })
    .eq('dia', dia)
    .eq('status', 'erro')
    .select('id');
  if (error) throw new Error(`retentarErros: ${error.message}`);
  return data?.length ?? 0;
}

/** Roda a fila até acabar ou até `limiteMs`. */
export async function rodarFila(
  sb: SupabaseClient,
  limiteMs: number,
): Promise<{ feitos: ResumoTribunal[]; acabou: boolean }> {
  const inicio = Date.now();
  const feitos: ResumoTribunal[] = [];
  while (Date.now() - inicio < limiteMs) {
    const r = await processarProxima(sb);
    if (!r) return { feitos, acabou: true };
    feitos.push(r);
  }
  return { feitos, acabou: false };
}
