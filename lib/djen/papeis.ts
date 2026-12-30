/**
 * Quem o texto do processo chama de outra coisa que não o credor.
 *
 * O Diário lista a mãe, o curador e o cessionário junto com as partes, no mesmo
 * lado do credor. Com o nome do menor escondido, sobra só o nome de quem o
 * representa, e a lista sozinha não conta a diferença: quem conta é a palavra
 * escrita antes do nome (TRF5, TRF1 e TJBA, varredura de 30/12).
 *
 * Tudo aqui recebe texto em maiúsculas e sem acento (`normalizarNome`).
 */

const PAPEL =
  '(?:REPRESENTANTE|CURADORA?|TUTORA?|GENITORA?|INVENTARIANTE|ARROLANTE|CESSIONARI[OA]|PERIT[OA]|PROCURADORA?' +
  '|DEFENSORA?|ADVOGAD[OA]|PATRON[OA]|ASSISTENTE|LEILOEIR[OA]|MINISTR[OA]|RELATORA?|DESEMBARGADORA?|JUIZA?|MAE|PAI' +
  '|CALCULISTA|CONTADORA?|AVALIADORA?|LIQUIDANTE|DEPOSITARI[OA])(?:E?S)?';
const GENERO = '(?:\\([A-Z]{1,2}\\))*';
const QUALIDADE =
  '(?:\\s+(?:LEGAL|LEGAIS|JUDICIAL|JUDICIAIS|ESPECIAL|PROVISORI[OA]|DEFINITIV[OA]|TECNIC[OA]|SOCIAL|CONTABIL|CONTADORA?|CALCULISTA|CREDORA?' +
  `|OFICIAL|DATIV[OA]|DO JUIZO|(?:NOMEAD|CONSTITUID|HABILITAD|INTIMAD)[OA]${GENERO}))*`;
/** "DO(A) AUTOR:", "DA PARTE AUTORA:". Sem os dois-pontos, o nome que vem é o da parte. */
const DE_QUEM = `(?:\\s+(?:D[OAE]S?|PEL[OA]S?)${GENERO}\\s+(?:[A-Z]+${GENERO}\\s+){0,3}[A-Z]+${GENERO}\\s*:)?`;
const TRATAMENTO = '(?:(?:[OA]|SR|SRA|DR|DRA|DONA|SENHORA?)\\.?(?:\\([AO]\\))?[\\s,]+)*';

const RE_PAPEL_ANTES = new RegExp(
  `(?<![A-Z])(?:(?:REPRESENTAD|ASSISTID)[OA]S?${GENERO} POR(?: SEUS?| SUAS?)?|${PAPEL}${GENERO}(?:\\/[A-Z()]+)*${QUALIDADE}${DE_QUEM})[\\s:,.-]*${TRATAMENTO}$`,
);
/** "HELENA (CURADORA)", "HELENA, GENITORA DO AUTOR". Com ":" depois, o papel é de quem vem. */
const RE_PAPEL_DEPOIS = new RegExp(
  `^\\s*(?:\\(\\s*${PAPEL}[^():]{0,60}\\)|[,-]\\s*(?:(?:NA (?:QUALIDADE|CONDICAO) DE|COMO)\\s+)?${PAPEL}${QUALIDADE}\\s+D[OAE]S?\\b(?![^.;]{0,40}:))`,
);

/** O trecho logo antes do nome diz que ele é representante, curador, advogado...? */
export const papelAntesDoNome = (antes: string): boolean => RE_PAPEL_ANTES.test(antes.slice(-90));

/** Alguma vez o texto chama esta pessoa de representante, curador, perito...? */
export function temOutroPapel(texto: string, nome: string): boolean {
  if (!nome) return false;
  for (let i = texto.indexOf(nome); i >= 0; i = texto.indexOf(nome, i + 1)) {
    const fim = i + nome.length;
    // "ANA HELENA PRADO COUTO" não diz nada sobre "HELENA PRADO COUTO" depois.
    if (/[A-Z]/.test(texto[fim] ?? ' ')) continue;
    if (papelAntesDoNome(texto.slice(Math.max(0, i - 90), i))) return true;
    if (RE_PAPEL_DEPOIS.test(texto.slice(fim, fim + 110))) return true;
  }
  return false;
}

/** O nome da lista já diz que não é parte: "RUI SALES MOTA (ADVOGADO)", "HELENA - PERITA". */
const RE_PAPEL_NO_NOME = new RegExp(`(?:\\(|\\s-\\s*)\\s*${PAPEL}${QUALIDADE}\\b`);
export const listadoComoOutro = (nome: string): boolean => RE_PAPEL_NO_NOME.test(nome);
