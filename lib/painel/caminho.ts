/**
 * O caminho do credor no período (pedido do Mateo, 29/12/2026: "coloca cada
 * etapa, não só ganho ou propostas aceitas"). O Dashboard dizia "Credores
 * ganhos" quando a operação era criada, antes de o credor aceitar a proposta.
 *
 * Cada número é quantos credores CHEGARAM naquela etapa no período. Não é um
 * funil: quem aceitou hoje pode ter recebido a proposta na semana passada.
 *
 * Puro: recebe as linhas já lidas do banco. A tela só desenha.
 */
import { mesmoNome } from '@/lib/contato/buscar';
import { semIdaEVolta } from '@/lib/crm/ida-e-volta';
import { ETAPAS_FLUXO, indiceEtapa } from '@/lib/workflow';

const ms = (iso: string) => Date.parse(iso);
const num = (v: number | string | null | undefined) => Number(v) || 0;
const digitos = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');

// ───────── Histórico das operações ─────────

/** Uma linha de `etapas_operacao`. */
export type PassoLido = {
  operacao_id: string;
  etapa: string;
  entrou_em: string;
  autorizado_por_id: string | null;
};

/** O passo com a etapa de onde a operação veio (null = acabou de nascer). */
export type Passo<T extends PassoLido = PassoLido> = T & { de: string | null };

/**
 * Tempo de desfazer um clique errado na operação. Depois disso é decisão de
 * verdade: proposta mandada às 10h e recusada às 15h foi mandada.
 */
const MINUTOS_CLIQUE_ERRADO = 10;

/** O histórico em ordem, com a etapa anterior de cada passo e sem clique errado. */
export function historicoLimpo<T extends PassoLido>(linhas: readonly T[]): Passo<T>[] {
  const ultima = new Map<string, string>();
  const passos = [...linhas]
    .sort((a, b) => ms(a.entrou_em) - ms(b.entrou_em))
    .map((p) => {
      const de = ultima.get(p.operacao_id) ?? null;
      ultima.set(p.operacao_id, p.etapa);
      return {
        tipo: 'etapa',
        de,
        para: p.etapa,
        lead_id: p.operacao_id,
        autor_id: p.autorizado_por_id,
        created_at: p.entrou_em,
        passo: { ...p, de },
      };
    });
  return semIdaEVolta(
    passos,
    // Voltou para o preço e mandou de novo: é proposta refeita, mesmo rápida.
    (ida, volta) =>
      ida.para !== 'precificacao' &&
      ms(volta.created_at) - ms(ida.created_at) <= MINUTOS_CLIQUE_ERRADO * 60_000,
  ).map((x) => x.passo);
}

export type Movimento = 'nova' | 'avancou' | 'voltou' | 'cancelada' | 'reaberta';

/** O que aconteceu neste passo. Reabrir devolve a etapa de antes: não é avanço. */
export function movimentoDoPasso(p: Pick<Passo, 'de' | 'etapa'>): Movimento {
  if (p.etapa === 'cancelada') return 'cancelada';
  if (p.de === null) return 'nova';
  if (p.de === 'cancelada') return 'reaberta';
  return indiceEtapa(p.etapa) < indiceEtapa(p.de) ? 'voltou' : 'avancou';
}

/**
 * Quando a operação chegou em cada etapa, sem o que foi desfeito:
 * - voltou de etapa: o que veio depois não vale mais, e conta de novo quando
 *   ela avançar outra vez;
 * - cancelada: não apaga o que já tinha acontecido;
 * - reaberta: volta para a etapa em que estava, então não conta outra vez.
 *
 * `passos` é o histórico inteiro de UMA operação, em ordem.
 */
export function chegadas(passos: readonly Passo[]): Map<string, string> {
  const em = new Map<string, string>();
  for (const p of passos) {
    const atual = indiceEtapa(p.etapa);
    if (atual < 0) continue;
    ETAPAS_FLUXO.forEach((e, i) => {
      if (i > atual) em.delete(e.value);
      else if (!em.has(e.value)) em.set(e.value, p.entrou_em);
    });
  }
  return em;
}

// ───────── Os seis números ─────────

/** As etapas do caminho, na ordem do negócio, com o nome que aparece na tela. */
export const CAMINHO = [
  { chave: 'contatado', nome: 'Credores contatados' },
  { chave: 'enviada', nome: 'Propostas enviadas' },
  { chave: 'aceita', nome: 'Propostas aceitas' },
  { chave: 'juridico', nome: 'Aprovadas no jurídico' },
  { chave: 'compra', nome: 'Compras aprovadas' },
  { chave: 'paga', nome: 'Compras pagas' },
] as const;
export type EtapaCaminho = (typeof CAMINHO)[number]['chave'];

/**
 * A chegada que marca cada etapa. A proposta conta como aceita quando vai para
 * o jurídico: o banco não guarda a hora em que o credor disse sim.
 */
const CHEGADA = {
  aceita: 'due_diligence_juridica',
  juridico: 'due_diligence_fiscal',
  compra: 'cartorio',
  paga: 'finalizada',
} as const;

export type Placar = {
  qtd: number;
  /** Soma do preço ao credor. 0 = ninguém tem preço ainda. */
  valor: number;
};

/** Mudança de etapa de um credor no CRM (lead_atividades, tipo "etapa"). */
export type MudancaCredor = {
  lead_id: string;
  de: string | null;
  para: string | null;
  lead: (CredorDoCrm & { valor_proposta_indicativa: number | string | null }) | null;
};

export type PassoComPreco = PassoLido & {
  operacao: { preco_proposto: number | string | null } | null;
};

/** Etapas do CRM em que alguém da equipe já procurou o credor. */
const PROCURADO = new Set(['em_contato', 'qualificado', 'proposta_enviada', 'ganho']);

export type OperacaoLida = {
  id: string;
  numero_processo: string | null;
  cedente_nome: string | null;
  cedente_cpf: string | null;
};

/** Número do processo (só dígitos) → a operação dele. */
export function operacoesPorProcesso(ops: readonly OperacaoLida[]): Map<string, OperacaoLida> {
  const mapa = new Map<string, OperacaoLida>();
  for (const o of ops) {
    const n = digitos(o.numero_processo);
    if (n) mapa.set(n, o);
  }
  return mapa;
}

type CredorDoCrm = {
  nome: string | null;
  cpf_cnpj: string | null;
  operacao_id: string | null;
  numero_processo: string | null;
};

/**
 * A operação do credor, ou null. A ligação só existe quando a operação nasce
 * pelo CRM; em "Nova operação" direto, vale o processo, se for a mesma pessoa:
 * um processo pode ter vários credores.
 */
export function operacaoDoCredor(
  lead: CredorDoCrm | null,
  operacaoDoProcesso: ReadonlyMap<string, OperacaoLida>,
): string | null {
  if (!lead) return null;
  if (lead.operacao_id) return lead.operacao_id;
  const op = operacaoDoProcesso.get(digitos(lead.numero_processo));
  if (!op) return null;
  const [cpfLead, cpfOp] = [digitos(lead.cpf_cnpj), digitos(op.cedente_cpf)];
  const mesma = cpfLead && cpfOp ? cpfLead === cpfOp : mesmoNome(lead.nome, op.cedente_nome);
  return mesma ? op.id : null;
}

function porOperacao<T extends PassoLido>(historico: readonly T[]): Map<string, T[]> {
  const mapa = new Map<string, T[]>();
  for (const passo of historico) {
    const lista = mapa.get(passo.operacao_id);
    if (lista) lista.push(passo);
    else mapa.set(passo.operacao_id, [passo]);
  }
  return mapa;
}

/**
 * As mudanças do CRM sem a proposta que a operação já conta. O credor marcado
 * em "Proposta enviada" só vale como proposta enquanto a operação dele não
 * existe ou ainda não mandou nenhuma: senão a mesma proposta aparece duas
 * vezes, com dois valores.
 */
export function semPropostaRepetida<T extends MudancaCredor>(
  mudancas: readonly T[],
  historico: readonly Passo[],
  operacaoDoProcesso: ReadonlyMap<string, OperacaoLida>,
): T[] {
  const passosDa = porOperacao(historico);
  return mudancas.filter((m) => {
    if (m.para !== 'proposta_enviada') return true;
    const operacao = operacaoDoCredor(m.lead, operacaoDoProcesso);
    if (!operacao) return true;
    // Sem passo no período = a operação é mais velha que essa marcação.
    const passos = passosDa.get(operacao);
    return passos !== undefined && !passos.some((x) => x.etapa === 'aceite');
  });
}

/**
 * Quantos credores chegaram em cada etapa a partir de `desde` (ISO).
 *
 * `historico` é o histórico INTEIRO (já limpo) das operações que andaram no
 * período: só com ele dá para saber se a etapa é nova ou se a operação foi e
 * voltou. `mudancas` já vem sem a proposta repetida.
 */
export function caminhoNoPeriodo(p: {
  desde: string;
  mudancas: readonly MudancaCredor[];
  historico: readonly Passo<PassoComPreco>[];
}): Record<EtapaCaminho, Placar> {
  const total = Object.fromEntries(CAMINHO.map((e) => [e.chave, { qtd: 0, valor: 0 }])) as Record<
    EtapaCaminho,
    Placar
  >;
  const somar = (e: EtapaCaminho, valor: number) => {
    total[e].qtd++;
    total[e].valor += valor;
  };
  const desde = ms(p.desde);
  const noPeriodo = (iso: string | undefined) => iso !== undefined && ms(iso) >= desde;

  for (const passos of porOperacao(p.historico).values()) {
    const preco = num(passos[0].operacao?.preco_proposto);
    // Enviada é um fato, e a que volta para o preço e sai de novo é outra
    // proposta. Voltar do jurídico para o Aceite, ou reabrir, não é. Preço
    // trocado sem sair do Aceite também não: o banco não guarda essa troca.
    const enviou = passos.some(
      (x) => x.etapa === 'aceite' && movimentoDoPasso(x) === 'avancou' && noPeriodo(x.entrou_em),
    );
    if (enviou) somar('enviada', preco);
    const em = chegadas(passos);
    for (const [etapa, entrada] of Object.entries(CHEGADA) as [keyof typeof CHEGADA, string][]) {
      if (noPeriodo(em.get(entrada))) somar(etapa, preco);
    }
  }

  const contatados = new Set<string>();
  const marcados = new Set<string>();
  for (const m of p.mudancas) {
    // De Perdido também: voltaram a procurar. Novo → Perdido não é contato.
    if (
      (m.de === 'novo' || m.de === 'perdido') &&
      m.para &&
      PROCURADO.has(m.para) &&
      !contatados.has(m.lead_id)
    ) {
      contatados.add(m.lead_id);
      somar('contatado', 0);
    }
    // Tirar de Perdido não é mandar proposta de novo.
    if (m.para === 'proposta_enviada' && m.de !== 'perdido' && !marcados.has(m.lead_id)) {
      marcados.add(m.lead_id);
      somar('enviada', num(m.lead?.valor_proposta_indicativa));
    }
  }
  return total;
}
