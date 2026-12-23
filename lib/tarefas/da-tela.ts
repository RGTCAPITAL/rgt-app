/**
 * Quais tarefas a página Tarefas mostra. Sem nenhuma para a pessoa, os outros
 * perfis veem todas as que o banco deixa ler; o jurídico não: ele só trabalha
 * no que é dele (achado 1b, 22/12/2026).
 */
export function tarefasDaTela<
  T extends { destinatario_id: string | null; destinatario_perfil: string | null },
>(p: { todas: T[]; userId: string; perfil: string; comFiltro: boolean }): T[] {
  const minhas = p.todas.filter(
    (t) => t.destinatario_id === p.userId || (!!p.perfil && t.destinatario_perfil === p.perfil),
  );
  if (minhas.length > 0 || p.comFiltro || p.perfil === 'juridico') return minhas;
  return p.todas;
}
