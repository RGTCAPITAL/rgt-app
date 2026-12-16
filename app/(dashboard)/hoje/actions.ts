'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { hojeEmSaoPaulo, proximoDiaUtil, somarDias } from '@/lib/datas';
import { mudarStatusLead } from '../crm/actions';
import { agendarRetornoLead, concluirRetorno } from '../crm/retorno-actions';

type Result<T = void> = { ok: true; data?: T } | { ok: false; error: string };

/**
 * As quatro respostas de um clique do "Hoje" (2. O que aconteceu?).
 *
 * Não grava nada por conta própria: só encadeia o que o CRM já faz
 * (mudarStatusLead e agendarRetornoLead), com as mesmas checagens e a mesma
 * RLS. Os resultados ficam como constantes no componente: arquivo
 * 'use server' só pode exportar função async.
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
    .select('id, status, telefone, retornos:tarefas(id, prazo, criado_por_id, status)')
    .eq('id', leadId)
    .maybeSingle<{
      id: string;
      status: string;
      telefone: string | null;
      retornos: {
        id: string;
        prazo: string | null;
        criado_por_id: string | null;
        status: string;
      }[];
    }>();
  if (!lead) return { ok: false, error: 'Credor não encontrado ou fora da sua pasta.' };

  const hoje = hojeEmSaoPaulo();
  // Amanhã, pulando fim de semana: o estagiário não trabalha sábado.
  const amanhaUtil = proximoDiaUtil(somarDias(hoje, 1));

  // Novo vira Em contato; quem já está mais adiante (Qualificado, Proposta)
  // não volta de etapa por ter recebido outra mensagem.
  async function emContato(): Promise<Result> {
    if (lead!.status === 'novo') return mudarStatusLead(leadId, 'em_contato');
    if (EM_CONVERSA.includes(lead!.status)) return { ok: true };
    return mudarStatusLead(leadId, 'em_contato');
  }

  let r: Result<unknown>;
  switch (resultado) {
    case 'mandei':
      r = await emContato();
      if (r.ok)
        r = await agendarRetornoLead(
          leadId,
          'Cobrar resposta da mensagem (14h)',
          'amanha',
          amanhaUtil,
        );
      break;
    case 'respondeu':
      r = await emContato();
      break;
    case 'nao_atende':
      // Não existe regra de "2ª vez volta pra gestão" no sistema (lib/regras
      // só tem follow-up, parado e processo andou): por ora só o retorno.
      r = await agendarRetornoLead(
        leadId,
        'Tentar de novo: não atendeu (14h)',
        'amanha',
        amanhaUtil,
      );
      break;
    case 'nao_quer':
      r = await mudarStatusLead(leadId, 'perdido', motivoPerda?.trim() || 'Não quer vender');
      break;
  }
  if (!r.ok) return r;

  // O retorno combinado pra hoje (ou atrasado) foi cumprido com este registro.
  // Falha aqui não desfaz o resto: no pior caso ele continua em Tarefas.
  const vencidos = (lead.retornos ?? []).filter(
    (t) => t.status === 'pendente' && t.criado_por_id && t.prazo && t.prazo <= hoje,
  );
  for (const t of vencidos) await concluirRetorno(t.id);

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
