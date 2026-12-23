'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { destinoDaTarefa } from '@/lib/tarefas/destino';

type Result = { ok: true } | { ok: false; error: string };

const PERFIS = ['admin', 'gestao', 'juridico', 'broker', 'comercial'] as const;
const STATUS = ['pendente', 'em_andamento', 'concluida', 'cancelada'] as const;

export async function criarTarefa(payload: {
  operacaoId: string;
  titulo: string;
  descricao?: string;
  destinatarioPerfil?: string;
  destinatarioId?: string;
  prazo?: string;
}): Promise<Result> {
  const titulo = payload.titulo.trim();
  if (!titulo) return { ok: false, error: 'Título obrigatório.' };
  if (!payload.destinatarioPerfil && !payload.destinatarioId) {
    return { ok: false, error: 'Escolha um destinatário (perfil ou pessoa).' };
  }
  if (
    payload.destinatarioPerfil &&
    !PERFIS.includes(payload.destinatarioPerfil as (typeof PERFIS)[number])
  ) {
    return { ok: false, error: 'Perfil inválido.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  // Tudo com o login de quem cria: só acha a operação quem pode ver.
  const falhou = { ok: false, error: 'Não deu para criar a tarefa. Tente de novo.' } as const;
  const { data: contas, error: erroContas } = await supabase
    .from('usuarios')
    .select('id, perfil:perfis(slug)')
    .in('id', [user.id, ...(payload.destinatarioId ? [payload.destinatarioId] : [])])
    .returns<{ id: string; perfil: { slug: string } | null }[]>();
  if (erroContas) return falhou;
  const perfilDe = (id?: string) => contas.find((c) => c.id === id)?.perfil?.slug ?? null;
  const pessoaPerfil = perfilDe(payload.destinatarioId);
  let juridicoId: string | null = null;
  if (payload.destinatarioPerfil === 'juridico' || pessoaPerfil === 'juridico') {
    const { data: op, error: erroOp } = await supabase
      .from('operacoes')
      .select('juridico_id')
      .eq('id', payload.operacaoId)
      .maybeSingle<{ juridico_id: string | null }>();
    if (erroOp || !op) return falhou;
    juridicoId = op.juridico_id;
  }
  const destino = destinoDaTarefa({
    criador: perfilDe(user.id),
    perfil: payload.destinatarioPerfil || null,
    pessoaId: payload.destinatarioId || null,
    pessoaPerfil,
    juridicoId,
  });
  if (!destino.ok) return destino;

  const { error } = await supabase.from('tarefas').insert({
    operacao_id: payload.operacaoId,
    titulo,
    descricao: payload.descricao?.trim() || null,
    criado_por_id: user.id,
    destinatario_perfil: destino.destinatario_perfil,
    destinatario_id: destino.destinatario_id,
    prazo: payload.prazo || null,
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath(`/operacoes/${payload.operacaoId}`);
  revalidatePath('/tarefas');
  return { ok: true };
}

export async function atualizarStatusTarefa(tarefaId: string, novoStatus: string): Promise<Result> {
  if (!STATUS.includes(novoStatus as (typeof STATUS)[number])) {
    return { ok: false, error: 'Status inválido.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  const update: Record<string, unknown> = { status: novoStatus };
  if (novoStatus === 'concluida') {
    update.concluida_em = new Date().toISOString();
    update.concluida_por_id = user.id;
  } else {
    update.concluida_em = null;
    update.concluida_por_id = null;
  }

  const { data, error } = await supabase
    .from('tarefas')
    .update(update)
    .eq('id', tarefaId)
    .select('id, operacao_id')
    .maybeSingle();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'Tarefa não encontrada ou sem permissão.' };

  revalidatePath(`/operacoes/${data.operacao_id}`);
  revalidatePath('/tarefas');
  return { ok: true };
}
