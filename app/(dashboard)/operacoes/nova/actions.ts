'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { montarLinha } from './linha';
import { erroNoCpf, step1Schema, step2Schema } from './schemas';
import { cancelarRetornosAutomaticos } from '@/lib/crm/retornos-automaticos';
import { avisarOperacaoNova } from '@/lib/avisos/gravar';
import { guardarOficioNaOperacao } from '@/lib/documentos/oficio-lido';

type PayloadNovaOperacao = {
  step1: Record<string, unknown>;
  step2: Record<string, unknown>;
  leadId?: string;
  /** O PDF que a IA leu, à espera da operação (lib/documentos/oficio-lido.ts). */
  oficio?: { caminho: string; nome: string };
};

export type CriarOperacaoResult = { ok: true; id: string } | { ok: false; error: string };

export async function criarOperacao(payload: PayloadNovaOperacao): Promise<CriarOperacaoResult> {
  const s1 = step1Schema.safeParse(payload.step1);
  if (!s1.success)
    return { ok: false, error: 'Dados do ativo inválidos: ' + s1.error.issues[0]?.message };

  const s2 = step2Schema.safeParse(payload.step2);
  if (!s2.success) return { ok: false, error: 'Valores inválidos: ' + s2.error.issues[0]?.message };

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) return { ok: false, error: 'Sessão expirada. Faça login novamente.' };

  const { data: usuarioComPerfil, error: perfilError } = await supabase
    .from('usuarios')
    .select('id, nome, perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ id: string; nome: string | null; perfil: { slug: string } | null }>();

  if (perfilError || !usuarioComPerfil) {
    return { ok: false, error: 'Perfil de usuário não encontrado.' };
  }

  const isBroker = usuarioComPerfil.perfil?.slug === 'broker';
  const cpfErrado = isBroker ? null : erroNoCpf(s1.data.cedente_cpf);
  if (cpfErrado) return { ok: false, error: cpfErrado };

  const linha = montarLinha(s1.data, s2.data);
  const insertRow = {
    ...linha,
    cedente_data_nascimento: s1.data.cedente_data_nascimento || null,
    cedente_estado_civil: s1.data.cedente_estado_civil || null,
    dono_id: user.id,
    broker_id: isBroker ? user.id : null,
  };

  const { data: nova, error: insertError } = await supabase
    .from('operacoes')
    .insert(insertRow)
    .select('id')
    .single();

  if (insertError) {
    // 23505 = unique_violation. O índice compara só os dígitos do CNJ, então
    // pega a duplicata mesmo quando a máscara é diferente.
    if (insertError.code === '23505' && insertError.message.includes('cnj_normalizado')) {
      return {
        ok: false,
        error: 'Já existe uma operação para este processo. Busque por ele na lista de operações.',
      };
    }
    return { ok: false, error: insertError.message };
  }

  // Se veio de um lead, marca ele como 'ganho' + linka operacao
  if (payload.leadId) {
    const { error: leadErr } = await supabase
      .from('leads')
      .update({ status: 'ganho', operacao_id: nova.id })
      .eq('id', payload.leadId);
    if (leadErr) {
      // Operação foi criada; falha ao atualizar lead não é fatal — logamos
      console.error(
        `Operação ${nova.id} criada mas falhou update do lead ${payload.leadId}:`,
        leadErr.message,
      );
    } else {
      // O retorno automático ("Cobrar resposta…") ficava aberto em Tarefas,
      // atrasado, num credor que já virou operação.
      await cancelarRetornosAutomaticos(supabase, payload.leadId);
    }
    revalidatePath('/crm');
  }

  // Aviso "Operação nova: <credor> · <valor>" para admin e gestão (achado 7 do
  // teste de 22/12: a operação nascia em Precificação sem ninguém saber).
  // Antes do redirect, que lança erro de propósito; e fora de try, porque
  // avisarOperacaoNova nunca lança: falha só vai para o log.
  // O ofício segue a mesma regra: guardarOficioNaOperacao também nunca lança.
  const [oficioFoi] = await Promise.all([
    payload.oficio && !isBroker
      ? guardarOficioNaOperacao({
          supabase,
          userId: user.id,
          operacaoId: nova.id,
          oficio: payload.oficio,
        })
      : null,
    avisarOperacaoNova({
      operacaoId: nova.id,
      credor: insertRow.cedente_nome,
      valor: linha.valor_total,
      criadorId: user.id,
      criadorNome: usuarioComPerfil.nome,
    }),
  ]);

  revalidatePath('/operacoes');
  const oficio = oficioFoi === null ? '' : `&oficio=${oficioFoi ? 'sim' : 'nao'}`;
  redirect(`/operacoes/${nova.id}?nova=1${oficio}`);
}
