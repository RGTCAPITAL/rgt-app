'use server';

import { createClient } from '@/lib/supabase/server';
import type { ContatoConsolidado, Fonte } from '@/lib/contato/tipos';

export type ContatoDoProcesso = {
  fonte: Fonte;
  buscaPor: string;
  cpfOrigem: string | null;
  encontrado: boolean;
  motivo: string | null;
  quando: string;
  contato: (ContatoConsolidado & { situacaoReceita?: string | null }) | null;
} | null;

/**
 * Última busca de contato do processo (feita pela Rita depois de "Vale ligar"
 * ou pelo botão do CRM). Só lê: quem não pode ver, a política do banco esconde.
 */
export async function contatoDoProcesso(prospeccaoId: string): Promise<ContatoDoProcesso> {
  const supabase = await createClient();
  const { data } = await supabase
    .from('contato_buscas')
    .select('fonte, busca_por, cpf_origem, encontrado, motivo, resultado, created_at')
    .eq('prospeccao_id', prospeccaoId)
    // Tentativa que falhou (fonte fora, sem CPF) não esconde um resultado que já existe.
    .order('erro', { ascending: true, nullsFirst: true })
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{
      fonte: Fonte;
      busca_por: string;
      cpf_origem: string | null;
      encontrado: boolean;
      motivo: string | null;
      resultado: NonNullable<ContatoDoProcesso>['contato'];
      created_at: string;
    }>();
  if (!data) return null;
  return {
    fonte: data.fonte,
    buscaPor: data.busca_por,
    cpfOrigem: data.cpf_origem,
    encontrado: data.encontrado,
    motivo: data.motivo,
    quando: data.created_at,
    contato: data.resultado,
  };
}
