/**
 * Distribuir processos do Banco pra equipe (pedido do Renato em 03/12/2026:
 * a gestão escolhe e manda; o estagiário chega e vê "hoje eu tenho 16").
 *
 * Puro: a janela de distribuir monta a prévia com isto, e a action manda o
 * resultado pro banco (função distribuir_processos, migration 060).
 */

import { proximoDiaUtil, somarDias } from '@/lib/datas';

/** Meta padrão de credores novos por pessoa por dia (Renato: "16 pessoas"). */
export const META_DIARIA = 16;

/**
 * A próxima pasta que a gestão enche: o próximo dia útil e como a tela chama
 * ("Amanhã", ou "Segunda" quando amanhã é fim de semana).
 */
export function proximaPasta(hoje: string): { dia: string; rotulo: 'Amanhã' | 'Segunda' } {
  const amanha = somarDias(hoje, 1);
  const dia = proximoDiaUtil(amanha);
  return { dia, rotulo: dia === amanha ? 'Amanhã' : 'Segunda' };
}

/**
 * Vagas das pastas: 16 por pessoa que recebe credor. Quem passa de 16 não
 * cobre a vaga vazia do colega. A mesma conta vale no topo do Banco e na
 * Equipe do Dashboard, para as duas telas nunca discordarem.
 */
export function contarVagas(
  porPessoa: readonly number[],
  meta: number = META_DIARIA,
): { preenchidas: number; total: number } {
  return {
    preenchidas: porPessoa.reduce((a, n) => a + Math.min(meta, Math.max(0, n)), 0),
    total: porPessoa.length * meta,
  };
}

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

/** A frase em cima dos prontos: dá pra encher quantas pastas hoje? */
export function avisoDaMeta(prontos: number): { texto: string; falta: boolean } {
  const pastas = Math.floor(prontos / META_DIARIA);
  if (pastas === 0) {
    const n = META_DIARIA - prontos;
    return {
      falta: true,
      texto: `${n === 1 ? 'Falta 1' : `Faltam ${n}`} para encher a pasta de uma pessoa (${META_DIARIA} por dia).`,
    };
  }
  const sobra = prontos % META_DIARIA;
  return {
    falta: false,
    texto:
      `Dá para ${pastas === 1 ? 'uma pessoa' : `${pastas} pessoas`} com ${META_DIARIA} cada` +
      (sobra > 0 ? `, e ${sobra === 1 ? 'sobra 1' : `sobram ${sobra}`}.` : '.'),
  };
}
