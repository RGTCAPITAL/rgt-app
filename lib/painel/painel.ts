/**
 * Painel do dono (tela inicial de admin e gestão): o Renato abre e vê o que
 * está rolando do Banco de processos até o pagamento (pedido de 03/12/2026,
 * "ele tem que ver tudo o que está rolando").
 *
 * Puro: recebe as linhas já lidas do banco e devolve os números de cada
 * etapa. A tela só desenha.
 */
import { STATUS_LEAD } from '@/lib/leads';
import { ETAPAS_FLUXO, labelEtapa } from '@/lib/workflow';

export type LinhaOperacao = {
  etapa_atual: string;
  /** O Supabase devolve numeric como texto às vezes. */
  valor_total: number | string | null;
};

export type EtapaOperacoes = { etapa: string; label: string; qtd: number; valor: number };

/** Fora do "em andamento": acabou ou desistiu. */
const ENCERRADAS = new Set(['finalizada', 'cancelada']);

/**
 * Operações em andamento por etapa, na ordem do fluxo, com quantidade e soma
 * do valor. Etapa vazia aparece com zero: o Renato vê onde não tem nada.
 * Etapa fora da lista (dado antigo) vai pro fim, pra soma bater com o total.
 */
export function operacoesPorEtapa(linhas: readonly LinhaOperacao[]): EtapaOperacoes[] {
  const porEtapa = new Map<string, EtapaOperacoes>();
  for (const e of ETAPAS_FLUXO) {
    if (ENCERRADAS.has(e.value)) continue;
    porEtapa.set(e.value, { etapa: e.value, label: e.label, qtd: 0, valor: 0 });
  }
  for (const l of linhas) {
    if (ENCERRADAS.has(l.etapa_atual)) continue;
    const e = porEtapa.get(l.etapa_atual) ?? {
      etapa: l.etapa_atual,
      label: labelEtapa(l.etapa_atual),
      qtd: 0,
      valor: 0,
    };
    e.qtd++;
    e.valor += Number(l.valor_total) || 0;
    porEtapa.set(l.etapa_atual, e);
  }
  return [...porEtapa.values()];
}

/** Soma das etapas: quantas operações abertas e quanto valem. */
export function totalAberto(etapas: readonly EtapaOperacoes[]): { qtd: number; valor: number } {
  return etapas.reduce((t, e) => ({ qtd: t.qtd + e.qtd, valor: t.valor + e.valor }), {
    qtd: 0,
    valor: 0,
  });
}

export type EtapaCredores = { status: string; label: string; qtd: number };

/**
 * Credores por etapa do CRM, na ordem das colunas, sem os perdidos (a soma
 * bate com o "ativos" das pastas).
 */
export function credoresPorEtapa(linhas: readonly { status: string }[]): EtapaCredores[] {
  const qtd = new Map<string, number>();
  for (const l of linhas) qtd.set(l.status, (qtd.get(l.status) ?? 0) + 1);
  return STATUS_LEAD.filter((s) => s.value !== 'perdido').map((s) => ({
    status: s.value,
    label: s.label,
    qtd: qtd.get(s.value) ?? 0,
  }));
}

/**
 * Largura da barra em % do maior valor. Quem tem algum ganha pelo menos 3%,
 * senão um credor ao lado de mil some da tela.
 */
export function larguraBarra(valor: number, maior: number): number {
  if (valor <= 0 || maior <= 0) return 0;
  return Math.max(3, Math.round((valor / maior) * 100));
}
