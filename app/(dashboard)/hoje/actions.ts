'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { hojeEmSaoPaulo, proximoDiaUtil, somarDias } from '@/lib/datas';
import type { StatusLead } from '@/lib/leads';
import {
  desdeQuando,
  diaSP,
  ESTAVA_EM_PERDIDO,
  ESTAVA_SEM_OFICIO,
  planoDesfazer,
  TITULO_REGISTRO,
  type EtapaRegistrada,
  type TarefaRegistrada,
} from '@/lib/crm/registro-hoje';
import { mudarStatusLead } from '../crm/actions';
import { agendarRetornoLead, concluirRetorno } from '../crm/retorno-actions';

type Result<T = void> = { ok: true; data?: T } | { ok: false; error: string };

/**
 * As quatro respostas de um clique do "Hoje" (2. O que aconteceu?), e o
 * Desfazer do último clique.
 *
 * Encadeia o que o CRM já faz (mudarStatusLead e agendarRetornoLead), com as
 * mesmas checagens e a mesma RLS. Cada resposta deixa uma marca no banco, que
 * diz o que foi feito e permite desfazer: ver lib/crm/registro-hoje.ts. Os
 * resultados ficam como constantes no componente: arquivo 'use server' só pode
 * exportar função async.
 */
export type Resultado = 'mandei' | 'respondeu' | 'nao_atende' | 'nao_quer';

const EM_CONVERSA = ['em_contato', 'qualificado', 'proposta_enviada'];

export async function registrarResultado(
  leadId: string,
  resultado: Resultado,
  motivoPerda?: string,
): Promise<Result<{ conversaId: string | null }>> {
  if (!['mandei', 'respondeu', 'nao_atende', 'nao_quer'].includes(resultado)) {
    return { ok: false, error: 'Resposta inválida.' };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  // A RLS já limita: comercial só lê os credores da própria pasta.
  const { data: lead } = await supabase
    .from('leads')
    .select(
      'id, status, motivo_perda_codigo, retornos:tarefas(id, titulo, prazo, criado_por_id, status)',
    )
    .eq('id', leadId)
    .maybeSingle<{
      id: string;
      status: string;
      motivo_perda_codigo: string | null;
      retornos: {
        id: string;
        titulo: string;
        prazo: string | null;
        criado_por_id: string | null;
        status: string;
      }[];
    }>();
  if (!lead) return { ok: false, error: 'Credor não encontrado ou fora da sua pasta.' };
  // Sem isto, um clique numa tela antiga tirava do Ganho um credor com operação.
  if (lead.status === 'ganho') {
    return { ok: false, error: 'Este credor já virou operação. Continue por ela.' };
  }

  const hoje = hojeEmSaoPaulo();
  // Amanhã, pulando fim de semana: o estagiário não trabalha sábado.
  const amanhaUtil = proximoDiaUtil(somarDias(hoje, 1));

  // Em que etapa o credor fica com esta resposta. Mandei e Respondeu levam Novo
  // para Em contato; quem já está mais adiante (Qualificado, Proposta) não volta
  // de etapa por ter recebido outra mensagem. Não atende não muda a etapa.
  // Estava em Perdido: a resposta troca o "Não quer vender" de hoje, então ele
  // retoma da etapa em que estava antes da perda.
  let base = lead.status;
  if (lead.status === 'perdido' && resultado !== 'nao_quer') {
    const { data: perda } = await supabase
      .from('lead_atividades')
      .select('de, created_at')
      .eq('lead_id', leadId)
      .eq('tipo', 'etapa')
      .eq('para', 'perdido')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ de: string | null; created_at: string }>();
    const antes = perda && diaSP(perda.created_at) === hoje ? perda.de : null;
    base = antes === 'novo' || EM_CONVERSA.includes(antes ?? '') ? antes! : 'em_contato';
  }
  const etapa = resultado !== 'nao_atende' && base === 'novo' ? 'em_contato' : base;
  const acertarEtapa = async (): Promise<Result> =>
    etapa === lead.status ? { ok: true } : mudarStatusLead(leadId, etapa as StatusLead);
  // Sair de Perdido apaga o código do motivo; o registro guarda pro Desfazer.
  const descricao =
    lead.status !== 'perdido'
      ? null
      : lead.motivo_perda_codigo === 'sem_oficio'
        ? ESTAVA_SEM_OFICIO
        : ESTAVA_EM_PERDIDO;

  // O retorno combinado pra hoje (ou atrasado) é cumprido com este registro; o
  // automático de um dia adiante é trocado pelo desta resposta. Vem DEPOIS de
  // gravar a marca do clique: é pela ordem que o Desfazer sabe o que reabrir.
  const abertos = (lead.retornos ?? []).filter((t) => t.status === 'pendente' && t.criado_por_id);
  const vencidos = abertos.filter((t) => t.prazo && t.prazo <= hoje);
  const trocados = abertos.filter(
    (t) =>
      !vencidos.includes(t) &&
      (t.titulo === TITULO_REGISTRO.mandei || t.titulo === TITULO_REGISTRO.nao_atende),
  );

  let r: Result<unknown>;
  switch (resultado) {
    case 'mandei':
    case 'nao_atende':
      // Não existe regra de "2ª vez volta pra gestão" no sistema (lib/regras
      // só tem follow-up, parado e processo andou): por ora só o retorno.
      r = await acertarEtapa();
      if (r.ok)
        r = await agendarRetornoLead(
          leadId,
          TITULO_REGISTRO[resultado],
          'amanha',
          amanhaUtil,
          descricao,
        );
      break;
    case 'respondeu':
      r = await acertarEtapa();
      if (r.ok) {
        // Tarefa que já nasce concluída: é o registro do contato. Sem ela, o
        // "Respondeu" de quem já estava em conversa não deixava marca nenhuma
        // e o credor continuava na lista de "Retomar conversa".
        const { error } = await supabase.from('tarefas').insert({
          lead_id: leadId,
          operacao_id: null,
          titulo: TITULO_REGISTRO.respondeu,
          descricao,
          criado_por_id: user.id,
          destinatario_id: user.id,
          status: 'concluida',
          concluida_em: new Date().toISOString(),
          concluida_por_id: user.id,
        });
        if (error) {
          console.error('[hoje] falha ao registrar resposta', error);
          r = { ok: false, error: 'Não consegui registrar a resposta. Tente de novo.' };
        }
      }
      break;
    case 'nao_quer':
      r = await mudarStatusLead(leadId, 'perdido', motivoPerda?.trim() || 'Não quer vender');
      break;
  }
  if (!r.ok) return r;

  // Falha aqui não desfaz o resto: no pior caso eles continuam em Tarefas.
  if (trocados.length) {
    const { error } = await supabase
      .from('tarefas')
      .update({ status: 'cancelada', concluida_em: null, concluida_por_id: null })
      .in(
        'id',
        trocados.map((t) => t.id),
      )
      .eq('status', 'pendente');
    if (error) console.error('[hoje] falha ao trocar o retorno anterior', error.message);
  }
  for (const t of vencidos) {
    const fechou = await concluirRetorno(t.id);
    if (!fechou.ok) console.error(`[hoje] retorno ${t.id} continua aberto:`, fechou.error);
  }

  let conversaId: string | null = null;
  if (resultado === 'respondeu') {
    const { data: conv } = await supabase
      .from('whatsapp_conversas')
      .select('id')
      .eq('lead_id', leadId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ id: string }>();
    conversaId = conv?.id ?? null;
  }

  revalidatePath('/hoje');
  revalidatePath('/', 'layout');
  return { ok: true, data: { conversaId } };
}

/**
 * Desfaz o último clique de hoje desta pessoa no credor: volta a etapa (com a
 * data em que ela começou), cancela o retorno que o clique criou e reabre os
 * que ele tinha encerrado. Decide tudo pelo banco, não pelo que a tela manda:
 * o botão do aviso e o do credor fazem exatamente a mesma coisa.
 */
export async function desfazerRegistro(leadId: string): Promise<Result> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  const [{ data: lead }, { data: etapas }, { data: tarefas }] = await Promise.all([
    supabase
      .from('leads')
      .select('status, status_desde, created_at')
      .eq('id', leadId)
      .maybeSingle<{ status: string; status_desde: string; created_at: string }>(),
    supabase
      .from('lead_atividades')
      .select('de, para, detalhe, autor_id, created_at')
      .eq('lead_id', leadId)
      .eq('tipo', 'etapa')
      .order('id')
      .returns<EtapaRegistrada[]>(),
    supabase
      .from('tarefas')
      .select(
        `id, titulo, descricao, prazo, status, criado_por_id, created_at, updated_at, concluida_em,
         concluida_por_id`,
      )
      .eq('lead_id', leadId)
      .returns<TarefaRegistrada[]>(),
  ]);
  if (!lead || !etapas || !tarefas) {
    return { ok: false, error: 'Credor não encontrado ou fora da sua pasta.' };
  }

  const plano = planoDesfazer({ ...lead, etapas, tarefas }, user.id, hojeEmSaoPaulo());
  if (!plano) return { ok: false, error: 'Não há registro seu de hoje para desfazer.' };

  if (plano.voltarPara && plano.evento) {
    const r = await mudarStatusLead(
      leadId,
      plano.voltarPara as StatusLead,
      plano.motivo ?? undefined,
      plano.semOficio ? 'sem_oficio' : null,
    );
    if (!r.ok) return r;
    // Voltar não recomeça a contagem de dias parado.
    const quandoMudou = Date.parse(plano.evento.created_at);
    const antes = etapas.filter((e) => Date.parse(e.created_at) < quandoMudou);
    const { error } = await supabase
      .from('leads')
      .update({ status_desde: desdeQuando(plano.voltarPara, antes, tarefas, lead.created_at) })
      .eq('id', leadId);
    if (error) console.error('[hoje] falha ao devolver a data da etapa', error.message);
  }

  if (plano.cancelar.length) {
    const { error } = await supabase
      .from('tarefas')
      .update({ status: 'cancelada', concluida_em: null, concluida_por_id: null })
      .in('id', plano.cancelar);
    if (error) return { ok: false, error: 'Não consegui cancelar o retorno. Tente de novo.' };
  }
  if (plano.reabrir.length) {
    const { error } = await supabase
      .from('tarefas')
      .update({ status: 'pendente', concluida_em: null, concluida_por_id: null })
      .in('id', plano.reabrir);
    if (error) console.error('[hoje] falha ao reabrir retornos', error.message);
  }

  revalidatePath('/hoje');
  revalidatePath('/crm');
  revalidatePath('/tarefas');
  revalidatePath('/', 'layout');
  return { ok: true };
}
