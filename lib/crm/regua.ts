/**
 * A régua do credor: do primeiro contato até o pagamento, numa conta só
 * (achado 5 do teste de 22/12/2026). Pedido do Mateo: cada credor do Hoje
 * mostra a porcentagem E a etapa, e as etapas da operação entram na mesma
 * porcentagem: "Em contato" ainda é o começo.
 *
 * A porcentagem é o caminho já andado: Novo é 0%, Pagamento é 91% e só a
 * operação finalizada chega a 100%.
 */
import { STATUS_LEAD } from '@/lib/leads';
import { ETAPAS_FLUXO, labelEtapa } from '@/lib/workflow';

export type PassoRegua = { valor: string; label: string; fase: 'contato' | 'operacao' };

export const PASSOS_REGUA: readonly PassoRegua[] = [
  ...STATUS_LEAD.filter((s) => s.value !== 'ganho' && s.value !== 'perdido').map((s) => ({
    valor: s.value as string,
    label: s.label as string,
    fase: 'contato' as const,
  })),
  ...ETAPAS_FLUXO.filter((e) => e.value !== 'finalizada').map((e) => ({
    valor: e.value as string,
    label: e.label as string,
    fase: 'operacao' as const,
  })),
];

export type Regua = {
  /** Nome da etapa em que está. */
  etapa: string;
  /** Quantas etapas já passaram (0 no Novo). */
  passo: number;
  /** 0 a 100; null quando saiu do caminho (perdido, cancelada). */
  pct: number | null;
  /** A etapa seguinte; null na última e em quem saiu do caminho. */
  proxima: string | null;
  situacao: 'andando' | 'finalizada' | 'encerrada';
};

/**
 * `etapaOperacao`: a etapa da operação do credor que virou "Ganho". Sem ela
 * (operação que a pessoa não enxerga), vale o começo da operação.
 */
export function reguaDoCredor(status: string, etapaOperacao: string | null = null): Regua {
  if (status === 'perdido')
    return { etapa: 'Perdido', passo: 0, pct: null, proxima: null, situacao: 'encerrada' };
  const valor = status === 'ganho' ? (etapaOperacao ?? 'precificacao') : status;
  if (valor === 'cancelada')
    return {
      etapa: 'Operação cancelada',
      passo: 0,
      pct: null,
      proxima: null,
      situacao: 'encerrada',
    };
  if (valor === 'finalizada')
    return {
      etapa: labelEtapa(valor),
      passo: PASSOS_REGUA.length,
      pct: 100,
      proxima: null,
      situacao: 'finalizada',
    };
  const passo = Math.max(
    0,
    PASSOS_REGUA.findIndex((p) => p.valor === valor),
  );
  return {
    etapa: PASSOS_REGUA[passo]!.label,
    passo,
    pct: Math.round((passo / PASSOS_REGUA.length) * 100),
    proxima: PASSOS_REGUA[passo + 1]?.label ?? null,
    situacao: 'andando',
  };
}
