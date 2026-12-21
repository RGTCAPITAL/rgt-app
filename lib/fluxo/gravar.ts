import { createServiceClient } from '@/lib/supabase/service';

/**
 * Grava uma mudança de etapa, preço, aceite ou responsável da operação.
 *
 * Fora admin e gestão, o banco não aceita essas mudanças vindas do login da
 * pessoa (gatilho operacoes_trava_fluxo, migration 069): antes, quem chamasse
 * a API direto mudava a própria operação pra "pagamento" ou o preço pra
 * R$ 0,01. Por isso a server action confere a regra e grava por aqui, pelo
 * servidor, dizendo quem clicou (o histórico e o sino continuam com o nome
 * certo).
 *
 * Só chamar DEPOIS de conferir que a pessoa pode fazer aquilo e que ela vê a
 * operação (select pelo client dela).
 */
export async function atualizarOperacaoComo(
  operacaoId: string,
  atorId: string,
  campos: Record<string, unknown>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (Object.keys(campos).length === 0) return { ok: true };
  const { error } = await createServiceClient().rpc('atualizar_operacao_como', {
    p_id: operacaoId,
    p_ator: atorId,
    p_campos: campos,
  });
  if (error) {
    console.error('[operacao] falha ao gravar', operacaoId, error);
    return { ok: false, error: 'Não consegui gravar na operação. Tente de novo.' };
  }
  return { ok: true };
}
