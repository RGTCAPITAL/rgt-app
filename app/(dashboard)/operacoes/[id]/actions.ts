'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { transicoesPermitidas, type Etapa } from '@/lib/workflow';
import { veSoOSeu } from '@/lib/auth/perfis';
import { atualizarOperacaoComo } from '@/lib/fluxo/gravar';
import { advogadoAtivo, lerParaMover, mover } from '@/lib/fluxo/mover';
import { etapaAntesDeCancelar, tarefasQueVoltam } from '@/lib/fluxo/mudar-etapa';
import { TAREFA } from '@/lib/fluxo/passagens';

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

  const { data: op, error: opError } = await lerParaMover(supabase, operacaoId);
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
  if (novaEtapa === 'cancelada' && !obsTrim) {
    return { ok: false, error: 'Escreva o motivo do cancelamento.' };
  }
  return mover(supabase, user.id, operacaoId, op, novaEtapa, obsTrim);
}

/**
 * Desfaz o cancelamento: um "Não aprovo" clicado por engano, ou o Renato que
 * mudou de ideia. Só admin e com motivo. A operação volta para a etapa em que
 * estava, com quem estava, com o aceite do credor, os pareceres e as tarefas que
 * o cancelamento fechou. Finalizada não reabre: já foi paga.
 */
export async function reabrirOperacao(
  operacaoId: string,
  motivo: string,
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
  if (usuario?.perfil?.slug !== 'admin') {
    return { ok: false, error: 'Só um admin pode reabrir a operação.' };
  }

  const texto = motivo.trim();
  if (!texto) return { ok: false, error: 'Escreva o motivo para reabrir.' };

  const [{ data: op }, { data: historico }, { data: concluidas }] = await Promise.all([
    lerParaMover(supabase, operacaoId),
    supabase
      .from('etapas_operacao')
      .select('etapa, entrou_em, autorizado_por_id')
      .eq('operacao_id', operacaoId)
      .order('entrou_em', { ascending: false })
      .returns<{ etapa: string; entrou_em: string; autorizado_por_id: string | null }[]>(),
    supabase
      .from('tarefas')
      .select('id, titulo, concluida_em, concluida_por_id')
      .eq('operacao_id', operacaoId)
      .eq('status', 'concluida')
      .returns<
        {
          id: string;
          titulo: string;
          concluida_em: string | null;
          concluida_por_id: string | null;
        }[]
      >(),
  ]);
  if (!op) return { ok: false, error: 'Operação não encontrada.' };
  if (op.etapa_atual !== 'cancelada') {
    return { ok: false, error: 'Esta operação não está cancelada. Atualize a página.' };
  }
  const cancelamento = historico?.[0];
  const etapa = etapaAntesDeCancelar(historico ?? []);
  if (!cancelamento || !etapa) {
    return { ok: false, error: 'Não achei em que etapa a operação estava.' };
  }

  const voltam = tarefasQueVoltam(
    concluidas ?? [],
    { em: cancelamento.entrou_em, porId: cancelamento.autorizado_por_id },
    advogadoAtivo(op) !== null,
  );
  const reaberta = await mover(supabase, user.id, operacaoId, op, etapa, `Reaberta: ${texto}`, {
    pedidoDoJuridico: voltam.some((t) => t.titulo.startsWith(TAREFA.pedidoDoJuridico)),
  });
  if (!reaberta.ok || !voltam.length) return reaberta;

  const { error } = await supabase
    .from('tarefas')
    .update({ status: 'pendente', concluida_em: null, concluida_por_id: null })
    .in(
      'id',
      voltam.map((t) => t.id),
    );
  if (error) console.error('[etapa] falha ao devolver as tarefas:', error.message);
  return reaberta;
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
  // a faixa de oferta da LOA. Aqui só se confirma o que já está salvo: outro
  // número (tela aberta antes de uma nova negociação) pularia a faixa.
  if (
    precoProposto !== null &&
    op.preco_proposto !== null &&
    Math.abs(precoProposto - op.preco_proposto) > 0.005
  ) {
    return {
      ok: false,
      error: 'O preço mudou desde que a tela foi aberta. Atualize a página e confira.',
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
