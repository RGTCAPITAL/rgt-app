/** Nomes de pessoa: limpar, comparar. Puro: a tela e o servidor usam. */

/**
 * Tira as sobras que o Diário cola no nome do credor: UF no fim ("- AL"),
 * "curador", "espólio de", "representado por..." e o que vem em parênteses.
 */
export function limparNomeDoDiario(nome: string): string {
  return nome
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+-\s*[A-Za-z]{2}\s*$/, ' ')
    .replace(/^\s*esp[oó]lio\s+(de|do|da)\s+/i, ' ')
    .replace(/\b(representad[oa]|assistid[oa]|neste ato)\b.*$/i, ' ')
    .replace(/\s+(curador[a]?|inventariante|herdeir[oa]s?|sucessor[a]?|e outros?)\s*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Nome do jeito que a Credilink casa: maiúsculo, sem acento, só letras. */
export function nomeParaCredilink(nome: string): string {
  return limparNomeDoDiario(nome)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const PARTICULAS: ReadonlySet<string> = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);
/** Pedaços do nome sem partículas, tolerando grafia (Souza/Sousa, Thiago/Tiago). */
const pedacos = (nome: string) =>
  nomeParaCredilink(nome)
    .split(' ')
    .filter((x) => x && !PARTICULAS.has(x))
    .map((x) =>
      x
        .replace(/^JR$/, 'JUNIOR')
        .replace(/PH/g, 'F')
        .replace(/H/g, '')
        .replace(/Z/g, 'S')
        .replace(/Y/g, 'I')
        .replace(/W/g, 'V')
        .replace(/(.)\1/g, '$1'),
    );

/** "FILHO", "JUNIOR", "NETO": é o que separa o filho do pai. "" quando não tem. */
const geracao = (nome: string): string => {
  const fim = /\b(FILH[OA]|JUNIOR|JR|NET[OA]|SOBRINH[OA]|BISNET[OA]|SEGUND[OA])$/.exec(
    nomeParaCredilink(nome),
  )?.[1];
  return fim === 'JR' ? 'JUNIOR' : (fim ?? '');
};

/**
 * Os dois nomes são da mesma pessoa? Mesmo primeiro nome e o mais curto inteiro
 * dentro do mais longo (nome de casada, sobrenome cortado). Pai e filho não: se
 * só um termina em FILHO, JUNIOR ou NETO, são duas pessoas. Na dúvida, não:
 * telefone de outra pessoa é pior que ficar sem telefone.
 */
export function mesmoNome(a: string | null | undefined, b: string | null | undefined): boolean {
  const [x, y] = [pedacos(a ?? ''), pedacos(b ?? '')].sort((m, n) => m.length - n.length);
  if (x.length < 2 || x[0] !== y[0]) return false;
  if (geracao(a ?? '') !== geracao(b ?? '')) return false;
  return x.every((n) => y.includes(n));
}
