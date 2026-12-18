import type { SupabaseClient } from '@supabase/supabase-js';

import { lerEmLotes } from '@/lib/regras/executar';
import { devedorEValor, type Cadastro, type Lido } from './devedor-e-valor';

/**
 * O processo acabou de virar credor no CRM (Distribuir ou Mandar pro CRM): o
 * cartão nasce com o devedor e o valor do cadastro, e aqui recebe os da última
 * leitura. Só troca o que ainda está como nasceu: o que alguém editou fica.
 */
export async function levarLeituraAoCrm(
  sb: SupabaseClient,
  prospeccaoIds: string[],
): Promise<number> {
  const leituras = await lerEmLotes<{
    prospeccao_id: string;
    resultado: Lido;
    processo: Cadastro & { lead_id: string | null };
  }>('leituras pro CRM', prospeccaoIds, (lote, de, ate) =>
    sb
      .from('processo_triagens')
      .select(
        'id, prospeccao_id, resultado, processo:prospeccao_precatorios!inner(lead_id, ente_devedor_nome, valor_face)',
      )
      .in('prospeccao_id', lote)
      .not('decisao', 'is', null)
      .order('created_at', { ascending: false })
      .order('id')
      .range(de, ate),
  );
  const vistos = new Set<string>();
  let levados = 0;
  for (const { prospeccao_id, resultado, processo } of leituras) {
    if (vistos.has(prospeccao_id)) continue;
    vistos.add(prospeccao_id);
    if (!processo.lead_id) continue;
    const { devedor, valor } = devedorEValor(processo, resultado);
    const { data: lead, error: erroLead } = await sb
      .from('leads')
      .select('ente_devedor, valor_processo')
      .eq('id', processo.lead_id)
      .maybeSingle<{ ente_devedor: string | null; valor_processo: number | null }>();
    if (erroLead) console.error('[triagem] não leu o credor do CRM:', erroLead.message);
    if (!lead) continue;
    const mudar: { ente_devedor?: string; valor_processo?: number } = {};
    if (
      devedor &&
      devedor !== lead.ente_devedor &&
      lead.ente_devedor === processo.ente_devedor_nome
    )
      mudar.ente_devedor = devedor;
    if (valor !== null && lead.valor_processo === null) mudar.valor_processo = valor;
    if (Object.keys(mudar).length === 0) continue;
    const { error } = await sb.from('leads').update(mudar).eq('id', processo.lead_id);
    if (error) console.error('[triagem] não levou a leitura ao CRM:', error.message);
    else levados++;
  }
  return levados;
}
