import type { SupabaseClient } from '@supabase/supabase-js';
import { lerTudo } from '@/lib/regras/executar';
import { meiaNoiteSP } from '@/lib/painel/painel-dono';
import { montarFila, type CredorHoje, type FilaHoje, type RetornoHoje } from './fila-hoje';

/**
 * Lê do banco a pasta de uma pessoa e monta a fila do "Hoje". Usado pela tela
 * /hoje e pelo contador do menu, pra os dois dizerem o mesmo número.
 */

/** O que a tela mostra de cada credor, além do que a fila precisa pra ordenar. */
export type CredorLido = Omit<
  CredorHoje,
  'retornos' | 'etapaHojeEm' | 'valor_processo' | 'valor_proposta_indicativa'
> & {
  valor_processo: number | string | null;
  valor_proposta_indicativa: number | string | null;
  email: string | null;
  cpf_cnpj: string | null;
  origem: string;
  notas: string | null;
  operacao_id: string | null;
  motivo_perda: string | null;
  ente_devedor: string | null;
  numero_processo: string | null;
  fonte_referencia: string | null;
  consentimento_em: string | null;
  dono_id: string | null;
  distribuido_em: string | null;
  distribuido_por: string | null;
  created_at: string;
  retornos: (RetornoHoje & { status: string })[];
};

export type CredorCompleto = CredorHoje &
  Omit<CredorLido, 'retornos' | 'valor_processo' | 'valor_proposta_indicativa'>;

const CAMPOS = `id, nome, status, status_desde, telefone, valor_processo, valor_proposta_indicativa,
  distribuido_para, distribuido_em, distribuido_por, email, cpf_cnpj, origem, notas, operacao_id,
  motivo_perda, ente_devedor, numero_processo, fonte_referencia, consentimento_em, dono_id, created_at,
  retornos:tarefas(id, titulo, prazo, criado_por_id, created_at, status)`;

const num = (v: number | string | null) => (v === null || v === '' ? null : Number(v));

export async function carregarHoje(
  supabase: SupabaseClient,
  pessoaId: string,
  hoje: string,
): Promise<{ fila: FilaHoje; credores: Map<string, CredorCompleto> }> {
  const inicioHoje = meiaNoiteSP(hoje);

  const [leads, etapas] = await Promise.all([
    lerTudo<CredorLido>('hoje (credores)', (de, ate) =>
      supabase
        .from('leads')
        .select(CAMPOS)
        .eq('dono_id', pessoaId)
        // Só os retornos em aberto; o filtro é na relação, o credor sem
        // retorno continua vindo (com a lista vazia).
        .eq('retornos.status', 'pendente')
        // Ganho/Perdido só interessam se viraram hoje (vão pra "Feitos").
        .or(`status.not.in.(ganho,perdido),status_desde.gte.${inicioHoje}`)
        .order('id')
        .range(de, ate),
    ),
    // Mudanças de etapa feitas por uma pessoa hoje (o robô não conta).
    lerTudo<{ lead_id: string; created_at: string }>('hoje (etapas)', (de, ate) =>
      supabase
        .from('lead_atividades')
        .select('lead_id, created_at, lead:leads!inner(dono_id)')
        .eq('lead.dono_id', pessoaId)
        .eq('tipo', 'etapa')
        .not('autor_id', 'is', null)
        .gte('created_at', inicioHoje)
        .order('id')
        .range(de, ate),
    ),
  ]);

  const ultimaEtapa = new Map<string, string>();
  for (const e of etapas) {
    const atual = ultimaEtapa.get(e.lead_id);
    if (!atual || e.created_at > atual) ultimaEtapa.set(e.lead_id, e.created_at);
  }

  const credores = new Map<string, CredorCompleto>();
  for (const l of leads) {
    credores.set(l.id, {
      ...l,
      valor_processo: num(l.valor_processo),
      valor_proposta_indicativa: num(l.valor_proposta_indicativa),
      retornos: (l.retornos ?? []).filter((r) => r.status === 'pendente'),
      etapaHojeEm: ultimaEtapa.get(l.id) ?? null,
    });
  }

  return { fila: montarFila([...credores.values()], hoje), credores };
}
