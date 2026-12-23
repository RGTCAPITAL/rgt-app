/**
 * Com quem a operação fica quando a gestão usa "Mudar etapa" (achado 21 do
 * teste de 23/12/2026): a etapa mudava e o responsável ficava o antigo, então a
 * tela dizia "Está com Renato" numa DD Fiscal que é do estagiário.
 *
 * Puro. As passagens normais (fluxo-actions.ts) já trocam o responsável.
 */
import type { Etapa } from '@/lib/workflow';
import type { Concluir } from './concluir-tarefas';
import { TAREFA } from './passagens';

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
  pessoas: { juridicoId: string | null; analistaId: string | null },
): ComQuemFica {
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
};

/** As tarefas que perdem o sentido quando a operação sai da etapa à mão. */
export function tarefasQueFecham(de: string, para: Etapa): Concluir {
  if (para === 'finalizada') return 'tudo';
  if (para === 'cancelada') return 'todas';
  return TAREFAS_DA_ETAPA[de] ?? [];
}
