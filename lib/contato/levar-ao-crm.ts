import type { SupabaseClient } from '@supabase/supabase-js';

import type { ContatoConsolidado } from './tipos';

type Busca = {
  prospeccao_id: string;
  busca_por: string;
  encontrado: boolean;
  resultado: (ContatoConsolidado & { cpf?: string | null }) | null;
  created_at: string;
};

/**
 * O processo virou credor no CRM (Distribuir ou Mandar pro CRM): o contato já
 * achado vai junto, pra o estagiário abrir e ligar. Só o que veio pelo CPF e
 * de credor vivo: achado pelo nome pode ser homônimo, fica no painel pra conferir.
 * Não sobrescreve telefone nem CPF que alguém já pôs.
 */
export async function levarContatoAoCrm(
  sb: SupabaseClient,
  prospeccaoIds: string[],
): Promise<number> {
  if (prospeccaoIds.length === 0) return 0;
  const { data: buscas } = await sb
    .from('contato_buscas')
    .select('prospeccao_id, busca_por, encontrado, resultado, created_at')
    .in('prospeccao_id', prospeccaoIds)
    // Tentativa que falhou (fonte fora, sem CPF) não esconde um resultado que já existe.
    .is('erro', null)
    .order('created_at', { ascending: false })
    .returns<Busca[]>();
  const ultima = new Map<string, Busca>();
  for (const b of buscas ?? []) if (!ultima.has(b.prospeccao_id)) ultima.set(b.prospeccao_id, b);

  let levados = 0;
  for (const [prospeccaoId, b] of ultima) {
    if (!b.encontrado || b.busca_por !== 'cpf' || !b.resultado) continue;
    if (b.resultado.obito === 'sim') continue;
    const melhor = b.resultado.telefones.find((t) => t.doCredor);
    if (!melhor) continue;
    const { data: proc } = await sb
      .from('prospeccao_precatorios')
      .select('numero_processo')
      .eq('id', prospeccaoId)
      .maybeSingle<{ numero_processo: string }>();
    if (!proc) continue;
    const { data: leads } = await sb
      .from('leads')
      .select('id, telefone, cpf_cnpj')
      .eq('numero_processo', proc.numero_processo)
      .returns<{ id: string; telefone: string | null; cpf_cnpj: string | null }[]>();
    for (const lead of leads ?? []) {
      const mudar: Record<string, string> = {};
      if (!lead.telefone) mudar.telefone = melhor.numero;
      if (!lead.cpf_cnpj && b.resultado.cpf) mudar.cpf_cnpj = b.resultado.cpf;
      if (Object.keys(mudar).length === 0) continue;
      const { error } = await sb.from('leads').update(mudar).eq('id', lead.id);
      if (error) console.error('[contato] não levou ao CRM:', error.message);
      else levados++;
    }
  }
  return levados;
}
