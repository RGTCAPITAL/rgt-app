import type { SupabaseClient } from '@supabase/supabase-js';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { createServiceClient } from '@/lib/supabase/service';
import {
  avisoCertidoes,
  avisoConferencia,
  avisoOperacaoNova,
  avisoPastaNova,
  contarPorDono,
  type ContagemConferencia,
  type TextoAviso,
} from './textos';

/**
 * Grava no sino os avisos que nascem no app (achado 7 do teste de 22/12/2026).
 * Só para o servidor (server actions). Sem 'use server' de propósito: estas
 * funções não podem virar endpoint que o navegador chama.
 *
 * Nunca lança erro. O aviso é registro: quando ele é gravado, a distribuição
 * ou a operação já aconteceu, e falha aqui só vai para o log (console.warn).
 *
 * Pelo service role porque `notificacoes` não tem política de INSERT para o
 * login da pessoa: quem cria aviso é sempre o sistema. O Realtime entrega
 * igual (avisos-ao-vivo.tsx), como já acontece com os avisos do WhatsApp.
 *
 * Antes da migration 071 o banco recusa os tipos "pasta_nova" e
 * "operacao_nova" (CHECK, código 23514): cai no log e a ação segue normal.
 */

function avisarFalha(tipo: string, erro: unknown) {
  const e = erro as { message?: string; code?: string } | null;
  const falta071 =
    e?.code === '23514' ? ' (o banco ainda não aceita este tipo: falta a migration 071)' : '';
  console.warn(`[avisos] ${tipo} não gravado:`, (e?.message ?? String(erro)) + falta071);
}

/**
 * Depois de distribuir: cada pessoa que recebeu credor ganha um aviso só,
 * que abre a tela Hoje. `donos[i]` é o dono do processo i, como na action.
 */
export async function avisarPastaNova(
  p: { donos: readonly string[]; dia: string; autorId: string },
  sbTeste?: SupabaseClient,
): Promise<void> {
  try {
    const porDono = contarPorDono(p.donos, p.autorId);
    if (porDono.size === 0) return;

    const sb = sbTeste ?? createServiceClient();
    const { data: autor } = await sb
      .from('usuarios')
      .select('nome')
      .eq('id', p.autorId)
      .maybeSingle<{ nome: string | null }>();

    const hoje = hojeEmSaoPaulo();
    const linhas = [...porDono].map(([destinatario, qtd]) => ({
      destinatario,
      tipo: 'pasta_nova',
      ...avisoPastaNova(qtd, p.dia, hoje, autor?.nome),
      link: '/hoje',
    }));

    const { error } = await sb.from('notificacoes').insert(linhas);
    if (error) avisarFalha('pasta_nova', error);
  } catch (e) {
    avisarFalha('pasta_nova', e);
  }
}

/** Operação criada: avisa admin e gestão ativos, menos quem criou. */
export async function avisarOperacaoNova(
  p: {
    operacaoId: string;
    credor: string;
    valor: number;
    criadorId: string;
    criadorNome: string | null;
  },
  sbTeste?: SupabaseClient,
): Promise<void> {
  try {
    const sb = sbTeste ?? createServiceClient();

    const { data: perfis, error: errPerfis } = await sb
      .from('perfis')
      .select('id')
      .in('slug', ['admin', 'gestao']);
    if (errPerfis) return avisarFalha('operacao_nova', errPerfis);

    const idsPerfis = (perfis ?? []).map((x: { id: string }) => x.id);
    if (idsPerfis.length === 0) return;

    const { data: equipe, error: errEquipe } = await sb
      .from('usuarios')
      .select('id')
      .eq('ativo', true)
      .in('perfil_id', idsPerfis);
    if (errEquipe) return avisarFalha('operacao_nova', errEquipe);

    const para = (equipe ?? []).map((u: { id: string }) => u.id).filter((id) => id !== p.criadorId);
    if (para.length === 0) return;

    const texto = avisoOperacaoNova(p.credor, p.valor, p.criadorNome);
    const { error } = await sb.from('notificacoes').insert(
      para.map((destinatario) => ({
        destinatario,
        tipo: 'operacao_nova',
        ...texto,
        link: `/operacoes/${p.operacaoId}`,
      })),
    );
    if (error) avisarFalha('operacao_nova', error);
  } catch (e) {
    avisarFalha('operacao_nova', e);
  }
}

/** As certidões do clique terminaram: avisa com link para Documentos. false = não gravou. */
export async function avisarCertidoesProntas(
  p: {
    operacaoId: string;
    /** O clique: deixa o endereço diferente a cada aviso, para o "Abrir" sempre abrir. */
    lote: string;
    credor: string;
    destinatarios: string[];
    limpas: number;
    pendencias: number;
    conferir: number;
    falhas: number;
  },
  sb: SupabaseClient,
): Promise<boolean> {
  try {
    if (p.destinatarios.length === 0) return true;
    const { error } = await sb.from('notificacoes').insert(
      p.destinatarios.map((destinatario) => ({
        destinatario,
        tipo: 'certidoes_prontas',
        ...avisoCertidoes(p.credor, p),
        link: `/operacoes/${p.operacaoId}/documentos?bloco=certidoes&aviso=${p.lote.slice(0, 8)}`,
      })),
    );
    if (error) avisarFalha('certidoes_prontas', error);
    return !error;
  } catch (e) {
    avisarFalha('certidoes_prontas', e);
    return false;
  }
}

/** A planilha terminou de ser conferida: avisa quem subiu, com link para o resultado. */
export async function avisarConferenciaPronta(
  p: { id: string; nome: string; destinatario: string; contagem: ContagemConferencia },
  sb: SupabaseClient,
): Promise<void> {
  try {
    const { error } = await sb.from('notificacoes').insert([
      {
        destinatario: p.destinatario,
        tipo: 'conferencia_pronta',
        ...avisoConferencia(p.nome, p.contagem),
        link: `/admin/prospeccao/conferir/${p.id}`,
      },
    ]);
    if (error) avisarFalha('conferencia_pronta', error);
  } catch (e) {
    avisarFalha('conferencia_pronta', e);
  }
}

/** Alguém corrigiu os dados da operação: avisa quem tem algo a refazer. */
export async function avisarCorrecao(
  p: { operacaoId: string; destinatario: string; texto: TextoAviso },
  sbTeste?: SupabaseClient,
): Promise<void> {
  try {
    const sb = sbTeste ?? createServiceClient();
    // Tipo que o banco já aceita: a lista de tipos fica numa trava de lá.
    const { error } = await sb.from('notificacoes').insert([
      {
        destinatario: p.destinatario,
        tipo: 'etapa_mudou',
        ...p.texto,
        link: `/operacoes/${p.operacaoId}`,
      },
    ]);
    if (error) avisarFalha('etapa_mudou', error);
  } catch (e) {
    avisarFalha('etapa_mudou', e);
  }
}
