import { createServiceClient } from '@/lib/supabase/service';

import { dadosParaCadastro, type DadosDaBusca } from './dados-para-cadastro';
import type { BuscaGravada } from './telefone-para-ligar';

/**
 * Lê as buscas de contato deste credor do CRM e devolve só o recorte do
 * cadastro. Quem chama já conferiu, com a permissão da pessoa, que ela vê o
 * credor, e que não é o parceiro externo. Falhou: a tela abre sem isso.
 */
export async function dadosDaBuscaDoCredor(
  leadId: string,
  credor: { nome: string; cpf: string },
): Promise<DadosDaBusca> {
  try {
    const sb = createServiceClient();
    const { data: processos, error: erroProc } = await sb
      .from('prospeccao_precatorios')
      .select('id')
      .eq('lead_id', leadId)
      .returns<{ id: string }[]>();
    if (erroProc) throw new Error(erroProc.message);
    const { data, error } = await sb
      .from('contato_buscas')
      .select('busca_por, encontrado, resultado')
      .or([`lead_id.eq.${leadId}`, ...processos.map((p) => `prospeccao_id.eq.${p.id}`)].join(','))
      .is('erro', null)
      .order('created_at', { ascending: false })
      .limit(10)
      .returns<BuscaGravada[]>();
    if (error) throw new Error(error.message);
    return dadosParaCadastro(data, credor);
  } catch (e) {
    console.error('[contato] não leu os dados do credor:', e instanceof Error ? e.message : e);
    return { nascimento: null, enderecos: [] };
  }
}
