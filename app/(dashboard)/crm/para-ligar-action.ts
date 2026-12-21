'use server';

import type { BuscaGravada } from '@/lib/contato/telefone-para-ligar';
import { montarParaLigar, type ParaLigar } from '@/lib/crm/para-ligar';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';
import type { DecisaoIA } from '@/lib/triagem/schema';

/**
 * Contato achado e avisos da leitura, para quem vai ligar. As duas tabelas são
 * fechadas ao broker, então: primeiro confere, com a permissão de quem abriu,
 * que ele vê este credor; só depois lê pelo servidor, e devolve o recorte.
 */
export async function paraLigarDoCredor(leadId: string): Promise<ParaLigar | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: lead } = await supabase
    .from('leads')
    .select('id')
    .eq('id', leadId)
    .maybeSingle<{ id: string }>();
  if (!lead) return null;

  const sb = createServiceClient();
  const { data: proc } = await sb
    .from('prospeccao_precatorios')
    .select('id')
    .eq('lead_id', lead.id)
    .limit(1)
    .maybeSingle<{ id: string }>();
  const deQuem = proc
    ? `lead_id.eq.${lead.id},prospeccao_id.eq.${proc.id}`
    : `lead_id.eq.${lead.id}`;
  const [busca, leitura] = await Promise.all([
    sb
      .from('contato_buscas')
      .select('busca_por, encontrado, resultado')
      .or(deQuem)
      .is('erro', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<BuscaGravada>(),
    proc
      ? sb
          .from('processo_triagens')
          .select('resultado')
          .eq('prospeccao_id', proc.id)
          .not('decisao', 'is', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle<{ resultado: DecisaoIA }>()
      : null,
  ]);
  if (busca.error) console.error('[crm] não leu o contato:', busca.error.message);
  if (leitura?.error) console.error('[crm] não leu a análise:', leitura.error.message);
  return montarParaLigar(busca.data ?? undefined, leitura?.data?.resultado);
}
