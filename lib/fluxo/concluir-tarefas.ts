import { ehTarefaDoFluxo } from './passagens';

/**
 * Quais tarefas abertas uma passagem da operação fecha.
 *
 * - lista de começos de título: só as tarefas do fluxo com esses títulos;
 * - 'todas': todas as tarefas do fluxo (a operação foi encerrada);
 * - 'tudo': todas as abertas, inclusive as criadas à mão (a operação foi
 *   finalizada: depois de paga não sobra nada para fazer nela).
 */
export type Concluir = readonly string[] | 'todas' | 'tudo';

export type TarefaAberta = { id: string; titulo: string };

export function idsAConcluir(abertas: readonly TarefaAberta[], concluir: Concluir): string[] {
  const fecha = (titulo: string) =>
    concluir === 'tudo'
      ? true
      : concluir === 'todas'
        ? ehTarefaDoFluxo(titulo)
        : concluir.some((prefixo) => titulo.startsWith(prefixo));
  return abertas.filter((t) => fecha(t.titulo)).map((t) => t.id);
}
