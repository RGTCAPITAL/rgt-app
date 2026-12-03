import type { SupabaseClient } from '@supabase/supabase-js';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { itensDoBloco, situacaoBloco } from '@/lib/documentos/blocos';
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
): Promise<{ ok: true; ctx: ContextoFluxo; op: OpFluxo } | { ok: false; error: string }> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  const [{ data: op }, { data: usuario }, { data: docs }] = await Promise.all([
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
  ]);

  if (!op) return { ok: false, error: 'Operação não encontrada.' };
  if (!usuario?.ativo || !usuario.perfil) return { ok: false, error: 'Usuário inativo.' };

  const tipos = new Set((docs ?? []).map((d: { tipo: string }) => d.tipo));
  const docCtx = {
    tipoAtivo: op.tipo,
    estadoCivil: op.cedente_estado_civil,
    dataNascimento: op.cedente_data_nascimento,
    hojeIso: hojeEmSaoPaulo(),
  };

  return {
    ok: true,
    op,
    ctx: {
      etapa: op.etapa_atual,
      precoAceito: op.preco_aceito,
      perfil: usuario.perfil.slug as Perfil,
      userId: user.id,
      donoId: op.dono_id,
      juridicoId: op.juridico_id,
      responsavelId: op.responsavel_atual_id,
      cedenteCompleto: situacaoBloco(itensDoBloco('cedente', docCtx), tipos).completo,
      certidoesCompletas: situacaoBloco(itensDoBloco('certidoes', docCtx), tipos).completo,
      temEscritura: tipos.has('escritura_cessao'),
      temComprovantePagamento: tipos.has('comprovante_pagamento'),
    },
  };
}
