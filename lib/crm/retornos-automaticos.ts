import type { SupabaseClient } from '@supabase/supabase-js';
import { TITULOS_RETORNO_AUTOMATICO } from './registro-hoje';

/**
 * Cancela os retornos em aberto que o "O que aconteceu?" criou sozinho neste
 * credor. Usado quando eles deixam de valer: o credor voltou para Novo, foi
 * para Perdido, virou operação ou recebeu outra resposta (achados 4 e 5 do
 * teste de 22/12: ficaram 2 retornos marcados e o cartão dizia "Retorno
 * amanhã" num credor de volta em Novo). O retorno que a pessoa marcou à mão
 * continua. Falha só vai pro log: a mudança principal já foi gravada.
 */
export async function cancelarRetornosAutomaticos(
  supabase: SupabaseClient,
  leadId: string,
): Promise<void> {
  const { error } = await supabase
    .from('tarefas')
    .update({ status: 'cancelada', concluida_em: null, concluida_por_id: null })
    .eq('lead_id', leadId)
    .eq('status', 'pendente')
    .not('criado_por_id', 'is', null)
    .in('titulo', [...TITULOS_RETORNO_AUTOMATICO]);
  if (error) console.error('[crm] falha ao cancelar retornos automáticos', error.message);
}
