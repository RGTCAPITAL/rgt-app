/**
 * Com quem a operação fica quando a gestão usa "Mudar etapa" (achado 21 do
 * teste de 23/12/2026): a etapa mudava e o responsável ficava o antigo, então a
 * tela dizia "Está com Renato" numa DD Fiscal que é do estagiário.
 *
 * Puro. As passagens normais (fluxo-actions.ts) já trocam o responsável.
 */
import { ETAPAS_FLUXO, type Etapa, type EtapaFluxo } from '@/lib/workflow';
import type { Concluir } from './concluir-tarefas';
import { ehTarefaDoFluxo, TAREFA } from './passagens';

type Pessoa = { id: string; nome: string | null };

/** Quem decide a compra quando ninguém foi escolhido: o Renato. */
export function analistaPadrao(admins: readonly Pessoa[]): string | null {
  return (admins.find((a) => /renato/i.test(a.nome ?? '')) ?? admins[0])?.id ?? null;
}

export type ComQuemFica = {
  /** null = o dono (o estagiário). No pagamento a tela mostra a gestão. */
  responsavel: string | null;
  /** Começo do título da tarefa de quem recebe; null = o Hoje do dono já mostra. */
  tarefa: string | null;
};

export function comQuemFica(
  etapa: Etapa,
  pessoas: {
    juridicoId: string | null;
    analistaId: string | null;
    /** O advogado pediu algo e espera a resposta: a vez é do estagiário. */
    pedidoDoJuridico?: boolean;
  },
): ComQuemFica {
  if (etapa === 'due_diligence_juridica' && pessoas.pedidoDoJuridico)
    return { responsavel: null, tarefa: null };
  if (etapa === 'due_diligence_juridica' && pessoas.juridicoId)
    return { responsavel: pessoas.juridicoId, tarefa: TAREFA.parecerJuridico };
  if (etapa === 'analise_investimento' && pessoas.analistaId)
    return { responsavel: pessoas.analistaId, tarefa: TAREFA.analise };
  return { responsavel: null, tarefa: null };
}

const TAREFAS_DA_ETAPA: Record<string, readonly string[]> = {
  due_diligence_juridica: [
    TAREFA.parecerJuridico,
    TAREFA.pedidoDoJuridico,
    TAREFA.respostaAoJuridico,
  ],
  due_diligence_fiscal: [TAREFA.certidoes],
  analise_investimento: [TAREFA.analise],
  cartorio: [TAREFA.cartorio, TAREFA.cartorioMarcado],
  pagamento: [TAREFA.pagamento],
  // Reaberta: o credor não precisa mais ser avisado de que a compra parou.
  cancelada: [TAREFA.avisarCredor],
};

/**
 * Para onde volta a operação cancelada: a etapa em que ela estava. `historico`
 * vem do mais novo para o mais antigo, como a página carrega. null = não está
 * cancelada ou o histórico não diz de onde veio.
 */
export function etapaAntesDeCancelar(historico: readonly { etapa: string }[]): EtapaFluxo | null {
  if (historico[0]?.etapa !== 'cancelada') return null;
  const antes = historico.find((h) => h.etapa !== 'cancelada')?.etapa;
  return ETAPAS_FLUXO.find((e) => e.value === antes && e.value !== 'finalizada')?.value ?? null;
}

/** Folga entre o relógio do servidor (tarefas) e o do banco (histórico). */
const ANTES_MS = 5_000;
const DEPOIS_MS = 60_000;

/**
 * As tarefas que o cancelamento fechou e que voltam quando a operação é
 * reaberta, com o prazo e o destinatário de antes. Ficam de fora:
 * - o parecer e a análise, que nascem de novo para o sino avisar quem recebe;
 * - o pedido e a resposta do jurídico, quando não há mais advogado.
 */
export function tarefasQueVoltam<
  T extends { titulo: string; concluida_em: string | null; concluida_por_id: string | null },
>(
  tarefas: readonly T[],
  cancelamento: { em: string; porId: string | null },
  temAdvogado: boolean,
): T[] {
  const em = Date.parse(cancelamento.em);
  const fora: string[] = [TAREFA.avisarCredor, TAREFA.parecerJuridico, TAREFA.analise];
  if (!temAdvogado) fora.push(TAREFA.pedidoDoJuridico, TAREFA.respostaAoJuridico);
  return tarefas.filter((t) => {
    const depois = Date.parse(t.concluida_em ?? '') - em;
    return (
      ehTarefaDoFluxo(t.titulo) &&
      !fora.some((f) => t.titulo.startsWith(f)) &&
      t.concluida_por_id === cancelamento.porId &&
      depois >= -ANTES_MS &&
      depois <= DEPOIS_MS
    );
  });
}

/** As tarefas que perdem o sentido quando a operação sai da etapa à mão. */
export function tarefasQueFecham(de: string, para: Etapa): Concluir {
  if (para === 'finalizada') return 'tudo';
  if (para === 'cancelada') return 'todas';
  return TAREFAS_DA_ETAPA[de] ?? [];
}
