'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { indiceEtapa, labelEtapa, transicoesPermitidas, type Etapa } from '@/lib/workflow';
import { veSoOSeu } from '@/lib/auth/perfis';
import { atualizarOperacaoComo } from '@/lib/fluxo/gravar';
import { idsAConcluir } from '@/lib/fluxo/concluir-tarefas';
import {
  analistaPadrao,
  comQuemFica,
  etapaAntesDeCancelar,
  tarefasQueFecham,
  tarefasQueVoltam,
} from '@/lib/fluxo/mudar-etapa';
import { TAREFA } from '@/lib/fluxo/passagens';

type ChangeEtapaResult = { ok: true } | { ok: false; error: string };
type Supa = Awaited<ReturnType<typeof createClient>>;

type OpParaMover = {
  etapa_atual: string;
  preco_aceito: boolean | null;
  preco_proposto: number | null;
  cedente_nome: string;
  juridico_id: string | null;
  juridico: { ativo: boolean } | null;
};

function lerParaMover(supabase: Supa, operacaoId: string) {
  return supabase
    .from('operacoes')
    .select(
      'etapa_atual, preco_aceito, preco_proposto, cedente_nome, juridico_id, juridico:usuarios!operacoes_juridico_id_fkey(ativo)',
    )
    .eq('id', operacaoId)
    .single<OpParaMover>();
}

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

/** Advogado com a conta desativada não recebe: a tela pede para escolher outro. */
function advogadoAtivo(op: OpParaMover): string | null {
  return op.juridico?.ativo ? op.juridico_id : null;
}

/** Grava a etapa nova, com quem a operação fica e as tarefas. As regras ficam em quem chama. */
async function mover(
  supabase: Supa,
  userId: string,
  operacaoId: string,
  op: OpParaMover,
  novaEtapa: Etapa,
  obsTrim: string,
  { pedidoDoJuridico = false } = {},
): Promise<ChangeEtapaResult> {
  // Voltar pra Precificação ou Aceite desfaz a resposta do credor: a
  // proposta vai ser refeita ou reenviada, então "aceito" não vale mais (o
  // Renato viu o valor aceito continuar lá na reunião de 03/12/2026). O preço
  // proposto fica, pra servir de ponto de partida.
  const voltando =
    indiceEtapa(novaEtapa) >= 0 && indiceEtapa(novaEtapa) < indiceEtapa(op.etapa_atual);
  // A etapa nova diz com quem a operação fica (achado 21 de 23/12).
  const advogado = advogadoAtivo(op);
  const fica = comQuemFica(novaEtapa, {
    juridicoId: advogado,
    pedidoDoJuridico,
    analistaId:
      novaEtapa === 'analise_investimento' ? await quemDecideACompra(supabase, operacaoId) : null,
  });
  const update: Record<string, unknown> = {
    etapa_atual: novaEtapa,
    responsavel_atual_id: fica.responsavel,
  };
  if (voltando && (novaEtapa === 'precificacao' || novaEtapa === 'aceite')) {
    update.preco_aceito = null;
  }
  if (novaEtapa === 'due_diligence_juridica') update.juridico_id = advogado;

  // A etapa de onde sai vai no filtro: com duas pessoas na mesma tela, a segunda
  // não desfaz o que a primeira acabou de mudar.
  const { data: mudou, error: updateError } = await supabase
    .from('operacoes')
    .update(update)
    .eq('id', operacaoId)
    .eq('etapa_atual', op.etapa_atual)
    .select('id');

  if (updateError) return { ok: false, error: updateError.message };
  if (!mudou?.length) {
    return { ok: false, error: 'A operação mudou de etapa agora há pouco. Atualize a página.' };
  }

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

  // A etapa já mudou: daqui para baixo falha só vai para o log.
  const { data: tarefas } = await supabase
    .from('tarefas')
    .select('id, titulo, destinatario_id')
    .eq('operacao_id', operacaoId)
    .in('status', ['pendente', 'em_andamento'])
    .returns<{ id: string; titulo: string; destinatario_id: string | null }[]>();
  const abertas = tarefas ?? [];
  const fechar = idsAConcluir(abertas, tarefasQueFecham(op.etapa_atual, novaEtapa));
  if (fechar.length) {
    const { error } = await supabase
      .from('tarefas')
      .update({
        status: 'concluida',
        concluida_em: new Date().toISOString(),
        concluida_por_id: userId,
      })
      .in('id', fechar);
    if (error) console.error('[etapa] falha ao concluir tarefas:', error.message);
  }

  // Advogado e analista sabem pela tarefa (o banco avisa no sino).
  const jaTem = abertas.some(
    (t) => t.destinatario_id === fica.responsavel && t.titulo.startsWith(`${fica.tarefa}:`),
  );
  if (fica.tarefa && !jaTem) {
    const { error } = await supabase.from('tarefas').insert({
      operacao_id: operacaoId,
      titulo: `${fica.tarefa}: ${op.cedente_nome}`,
      descricao: obsTrim || `A operação foi movida para ${labelEtapa(novaEtapa)}.`,
      criado_por_id: userId,
      destinatario_id: fica.responsavel,
    });
    if (error) console.error('[etapa] falha ao criar a tarefa:', error.message);
  }

  revalidatePath(`/operacoes/${operacaoId}`);
  revalidatePath('/operacoes');
  revalidatePath('/tarefas');
  return { ok: true };
}

/** Quem recebeu a última análise desta operação; sem ele, o padrão da tela. */
async function quemDecideACompra(supabase: Supa, operacaoId: string): Promise<string | null> {
  const [{ data: ultima }, { data: admins }] = await Promise.all([
    supabase
      .from('tarefas')
      .select('destinatario_id')
      .eq('operacao_id', operacaoId)
      .like('titulo', `${TAREFA.analise}:%`)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ destinatario_id: string | null }>(),
    supabase
      .from('usuarios')
      .select('id, nome, perfil:perfis!inner(slug)')
      .eq('ativo', true)
      .eq('perfil.slug', 'admin')
      .order('nome')
      .returns<{ id: string; nome: string | null }[]>(),
  ]);
  const ativos = admins ?? [];
  return ativos.find((a) => a.id === ultima?.destinatario_id)?.id ?? analistaPadrao(ativos);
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
