'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { erroNoCpf, selicParaGravar, step1Schema, step2Schema } from './schemas';
import { titleCase } from '@/lib/formatters';
import { parseDinheiroBR } from '@/lib/leads-import';
import { cancelarRetornosAutomaticos } from '@/lib/crm/retornos-automaticos';
import { avisarOperacaoNova } from '@/lib/avisos/gravar';

type PayloadNovaOperacao = {
  step1: Record<string, unknown>;
  step2: Record<string, unknown>;
  leadId?: string;
};

export type CriarOperacaoResult = { ok: true; id: string } | { ok: false; error: string };

function parseNumero(v: unknown): number {
  return Number(String(v ?? '').replace(',', '.'));
}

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

  // Reais no formato brasileiro ("1.500.000,00"); o schema já recusou o resto.
  const valor_principal = parseDinheiroBR(s2.data.valor_principal) ?? 0;
  const valor_juros = parseDinheiroBR(s2.data.valor_juros) ?? 0;
  const valor_selic = s2.data.valor_selic ? (parseDinheiroBR(s2.data.valor_selic) ?? 0) : 0;
  const valor_total = valor_principal + valor_juros + valor_selic;

  const insertRow = {
    numero_processo: s1.data.numero_processo,
    tipo: s1.data.tipo,
    esfera: s1.data.esfera,
    natureza: s1.data.natureza,
    especie: s1.data.especie,
    tribunal: s1.data.tribunal,
    ente_devedor_id: s1.data.ente_devedor_id,
    valor_total,
    valor_principal,
    valor_juros,
    valor_selic: selicParaGravar(s1.data.tipo, valor_selic),
    retencao_honorarios_pct: parseNumero(s2.data.retencao_honorarios_pct),
    percentual_aquisicao: parseNumero(s2.data.percentual_aquisicao),
    pss_ativo: s2.data.pss_ativo,
    pss_pct: s2.data.pss_ativo ? parseNumero(s2.data.pss_pct) : null,
    previdencia_orgao: s2.data.pss_ativo ? s2.data.previdencia_orgao?.trim() || null : null,
    rra_ativo: s2.data.rra_ativo,
    rra_meses: s2.data.rra_ativo ? Number(s2.data.rra_meses) : null,
    data_base: s1.data.data_base,
    indice_correcao: s1.data.indice_correcao,
    data_autuacao: s1.data.data_autuacao || null,
    data_expedicao_oficio: s1.data.data_expedicao_oficio || null,
    loa: s1.data.loa ? Number(s1.data.loa) : null,
    cedente_nome: titleCase(s1.data.cedente_nome),
    cedente_cpf: s1.data.cedente_cpf,
    cedente_data_nascimento: s1.data.cedente_data_nascimento || null,
    cedente_estado_civil: s1.data.cedente_estado_civil || null,
    observacoes: s2.data.observacoes || null,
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
  await avisarOperacaoNova({
    operacaoId: nova.id,
    credor: insertRow.cedente_nome,
    valor: valor_total,
    criadorId: user.id,
    criadorNome: usuarioComPerfil.nome,
  });

  revalidatePath('/operacoes');
  redirect(`/operacoes/${nova.id}?nova=1`);
}
