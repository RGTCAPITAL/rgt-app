'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { indiceEtapa, transicoesPermitidas, type Etapa } from '@/lib/workflow';
import { veSoOSeu } from '@/lib/auth/perfis';
import { atualizarOperacaoComo } from '@/lib/fluxo/gravar';

type ChangeEtapaResult = { ok: true } | { ok: false; error: string };

export async function mudarEtapa(
  operacaoId: string,
  novaEtapa: Etapa,
  observacao: string,
): Promise<ChangeEtapaResult> {
  const supabase = await createClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) return { ok: false, error: 'Sessão expirada.' };

  const { data: usuario } = await supabase
    .from('usuarios')
    .select('perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ perfil: { slug: string } | null }>();

  const role = usuario?.perfil?.slug ?? '';
  if (!['admin', 'gestao'].includes(role)) {
    return { ok: false, error: 'Somente admin/gestão podem mudar etapa.' };
  }

  const { data: op, error: opError } = await supabase
    .from('operacoes')
    .select('etapa_atual, preco_aceito, preco_proposto')
    .eq('id', operacaoId)
    .single<{ etapa_atual: string; preco_aceito: boolean | null; preco_proposto: number | null }>();

  if (opError || !op) return { ok: false, error: 'Operação não encontrada.' };

  const permitidas = transicoesPermitidas(op.etapa_atual);
  if (!permitidas.includes(novaEtapa)) {
    return {
      ok: false,
      error: `Transição inválida: de "${op.etapa_atual}" não é possível ir direto pra "${novaEtapa}".`,
    };
  }

  if (novaEtapa === 'aceite' && op.etapa_atual === 'precificacao' && op.preco_proposto === null) {
    return { ok: false, error: 'Defina o preço antes de mandar a proposta ao credor.' };
  }

  const saindoDeAceite = op.etapa_atual === 'aceite' && novaEtapa === 'due_diligence_juridica';
  if (saindoDeAceite && op.preco_aceito !== true) {
    return {
      ok: false,
      error:
        'Não é possível avançar de "Aceite" sem que o credor tenha aceitado o preço. Registre o aceite primeiro.',
    };
  }

  const obsTrim = observacao.trim();

  // Voltar pra Precificação ou Aceite desfaz a resposta do credor: a
  // proposta vai ser refeita ou reenviada, então "aceito" não vale mais (o
  // Renato viu o valor aceito continuar lá na reunião de 03/12/2026). O preço
  // proposto fica, pra servir de ponto de partida.
  const voltando =
    indiceEtapa(novaEtapa) >= 0 && indiceEtapa(novaEtapa) < indiceEtapa(op.etapa_atual);
  const update: Record<string, unknown> = { etapa_atual: novaEtapa };
  if (voltando && (novaEtapa === 'precificacao' || novaEtapa === 'aceite')) {
    update.preco_aceito = null;
    update.responsavel_atual_id = null;
  }

  const { error: updateError } = await supabase
    .from('operacoes')
    .update(update)
    .eq('id', operacaoId);

  if (updateError) return { ok: false, error: updateError.message };

  if (obsTrim) {
    const { error: obsError } = await supabase
      .from('etapas_operacao')
      .update({ observacao: obsTrim })
      .eq('operacao_id', operacaoId)
      .is('saiu_em', null);
    if (obsError) {
      // etapa foi trocada; observação é bônus — logamos mas não falhamos
      console.error('Falha ao gravar observação da nova etapa:', obsError.message);
    }
  }

  revalidatePath(`/operacoes/${operacaoId}`);
  revalidatePath('/operacoes');
  return { ok: true };
}

export async function registrarAceite(
  operacaoId: string,
  aceitou: boolean,
  precoProposto: number | null,
): Promise<ChangeEtapaResult> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  const { data: usuario } = await supabase
    .from('usuarios')
    .select('perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ perfil: { slug: string } | null }>();

  const role = usuario?.perfil?.slug ?? '';
  if (!['admin', 'gestao', 'broker', 'comercial'].includes(role)) {
    return { ok: false, error: 'Sem permissão pra registrar aceite.' };
  }

  const { data: op } = await supabase
    .from('operacoes')
    .select('etapa_atual, preco_proposto')
    .eq('id', operacaoId)
    .single<{ etapa_atual: string; preco_proposto: number | null }>();

  if (!op || op.etapa_atual !== 'aceite') {
    return { ok: false, error: 'Aceite só pode ser registrado na etapa "Aceite".' };
  }

  // O preço é definido no painel da proposta (salvarPrecoProposto), que confere
  // a faixa de oferta da LOA. Aqui o broker só confirma o que já está salvo:
  // mandar outro número por este caminho pularia a faixa.
  if (
    veSoOSeu(role) &&
    precoProposto !== null &&
    op.preco_proposto !== null &&
    Math.abs(precoProposto - op.preco_proposto) > 0.005
  ) {
    return {
      ok: false,
      error: 'Ajuste o preço no painel da proposta antes de registrar o aceite.',
    };
  }
  if (veSoOSeu(role) && op.preco_proposto === null && aceitou) {
    return {
      ok: false,
      error: 'Defina o preço no painel da proposta antes de registrar o aceite.',
    };
  }

  // Pra aceitar, é preciso ter preço proposto (constraint operacoes_aceite_precisa_preco).
  // O valor informado agora tem precedência sobre o que já está salvo — antes era
  // `op.preco_proposto ?? informado`, o que fazia o salvo sempre vencer e o botão
  // "Ajustar valor proposto" descartar em silêncio o que o usuário digitava.
  const precoParaSalvar =
    precoProposto !== null && precoProposto > 0 ? precoProposto : op.preco_proposto;

  if (aceitou && precoParaSalvar === null) {
    return {
      ok: false,
      error: 'Pra registrar aceite é preciso informar o preço proposto ao credor.',
    };
  }

  const update: Record<string, unknown> = { preco_aceito: aceitou };
  if (precoParaSalvar !== null) update.preco_proposto = precoParaSalvar;

  // Pelo servidor: o banco não aceita aceite vindo direto do login do estagiário.
  const gravou = await atualizarOperacaoComo(operacaoId, user.id, update);
  if (!gravou.ok) return gravou;

  revalidatePath(`/operacoes/${operacaoId}`);
  return { ok: true };
}

/**
 * "Enviei a proposta": o estagiário salvou o preço, mandou ao credor e a
 * operação passa pra Aceite, esperando a resposta. Antes só gestão e admin
 * conseguiam (pelo "Mudar etapa") e o estagiário ficava parado (teste 21/12).
 */
export async function enviarProposta(operacaoId: string): Promise<ChangeEtapaResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  const { data: usuario } = await supabase
    .from('usuarios')
    .select('perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ perfil: { slug: string } | null }>();
  const role = usuario?.perfil?.slug ?? '';
  if (!['admin', 'gestao', 'broker', 'comercial'].includes(role)) {
    return { ok: false, error: 'Sem permissão pra mandar a proposta.' };
  }

  // Pelo client da pessoa: se ela não vê a operação, não acha.
  const { data: op } = await supabase
    .from('operacoes')
    .select('etapa_atual, preco_proposto')
    .eq('id', operacaoId)
    .single<{ etapa_atual: string; preco_proposto: number | null }>();
  if (!op) return { ok: false, error: 'Operação não encontrada.' };
  if (op.etapa_atual !== 'precificacao') {
    return { ok: false, error: 'A proposta já foi enviada. Atualize a página.' };
  }
  if (op.preco_proposto === null) {
    return { ok: false, error: 'Defina o preço antes de mandar a proposta ao credor.' };
  }

  const gravou = await atualizarOperacaoComo(operacaoId, user.id, { etapa_atual: 'aceite' });
  if (!gravou.ok) return gravou;

  revalidatePath(`/operacoes/${operacaoId}`);
  revalidatePath('/operacoes');
  return { ok: true };
}
