import type { OpParaMover } from '@/lib/fluxo/mover';
import type { createClient } from '@/lib/supabase/server';
import type { OperacaoParaCorrigir } from './regras';

export type OperacaoLida = OperacaoParaCorrigir &
  OpParaMover & {
    updated_at: string;
    dono_id: string;
    cedente: { pix_tipo: string | null; pix_chave: string | null; conta: string | null } | null;
  };

/** A operação como está agora: a tela preenche com ela e o servidor compara. */
export async function lerParaCorrigir(
  supabase: Awaited<ReturnType<typeof createClient>>,
  operacaoId: string,
): Promise<OperacaoLida | null> {
  const { data } = await supabase
    .from('operacoes')
    .select(
      `numero_processo, tipo, esfera, natureza, especie, tribunal, ente_devedor_id,
       valor_total, valor_principal, valor_juros, valor_selic,
       retencao_honorarios_pct, percentual_aquisicao, pss_ativo, pss_pct, pss_valor,
       previdencia_orgao, rra_ativo, rra_meses, data_base, atualizar_valores_ate,
       indice_correcao, data_autuacao, data_expedicao_oficio, loa,
       cedente_nome, cedente_cpf, observacoes,
       etapa_atual, preco_proposto, preco_aceito, updated_at, dono_id, juridico_id,
       juridico:usuarios!operacoes_juridico_id_fkey(ativo),
       cedente:operacao_cedente(pix_tipo, pix_chave, conta)`,
    )
    .eq('id', operacaoId)
    .maybeSingle<OperacaoLida>();
  return data;
}
