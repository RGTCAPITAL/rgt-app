import type { SupabaseClient } from '@supabase/supabase-js';
import { certidoesDaOperacao, type CertidoesLidas } from '@/lib/certidoes/carregar';
import { documentosSemPapel } from '@/lib/certidoes/situacao';
import { checklists } from '@/lib/documentos/completos';
import type { ContextoFluxo, Perfil } from './passagens';

export type OpFluxo = {
  id: string;
  cedente_nome: string;
  etapa_atual: string;
  preco_aceito: boolean | null;
  dono_id: string;
  juridico_id: string | null;
  responsavel_atual_id: string | null;
  tipo: string;
  cedente_estado_civil: string | null;
  cedente_data_nascimento: string | null;
};

/**
 * Lê do banco tudo que as regras das passagens precisam: a operação, o perfil
 * de quem está logado e quais documentos já foram enviados. Usado pela página
 * (pra desenhar o painel) e pelas server actions (pra conferir antes de gravar).
 */
export async function carregarContextoFluxo(
  supabase: SupabaseClient,
  operacaoId: string,
): Promise<
  | {
      ok: true;
      ctx: ContextoFluxo;
      op: OpFluxo;
      certidoesFaltando: number;
      certidoesSemArquivo: string[];
      certidoes: CertidoesLidas;
    }
  | { ok: false; error: string }
> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  const [{ data: op }, { data: usuario }, { data: docs }, certidoes] = await Promise.all([
    supabase
      .from('operacoes')
      .select(
        `id, cedente_nome, etapa_atual, preco_aceito, dono_id, juridico_id, responsavel_atual_id,
         tipo, cedente_estado_civil, cedente_data_nascimento`,
      )
      .eq('id', operacaoId)
      .single<OpFluxo>(),
    supabase
      .from('usuarios')
      .select('ativo, perfil:perfis(slug)')
      .eq('id', user.id)
      .single<{ ativo: boolean; perfil: { slug: string } | null }>(),
    supabase.from('documentos').select('tipo').eq('operacao_id', operacaoId),
    certidoesDaOperacao(supabase, operacaoId),
  ]);

  if (!op) return { ok: false, error: 'Operação não encontrada.' };
  if (!usuario?.ativo || !usuario.perfil) return { ok: false, error: 'Usuário inativo.' };

  const tipos = new Set((docs ?? []).map((d: { tipo: string }) => d.tipo));
  // O órgão respondeu que tem pendência e não deu papel: não há o que anexar, e
  // exigir um arquivo faria a pessoa anexar qualquer coisa para sair da etapa.
  const respondidos = new Set([
    ...tipos,
    ...(certidoes.ok ? documentosSemPapel(certidoes.certidoes) : []),
  ]);
  const { cedenteCompleto, certidoesCompletas, certidoesFaltando, certidoesSemArquivo } =
    checklists(op, respondidos);

  return {
    ok: true,
    op,
    certidoesFaltando,
    certidoesSemArquivo,
    certidoes,
    ctx: {
      etapa: op.etapa_atual,
      precoAceito: op.preco_aceito,
      perfil: usuario.perfil.slug as Perfil,
      userId: user.id,
      donoId: op.dono_id,
      juridicoId: op.juridico_id,
      responsavelId: op.responsavel_atual_id,
      cedenteCompleto,
      certidoesCompletas,
      temEscritura: tipos.has('escritura_cessao'),
      temComprovantePagamento: tipos.has('comprovante_pagamento'),
    },
  };
}
