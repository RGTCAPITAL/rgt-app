'use server';

import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';
import {
  idsCitados,
  montarHistorico,
  type AtividadeBruta,
  type ItemHistorico,
  type MensagemBruta,
  type TarefaBruta,
} from '@/lib/crm/historico';

/**
 * Chamado quando alguém abre o credor no CRM: registra o "abriu" (uma vez por
 * pessoa por dia, regra no banco: registrar_abertura_lead, migration 061) e
 * devolve a linha do tempo já em frases.
 *
 * Lê com a permissão de quem abriu: broker só chega aqui com credor da pasta
 * dele. Só os NOMES dos colegas vêm pelo service role, porque a RLS de
 * usuarios não deixa o broker ler o nome de quem distribuiu pra ele.
 */
export async function abrirCredor(
  leadId: string,
  /** false = só ler o histórico, sem gravar o "abriu" (gestão olhando a
   *  pasta de outra pessoa na tela Hoje não conta como trabalho dela). */
  registrar = true,
): Promise<{ ok: true; itens: ItemHistorico[] } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  const { data: lead } = await supabase.from('leads').select('id').eq('id', leadId).maybeSingle();
  if (!lead) return { ok: false, error: 'Credor não encontrado.' };

  // Registrar não pode impedir de ver: se falhar, segue mostrando o histórico.
  if (registrar) await supabase.rpc('registrar_abertura_lead', { p_lead: leadId });

  const [atv, msg, tar] = await Promise.all([
    supabase
      .from('lead_atividades')
      .select('tipo, autor_id, de, para, detalhe, created_at')
      .eq('lead_id', leadId)
      .order('created_at', { ascending: false })
      // Mesmo instante (ex.: Distribuir grava tudo de uma vez): a ordem de
      // gravação desempata, e a ordenação da tela mantém essa ordem.
      .order('id', { ascending: false })
      .limit(300)
      .returns<AtividadeBruta[]>(),
    supabase
      .from('whatsapp_mensagens')
      .select('direcao, autor, autor_id, template_nome, created_at')
      .eq('lead_id', leadId)
      .order('created_at', { ascending: false })
      .limit(300)
      .returns<MensagemBruta[]>(),
    supabase
      .from('tarefas')
      .select('titulo, prazo, criado_por_id, created_at, concluida_em, concluida_por_id, status')
      .eq('lead_id', leadId)
      .returns<TarefaBruta[]>(),
  ]);
  if (atv.error) return { ok: false, error: atv.error.message };

  const fontes = { atividades: atv.data ?? [], mensagens: msg.data ?? [], tarefas: tar.data ?? [] };
  const ids = idsCitados(fontes);
  const { data: pessoas } = ids.length
    ? await createServiceClient().from('usuarios').select('id, nome').in('id', ids)
    : { data: [] as { id: string; nome: string | null }[] };
  const nomes = Object.fromEntries((pessoas ?? []).map((p) => [p.id, p.nome]));

  return { ok: true, itens: montarHistorico({ ...fontes, nomes }) };
}
