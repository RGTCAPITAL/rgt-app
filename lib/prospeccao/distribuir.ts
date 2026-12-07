/**
 * Distribuir processos do Banco pra equipe (pedido do Renato em 03/12/2026:
 * a gestão escolhe e manda; o estagiário chega e vê "hoje eu tenho 16").
 *
 * Puro: a janela de distribuir monta a prévia com isto, e a action manda o
 * resultado pro banco (função distribuir_processos, migration 060).
 */

/** Meta padrão de credores novos por pessoa por dia (Renato: "16 pessoas"). */
export const META_DIARIA = 16;

/**
 * Divide os processos entre as pessoas, um pra cada na vez (rodízio).
 * Os processos chegam na ordem da tela (melhores primeiro), então cada pessoa
 * recebe uma mistura parecida de bons e médios, em vez de o primeiro da lista
 * ficar com os melhores.
 *
 * Devolve o dono de cada processo, na mesma ordem de `ids`.
 */
export function dividirIgual(ids: readonly string[], donos: readonly string[]): string[] {
  if (donos.length === 0) return [];
  return ids.map((_, i) => donos[i % donos.length]);
}

/** Quantos processos cada pessoa recebe, na ordem em que as pessoas foram escolhidas. */
export function previa(
  donosPorProcesso: readonly string[],
  donos: readonly string[],
): { dono: string; recebe: number }[] {
  const conta = new Map<string, number>();
  for (const d of donosPorProcesso) conta.set(d, (conta.get(d) ?? 0) + 1);
  return donos.map((dono) => ({ dono, recebe: conta.get(dono) ?? 0 }));
}

/**
 * Quem passa da meta do dia somando o que já tem com o que vai receber.
 * Só avisa: a gestão pode mandar mais se quiser.
 */
export function acimaDaMeta(
  linhas: readonly { dono: string; recebe: number }[],
  jaTem: Readonly<Record<string, number>>,
  meta: number = META_DIARIA,
): { dono: string; total: number }[] {
  return linhas
    .map((l) => ({ dono: l.dono, total: (jaTem[l.dono] ?? 0) + l.recebe }))
    .filter((l) => l.total > meta);
}
