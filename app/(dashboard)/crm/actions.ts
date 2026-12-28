'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { STATUS_LEAD, type StatusLead } from '@/lib/leads';
import { leadFormSchema, valorParaNumero } from './lead-schemas';
import { titleCase } from '@/lib/formatters';
import { repassarTarefasDeRegra } from '@/lib/tarefas/repassar';
import { veSoOSeu } from '@/lib/auth/perfis';
import { cancelarRetornosAutomaticos } from '@/lib/crm/retornos-automaticos';

type Result<T = void> = { ok: true; data?: T } | { ok: false; error: string };

const STATUS_VALIDOS = STATUS_LEAD.map((s) => s.value) as readonly StatusLead[];

/**
 * Campos do precatório, já no tipo que a coluna espera.
 *
 * Os três são opcionais e `null` é o estado legítimo de "ainda não sei" —
 * é o que faz a mensagem de primeiro contato cair num modelo mais simples
 * em vez de citar um valor que ninguém conferiu.
 */
function dadosPrecatorio(d: {
  ente_devedor?: string;
  numero_processo?: string;
  valor_processo?: string;
}) {
  return {
    ente_devedor: d.ente_devedor?.trim() || null,
    numero_processo: d.numero_processo?.trim() || null,
    valor_processo: d.valor_processo ? valorParaNumero(d.valor_processo) : null,
  };
}

export async function criarLead(payload: Record<string, unknown>): Promise<Result<{ id: string }>> {
  const parsed = leadFormSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  // Broker e Comercial só criam pra si mesmos: força dono_id = self
  const { data: usuario } = await supabase
    .from('usuarios')
    .select('perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ perfil: { slug: string } | null }>();
  const soOSeu = veSoOSeu(usuario?.perfil?.slug);

  const insert = {
    nome: titleCase(parsed.data.nome),
    telefone: parsed.data.telefone || null,
    email: parsed.data.email || null,
    cpf_cnpj: parsed.data.cpf_cnpj || null,
    origem: parsed.data.origem,
    notas: parsed.data.notas || null,
    dono_id: soOSeu ? user.id : parsed.data.dono_id || null,
    status: 'novo' as const,
    ...dadosPrecatorio(parsed.data),
  };

  const { data, error } = await supabase.from('leads').insert(insert).select('id').single();
  if (error) return { ok: false, error: error.message };

  revalidatePath('/crm');
  return { ok: true, data: { id: data.id } };
}

export async function atualizarLead(
  leadId: string,
  payload: Record<string, unknown>,
): Promise<Result> {
  const parsed = leadFormSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  const update = {
    nome: titleCase(parsed.data.nome),
    telefone: parsed.data.telefone || null,
    email: parsed.data.email || null,
    cpf_cnpj: parsed.data.cpf_cnpj || null,
    origem: parsed.data.origem,
    notas: parsed.data.notas || null,
    ...dadosPrecatorio(parsed.data),
  };
  const novoDono = parsed.data.dono_id || null;

  // O formulário manda o dono sempre, mudado ou não. Só a troca de verdade vai
  // pro banco, e por trocar_dono_lead (migration 061): só admin e gestão
  // trocam, tirar de quem já era dono exige motivo, e a troca entra no
  // histórico do credor. Comparar também evita repassar tarefa de regra num
  // credor que só teve a nota editada.
  const { data: antes } = await supabase
    .from('leads')
    .select('dono_id')
    .eq('id', leadId)
    .maybeSingle<{ dono_id: string | null }>();
  if (!antes) return { ok: false, error: 'Credor não encontrado ou sem permissão.' };
  const trocouDono = antes.dono_id !== novoDono;

  // Dono primeiro: se faltar o motivo, nada do resto é salvo pela metade.
  if (trocouDono) {
    const { error } = await supabase.rpc('trocar_dono_lead', {
      p_lead: leadId,
      p_dono: novoDono,
      p_motivo: parsed.data.motivo_dono || null,
    });
    if (error) return { ok: false, error: error.message };
  }

  const { data, error } = await supabase
    .from('leads')
    .update(update)
    .eq('id', leadId)
    .select('id')
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'Credor não encontrado ou sem permissão.' };

  // Quem troca dono é admin ou gestão, que podem mudar qualquer tarefa: o
  // mesmo cliente basta.
  if (trocouDono) {
    await repassarTarefasDeRegra(supabase, leadId, novoDono);
    revalidatePath('/tarefas');
  }

  revalidatePath('/crm');
  return { ok: true };
}

/**
 * Motivos de perda que o sistema entende (migration 048). O texto do motivo
 * continua livre; o código é o que uma regra consegue ler sem adivinhar.
 * `sem_oficio`: a regra "processo andou" continua olhando o Diário e cria
 * tarefa de reavaliar quando o ofício sair.
 */
const CODIGOS_PERDA = ['sem_oficio'] as const;
export type CodigoPerda = (typeof CODIGOS_PERDA)[number];

export async function mudarStatusLead(
  leadId: string,
  novoStatus: StatusLead,
  motivoPerda?: string,
  motivoCodigo?: CodigoPerda | null,
): Promise<Result> {
  if (!STATUS_VALIDOS.includes(novoStatus)) {
    return { ok: false, error: 'Status inválido.' };
  }
  // Vem do navegador: só passa o que o CHECK da 048 aceita.
  if (motivoCodigo != null && !CODIGOS_PERDA.includes(motivoCodigo)) {
    return { ok: false, error: 'Motivo de perda inválido.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  // Se está indo pra 'ganho', bloqueia — ganho só via "Virar operação" (RGT-63)
  if (novoStatus === 'ganho') {
    return {
      ok: false,
      error: 'Pra marcar como "Ganho", use o botão "Virar operação" no card.',
    };
  }

  // Se está indo pra 'perdido', exige motivo (constraint do banco também exige)
  if (novoStatus === 'perdido' && !motivoPerda?.trim()) {
    return { ok: false, error: 'Informe o motivo da perda.' };
  }

  const update: Record<string, unknown> = { status: novoStatus };
  if (novoStatus === 'perdido') {
    update.motivo_perda = motivoPerda!.trim();
    // Só manda a coluna quando há código. Lead que chega em Perdido vindo de
    // outra etapa já está com ela vazia (a trigger da 048 limpa ao sair de
    // Perdido), e assim o kanban não depende da coluna pra mover card.
    if (motivoCodigo) update.motivo_perda_codigo = motivoCodigo;
  }
  if (novoStatus !== 'perdido') update.motivo_perda = null; // limpa se saiu de perdido

  const { data: updated, error } = await supabase
    .from('leads')
    .update(update)
    .eq('id', leadId)
    // Uma tela antiga aberta tirava do Ganho um credor que já tem operação.
    .neq('status', 'ganho')
    .select('id')
    .maybeSingle();

  if (error) return { ok: false, error: error.message };
  if (!updated) {
    const { data: atual } = await supabase
      .from('leads')
      .select('status')
      .eq('id', leadId)
      .maybeSingle<{ status: string }>();
    return {
      ok: false,
      error:
        atual?.status === 'ganho'
          ? 'Este credor já virou operação. Continue por ela.'
          : 'Credor não encontrado ou sem permissão.',
    };
  }

  // De volta em Novo ou em Perdido, "cobrar resposta amanhã" perde o sentido.
  // Vale igual pelo CRM (arrastar) e pelo Hoje (achado 5 do teste de 22/12).
  if (novoStatus === 'novo' || novoStatus === 'perdido') {
    await cancelarRetornosAutomaticos(supabase, leadId);
    revalidatePath('/tarefas');
  }

  revalidatePath('/crm');
  revalidatePath('/hoje');
  return { ok: true };
}
