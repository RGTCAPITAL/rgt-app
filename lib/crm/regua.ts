/**
 * A régua do credor: do primeiro contato até o pagamento, em cinco fases, as
 * mesmas da página Conversas (checklist-fase.ts). Cada credor do Hoje mostra
 * cinco barrinhas, pintadas até a fase em que está.
 *
 * Trocou a porcentagem do achado 5 do teste de 22/12/2026: "Cartório · 82%" não
 * dizia nada para quem lia (Mateo, 29/12/2026).
 */
import { STATUS_LEAD } from '@/lib/leads';
import { ETAPAS_FLUXO, labelEtapa } from '@/lib/workflow';
import { FASES, type ChaveFase } from './checklist-fase';

function faseDaEtapa(etapa: string): ChaveFase {
  if (etapa === 'precificacao' || etapa === 'aceite') return 'proposta';
  if (etapa === 'due_diligence_juridica') return 'documentos';
  if (etapa === 'due_diligence_fiscal') return 'certidoes';
  return 'assinatura';
}

/** Todas as etapas do caminho, na ordem, com a fase de cada uma. */
const PASSOS: readonly { valor: string; label: string; fase: ChaveFase }[] = [
  ...STATUS_LEAD.filter((s) => s.value !== 'ganho' && s.value !== 'perdido').map((s) => ({
    valor: s.value as string,
    label: s.label as string,
    // Qualificar dura até virar operação.
    fase: 'qualificar' as const,
  })),
  ...ETAPAS_FLUXO.filter((e) => e.value !== 'finalizada').map((e) => ({
    valor: e.value as string,
    label: e.label as string,
    fase: faseDaEtapa(e.value),
  })),
];

export type Regua = {
  /** Nome da etapa em que está. */
  etapa: string;
  /** Posição em FASES; null quando saiu do caminho (perdido, cancelada). */
  fase: number | null;
  /** A etapa seguinte; null na última e em quem saiu do caminho. */
  proxima: string | null;
  situacao: 'andando' | 'finalizada' | 'encerrada';
};

const encerrada = (etapa: string): Regua => ({
  etapa,
  fase: null,
  proxima: null,
  situacao: 'encerrada',
});

/**
 * `operacao`: a do credor que virou "Ganho". Sem ela (operação que a pessoa não
 * enxerga), vale o começo da operação.
 */
export function reguaDoCredor(
  status: string,
  operacao: { etapa: string; precoAceito: boolean | null } | null = null,
): Regua {
  if (status === 'perdido') return encerrada('Perdido');
  const valor = status === 'ganho' ? (operacao?.etapa ?? 'precificacao') : status;
  if (valor === 'cancelada') return encerrada('Operação cancelada');
  if (valor === 'finalizada')
    return {
      etapa: labelEtapa(valor),
      fase: FASES.length - 1,
      proxima: null,
      situacao: 'finalizada',
    };
  const i = Math.max(
    0,
    PASSOS.findIndex((p) => p.valor === valor),
  );
  // Preço aceito: o que falta agora são os documentos, como em Conversas.
  const chave =
    valor === 'aceite' && operacao?.precoAceito === true ? 'documentos' : PASSOS[i]!.fase;
  return {
    etapa: PASSOS[i]!.label,
    fase: FASES.findIndex((f) => f.chave === chave),
    proxima: PASSOS[i + 1]?.label ?? null,
    situacao: 'andando',
  };
}
