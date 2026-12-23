import type { SupabaseClient } from '@supabase/supabase-js';
import { TITULOS_RETORNO_AUTOMATICO } from '@/lib/crm/registro-hoje';

/**
 * Lead que troca de dono leva junto as tarefas abertas que as regras
 * automáticas criaram pra ele. Sem isso a tarefa ficava com o dono antigo,
 * que nem enxerga mais o lead (a RLS de leads é por dono), e o novo dono não
 * sabia que havia follow-up a fazer.
 *
 * Vão a tarefa de regra (criado_por_id nulo) e o retorno que a tela Hoje cria
 * no clique ("Cobrar resposta…"): com o dono antigo, o novo não conseguia
 * fechar (RLS de tarefas) e o credor voltava todo dia como atrasado. A tarefa
 * que uma pessoa escreveu foi endereçada de propósito, e quem repassa é ela.
 */

const ABERTAS = ['pendente', 'em_andamento'] as const;

/**
 * Mesmo critério de quem a regra escolhe ao criar a tarefa (decidir.ts): lead
 * sem dono vai pra gestão. O CHECK tarefas_destinatario exige um dos dois.
 */
export function destinoDaTarefaDeRegra(donoId: string | null) {
  return donoId
    ? { destinatario_id: donoId, destinatario_perfil: null }
    : { destinatario_id: null, destinatario_perfil: 'gestao' as const };
}

/**
 * Chame só DEPOIS de gravar o novo dono, com o mesmo cliente (com RLS) da
 * action. Não lança: a troca de dono já valeu e não deve ser desfeita por
 * isto; a falha vai pro log da Vercel.
 */
export async function repassarTarefasDeRegra(
  supabase: SupabaseClient,
  leadId: string,
  novoDonoId: string | null,
): Promise<void> {
  const destino = destinoDaTarefaDeRegra(novoDonoId);
  const [deRegra, automaticos] = await Promise.all([
    supabase
      .from('tarefas')
      .update(destino)
      .eq('lead_id', leadId)
      .is('criado_por_id', null)
      .in('status', ABERTAS),
    supabase
      .from('tarefas')
      .update(destino)
      .eq('lead_id', leadId)
      .not('criado_por_id', 'is', null)
      .in('titulo', [...TITULOS_RETORNO_AUTOMATICO])
      .in('status', ABERTAS),
  ]);
  const error = deRegra.error ?? automaticos.error;
  if (error) {
    console.error(
      `[tarefas] lead ${leadId} trocou de dono, mas há tarefas automáticas que ficaram com o anterior:`,
      error.message,
    );
  }
}
