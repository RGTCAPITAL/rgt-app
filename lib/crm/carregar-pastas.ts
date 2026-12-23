import type { SupabaseClient } from '@supabase/supabase-js';
import { lerTudo } from '@/lib/regras/executar';
import type { PessoaAtiva } from '@/lib/equipe/medidas';
import { montarPastas, type LinhaPasta, type Pasta, type ResumoDia } from './pastas';

/**
 * Lê do banco o que as pastas precisam. Usado pelo CRM e pelo painel da tela
 * inicial, pra os dois mostrarem os mesmos números.
 */

/**
 * Dono e etapa de todos os credores que a pessoa enxerga (a RLS filtra).
 * Página por página: o Supabase corta em 1000 sem avisar.
 */
export function lerLinhasPastas(supabase: SupabaseClient): Promise<LinhaPasta[]> {
  return lerTudo<LinhaPasta>('pastas', (de, ate) =>
    supabase.from('leads').select('dono_id, status, distribuido_para').order('id').range(de, ate),
  );
}

/**
 * Pastas da equipe (visão do Renato e da gestão), o que cada um fez hoje e
 * quem está ativo, com o perfil (a Equipe do Dashboard mede cada perfil do seu
 * jeito). Se o resumo do dia falhar, os cartões só ficam sem a linha "Hoje".
 */
export async function pastasDaEquipe(
  supabase: SupabaseClient,
  linhas: readonly LinhaPasta[],
  hoje: string,
): Promise<{
  pastas: Pasta[];
  resumoHoje: Record<string, ResumoDia>;
  pessoas: PessoaAtiva[];
}> {
  const [{ data: resumo }, { data: equipe }] = await Promise.all([
    supabase.rpc('resumo_atividade_dia'),
    supabase
      .from('usuarios')
      .select('id, nome, perfil:perfis(slug)')
      .eq('ativo', true)
      .returns<{ id: string; nome: string | null; perfil: { slug: string } | null }[]>(),
  ]);

  // Quem trabalha credor (comercial/broker, gestão, jurídico) aparece mesmo
  // sem nenhum ainda; admin só aparece se tiver credor (contas de teste
  // ficam de fora).
  const comCredor = new Set(linhas.map((l) => l.dono_id));
  const pastas = montarPastas(
    linhas,
    (equipe ?? []).filter((u) => u.perfil?.slug !== 'admin' || comCredor.has(u.id)),
    hoje,
  );
  return {
    pastas,
    resumoHoje: (resumo as Record<string, ResumoDia> | null) ?? {},
    pessoas: (equipe ?? []).map((u) => ({
      id: u.id,
      nome: u.nome,
      slug: u.perfil?.slug ?? null,
    })),
  };
}
