'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';
import { exigirPerfil } from '@/lib/auth/roles';
import { estadoJanela, LIMITE_TEXTO_WHATSAPP } from '@/lib/whatsapp/conversas';
import { enviarTexto, whatsappConectado } from '@/lib/whatsapp/cloud-api';
import { repassarTarefasDeRegra } from '@/lib/tarefas/repassar';
import { comResposta, statusPelaResposta, type ValorResposta } from '@/lib/crm/qualificacao';
import type { DadosColetados } from '@/lib/whatsapp/robo/schema';
import { mudarStatusLead } from '../crm/actions';

type Resultado = { ok: true } | { ok: false; error: string };

/**
 * Admin ou gestão dão dono ao lead da conversa. É o dono que faz a conversa
 * aparecer pro broker (RLS de /conversas passa por leads.dono_id), e ele é
 * avisado na hora pelo sino.
 */
export async function atribuirDono(
  leadId: string,
  donoId: string,
  motivo?: string,
): Promise<Resultado> {
  const auth = await exigirPerfil(['admin', 'gestao']);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  // O dono de antes decide se as tarefas de regra precisam mudar de mão.
  const { data: antes } = await supabase
    .from('leads')
    .select('dono_id, nome')
    .eq('id', leadId)
    .maybeSingle<{ dono_id: string | null; nome: string }>();
  if (!antes) return { ok: false, error: 'Não foi possível atribuir.' };
  if (antes.dono_id === donoId) return { ok: true };

  // Pelo banco (migration 061): tirar de quem já era dono exige motivo, e a
  // troca entra no histórico do credor.
  const { error } = await supabase.rpc('trocar_dono_lead', {
    p_lead: leadId,
    p_dono: donoId,
    p_motivo: motivo?.trim() || null,
  });
  if (error) return { ok: false, error: error.message };

  // Só admin e gestão chegam aqui, e a RLS de tarefas deixa os dois mudarem
  // qualquer tarefa: o mesmo cliente basta.
  await repassarTarefasDeRegra(supabase, leadId, donoId);

  // Aviso pelo sino. Service role porque notificação não tem policy de
  // INSERT pra usuário — quem cria aviso é sempre o sistema.
  if (donoId !== auth.userId) {
    const { data: conversa } = await supabase
      .from('whatsapp_conversas')
      .select('id')
      .eq('lead_id', leadId)
      .maybeSingle<{ id: string }>();
    await createServiceClient()
      .from('notificacoes')
      .insert({
        destinatario: donoId,
        tipo: 'whatsapp',
        titulo: `Conversa atribuída a você: ${antes.nome}`,
        descricao: 'Abra pra ver o que a pessoa já contou ao robô antes de responder.',
        link: conversa ? `/conversas?c=${conversa.id}` : '/crm',
      });
  }

  revalidatePath('/conversas');
  revalidatePath('/crm');
  revalidatePath('/tarefas');
  return { ok: true };
}

/**
 * Broker tira o robô da conversa. Não volta sozinho: a pesquisa de 2026-09-23
 * é explícita que o robô não retoma uma conversa que um humano assumiu.
 */
export async function assumirConversa(conversaId: string): Promise<Resultado> {
  const auth = await exigirPerfil(['admin', 'gestao', 'broker', 'comercial']);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  // RLS limita ao broker dono do lead. `.select` pra saber se alguma linha
  // mudou: UPDATE barrado por RLS não dá erro, só não afeta nada.
  const { data, error } = await supabase
    .from('whatsapp_conversas')
    .update({
      bot_pausado: true,
      pausado_motivo: 'Broker assumiu a conversa',
      pausado_em: new Date().toISOString(),
      status: 'aguardando_humano',
    })
    .eq('id', conversaId)
    .eq('bot_pausado', false)
    .select('id');

  if (error) return { ok: false, error: error.message };
  if (!data?.length)
    return { ok: false, error: 'Conversa não encontrada ou já está com um humano.' };

  revalidatePath('/conversas');
  return { ok: true };
}

/**
 * O que o credor respondeu às perguntas da fase Qualificar, marcado por quem
 * conversa. `null` desfaz. Só com o robô parado: enquanto ele conversa, é ele
 * quem grava os dados, e a próxima mensagem apagaria a marca da pessoa.
 */
export async function responderQualificacao(
  conversaId: string,
  campo: string,
  valor: ValorResposta | null,
): Promise<Resultado> {
  const auth = await exigirPerfil(['admin', 'gestao', 'comercial']);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  // A RLS só mostra ao estagiário a conversa dos credores dele.
  const { data: conversa } = await supabase
    .from('whatsapp_conversas')
    .select('id, bot_pausado, dados_coletados, lead:leads(id, status, operacao_id)')
    .eq('id', conversaId)
    .maybeSingle<{
      id: string;
      bot_pausado: boolean;
      dados_coletados: DadosColetados | null;
      lead: { id: string; status: string; operacao_id: string | null } | null;
    }>();
  if (!conversa?.lead) return { ok: false, error: 'Conversa não encontrada.' };
  if (conversa.lead.operacao_id)
    return { ok: false, error: 'Este credor já virou operação. Continue por ela.' };
  if (!conversa.bot_pausado)
    return { ok: false, error: 'O robô ainda está conversando. Assuma a conversa primeiro.' };

  const dados = comResposta(conversa.dados_coletados, campo, valor);
  if (!dados) return { ok: false, error: 'Resposta inválida.' };

  const { data: gravou, error } = await supabase
    .from('whatsapp_conversas')
    .update({ dados_coletados: dados })
    .eq('id', conversaId)
    .eq('bot_pausado', true)
    .select('id');
  if (error) return { ok: false, error: error.message };
  if (!gravou?.length) return { ok: false, error: 'Não deu para gravar. Tente de novo.' };

  const status = statusPelaResposta(campo, valor, conversa.lead.status);
  if (status) {
    const r = await mudarStatusLead(conversa.lead.id, status);
    if (!r.ok) return r;
  }
  revalidatePath('/conversas');
  return { ok: true };
}

/**
 * Resposta do broker. A ordem dos passos é a regra:
 *
 * 1. Todas as recusas antes de gravar qualquer coisa — opt-out, janela de 24h
 *    e número conectado. Nada que não vai sair entra no registro.
 * 2. Grava a mensagem ANTES de mandar pra Meta, com status "enviando". Se o
 *    envio falhar, o registro fica como falha, mas fica.
 * 3. Atualiza o status com o resultado da Meta.
 */
export async function responderConversa(conversaId: string, texto: string): Promise<Resultado> {
  const auth = await exigirPerfil(['admin', 'gestao', 'broker', 'comercial']);
  if (!auth.ok) return { ok: false, error: auth.error };

  const conteudo = texto.trim();
  if (!conteudo) return { ok: false, error: 'Escreva a mensagem.' };
  if (conteudo.length > LIMITE_TEXTO_WHATSAPP) {
    return { ok: false, error: `Mensagem acima de ${LIMITE_TEXTO_WHATSAPP} caracteres.` };
  }

  const supabase = await createClient();
  const { data: conversa } = await supabase
    .from('whatsapp_conversas')
    .select('id, telefone, janela_expira_em, bot_pausado')
    .eq('id', conversaId)
    .maybeSingle<{
      id: string;
      telefone: string;
      janela_expira_em: string | null;
      bot_pausado: boolean;
    }>();
  if (!conversa) return { ok: false, error: 'Conversa não encontrada.' };

  const { data: saiu } = await supabase
    .from('whatsapp_optout')
    .select('id')
    .eq('telefone', conversa.telefone)
    .maybeSingle();
  if (saiu) return { ok: false, error: 'Esta pessoa pediu pra não receber mais mensagens.' };

  if (!estadoJanela(conversa.janela_expira_em).aberta) {
    return {
      ok: false,
      error: 'A janela de 24h está fechada. Só dá pra mandar um modelo aprovado pela Meta.',
    };
  }

  if (!whatsappConectado()) {
    return {
      ok: false,
      error: 'O número da RGT ainda não está conectado ao WhatsApp. Nada foi enviado.',
    };
  }

  const { data: msg, error: erroGravar } = await supabase
    .from('whatsapp_mensagens')
    .insert({
      conversa_id: conversa.id,
      direcao: 'saida',
      autor: 'humano',
      autor_id: auth.userId,
      tipo: 'texto',
      conteudo,
      status_entrega: 'enviando',
    })
    .select('id')
    .single<{ id: string }>();
  if (erroGravar || !msg) {
    return { ok: false, error: 'Não foi possível registrar a mensagem. Nada foi enviado.' };
  }

  // Humano escreveu: o robô sai, se ainda estava conduzindo.
  if (!conversa.bot_pausado) {
    await supabase
      .from('whatsapp_conversas')
      .update({
        bot_pausado: true,
        pausado_motivo: 'Broker respondeu',
        pausado_em: new Date().toISOString(),
        status: 'aguardando_humano',
      })
      .eq('id', conversa.id);
  }

  const envio = await enviarTexto(conversa.telefone, conteudo);

  // Service role porque broker não tem UPDATE em mensagens, de propósito. O
  // trigger da 044 garante que só o status e o id da Meta mudam.
  await createServiceClient()
    .from('whatsapp_mensagens')
    .update(
      envio.ok
        ? { wa_message_id: envio.waMessageId, status_entrega: 'enviada' }
        : { status_entrega: 'falhou' },
    )
    .eq('id', msg.id);

  revalidatePath('/conversas');
  return envio.ok ? { ok: true } : { ok: false, error: envio.erro };
}
