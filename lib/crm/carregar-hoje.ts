import type { SupabaseClient } from '@supabase/supabase-js';
import { lerTudo } from '@/lib/regras/executar';
import { meiaNoiteSP } from '@/lib/painel/painel-dono';
import { somarDias } from '@/lib/datas';
import {
  DIAS_DE_REGISTRO,
  montarFila,
  type CredorHoje,
  type FilaHoje,
  type RetornoHoje,
} from './fila-hoje';
import { esperaDaOperacao, type OperacaoLida } from './operacao-hoje';
import type { EtapaRegistrada, TarefaRegistrada } from './registro-hoje';

/**
 * Lê do banco a pasta de uma pessoa e monta a fila do "Hoje". Usado pela tela
 * /hoje e pelo contador do menu, pra os dois dizerem o mesmo número.
 */

/** O que a tela mostra de cada credor, além do que a fila precisa pra ordenar. */
export type CredorLido = Omit<
  CredorHoje,
  | 'retornos'
  | 'etapasHoje'
  | 'tarefas'
  | 'operacao'
  | 'valor_processo'
  | 'valor_proposta_indicativa'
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
  operacao: OperacaoLida | null;
};

export type CredorCompleto = CredorHoje &
  Omit<CredorLido, 'retornos' | 'operacao' | 'valor_processo' | 'valor_proposta_indicativa'>;

const CAMPOS = `id, nome, status, status_desde, telefone, valor_processo, valor_proposta_indicativa,
  distribuido_para, distribuido_em, distribuido_por, email, cpf_cnpj, origem, notas, operacao_id,
  motivo_perda, ente_devedor, numero_processo, fonte_referencia, consentimento_em, dono_id, created_at,
  retornos:tarefas(id, titulo, prazo, criado_por_id, created_at, status)`;

const OPERACAO = `(id, etapa_atual, preco_aceito, dono_id, juridico_id, responsavel_atual_id,
  cartorio_em, tarefas(titulo, descricao, status, created_at))`;

/**
 * Etapas em que a bola pode estar com quem trouxe o credor. Cancelada entra por
 * causa da compra reprovada, que deixa "Avisar o credor" com ele.
 */
const ETAPAS_DO_DONO = [
  'precificacao',
  'aceite',
  'due_diligence_juridica',
  'due_diligence_fiscal',
  'cartorio',
  'cancelada',
];

function porCredor<T extends { lead_id: string }>(linhas: readonly T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const l of linhas) m.set(l.lead_id, [...(m.get(l.lead_id) ?? []), l]);
  return m;
}

const num = (v: number | string | null) => (v === null || v === '' ? null : Number(v));

export async function carregarHoje(
  supabase: SupabaseClient,
  pessoaId: string,
  hoje: string,
): Promise<{ fila: FilaHoje; credores: Map<string, CredorCompleto> }> {
  const inicioHoje = meiaNoiteSP(hoje);

  const [leads, comOperacao, etapas, tarefas] = await Promise.all([
    lerTudo<CredorLido>('hoje (credores)', (de, ate) =>
      supabase
        .from('leads')
        .select(`${CAMPOS}, operacao:operacoes${OPERACAO}`)
        .eq('dono_id', pessoaId)
        // Só os retornos em aberto; o filtro é na relação, o credor sem
        // retorno continua vindo (com a lista vazia).
        .eq('retornos.status', 'pendente')
        // Ganho/Perdido só interessam se viraram hoje (vão pra "Feitos").
        .or(`status.not.in.(ganho,perdido),status_desde.gte.${inicioHoje}`)
        .order('id')
        .range(de, ate),
    ),
    // Quem já virou operação e a operação ainda anda, de qualquer dia: entra na
    // tela se estiver esperando a pessoa.
    lerTudo<CredorLido>('hoje (operações)', (de, ate) =>
      supabase
        .from('leads')
        .select(`${CAMPOS}, operacao:operacoes!inner${OPERACAO}`)
        .eq('dono_id', pessoaId)
        .eq('status', 'ganho')
        .eq('retornos.status', 'pendente')
        .in('operacao.etapa_atual', ETAPAS_DO_DONO)
        .order('id')
        .range(de, ate),
    ),
    // Mudanças de etapa feitas por uma pessoa hoje (o robô não conta).
    lerTudo<EtapaRegistrada & { lead_id: string }>('hoje (etapas)', (de, ate) =>
      supabase
        .from('lead_atividades')
        .select('lead_id, de, para, detalhe, autor_id, created_at, lead:leads!inner(dono_id)')
        .eq('lead.dono_id', pessoaId)
        .eq('tipo', 'etapa')
        .not('autor_id', 'is', null)
        .gte('created_at', inicioHoje)
        .order('id')
        .range(de, ate),
    ),
    // Tarefas recentes dos credores, em qualquer situação: dizem o que foi feito
    // hoje, deixam desfazer e contam desde quando a conversa está parada. Criar
    // também atualiza o updated_at.
    lerTudo<TarefaRegistrada & { lead_id: string }>('hoje (tarefas)', (de, ate) =>
      supabase
        .from('tarefas')
        .select(
          `lead_id, id, titulo, prazo, status, criado_por_id, created_at, updated_at, concluida_em,
           concluida_por_id, lead:leads!inner(dono_id)`,
        )
        .eq('lead.dono_id', pessoaId)
        .gte('updated_at', meiaNoiteSP(somarDias(hoje, -DIAS_DE_REGISTRO)))
        .order('id')
        .range(de, ate),
    ),
  ]);

  const etapasDe = porCredor(etapas);
  const tarefasDe = porCredor(tarefas);

  const credores = new Map<string, CredorCompleto>();
  for (const l of [...leads, ...comOperacao]) {
    credores.set(l.id, {
      ...l,
      valor_processo: num(l.valor_processo),
      valor_proposta_indicativa: num(l.valor_proposta_indicativa),
      retornos: (l.retornos ?? []).filter((r) => r.status === 'pendente'),
      etapasHoje: etapasDe.get(l.id) ?? [],
      tarefas: tarefasDe.get(l.id) ?? [],
      operacao: l.operacao && {
        id: l.operacao.id,
        etapa: l.operacao.etapa_atual,
        precoAceito: l.operacao.preco_aceito,
        espera: esperaDaOperacao(l.operacao, pessoaId),
      },
    });
  }

  return { fila: montarFila([...credores.values()], hoje), credores };
}
