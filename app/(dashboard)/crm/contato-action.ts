'use server';

import { exigirPerfil } from '@/lib/auth/roles';
import { buscarContato, type ResultadoBusca } from '@/lib/contato/buscar';
import { createServiceClient } from '@/lib/supabase/service';

/**
 * Botão "Buscar contato" do cartão do credor: chama a Credilink (paga por
 * consulta), por isso só gestão e admin, conferido ANTES de gastar.
 * O CPF vem do cadastro, do texto do Diário desse processo ou da consulta do
 * tribunal já paga; sem nenhum, busca pelo nome e avisa que é "a confirmar".
 */
export async function buscarContatoDoCredor(leadId: string): Promise<ResultadoBusca> {
  const perfil = await exigirPerfil(['admin', 'gestao']);
  if (!perfil.ok) return { ok: false, erro: perfil.error };

  const sb = createServiceClient();
  const { data: lead, error } = await sb
    .from('leads')
    .select('id, nome, cpf_cnpj, numero_processo')
    .eq('id', leadId)
    .single<{
      id: string;
      nome: string;
      cpf_cnpj: string | null;
      numero_processo: string | null;
    }>();
  if (error || !lead) return { ok: false, erro: 'Credor não encontrado.' };

  const numero = lead.numero_processo?.replace(/\D/g, '') || null;
  let textoDiario: string | null = null;
  let prospeccaoId: string | null = null;
  if (numero) {
    const { data: pubs } = await sb
      .from('djen_publicacoes')
      .select('texto')
      .eq('numero_processo', numero)
      .limit(20);
    textoDiario =
      (pubs ?? []).map((p: { texto: string | null }) => p.texto ?? '').join('\n') || null;
    const { data: proc } = await sb
      .from('prospeccao_precatorios')
      .select('id')
      .eq('numero_processo', numero)
      .maybeSingle<{ id: string }>();
    prospeccaoId = proc?.id ?? null;
  }

  return buscarContato(sb, {
    leadId: lead.id,
    prospeccaoId,
    nome: lead.nome,
    numeroProcesso: numero,
    cpf: lead.cpf_cnpj,
    textoDiario,
    criadoPor: perfil.userId,
  });
}
