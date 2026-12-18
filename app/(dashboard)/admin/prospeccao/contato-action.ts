'use server';

import { createClient } from '@/lib/supabase/server';
import type { ContatoConsolidado } from '@/lib/contato/tipos';

export type ContatoDoProcesso = {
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
    .select('busca_por, cpf_origem, encontrado, motivo, resultado, created_at')
    .eq('prospeccao_id', prospeccaoId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{
      busca_por: string;
      cpf_origem: string | null;
      encontrado: boolean;
      motivo: string | null;
      resultado: NonNullable<ContatoDoProcesso>['contato'];
      created_at: string;
    }>();
  if (!data) return null;
  return {
    buscaPor: data.busca_por,
    cpfOrigem: data.cpf_origem,
    encontrado: data.encontrado,
    motivo: data.motivo,
    quando: data.created_at,
    contato: data.resultado,
  };
}
