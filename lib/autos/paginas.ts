import { tokensDe } from '@/lib/triagem/limites';

/**
 * As páginas dos autos, antes da IA. Puro: limpa o texto, separa o que é
 * digitalizado e, quando os autos não cabem numa leitura, escolhe o que vai.
 */

export type Pagina = {
  /** Posição do PDF no envio, a partir de 1. */
  arquivo: number;
  /** Página dentro do PDF, a partir de 1. */
  pagina: number;
  texto: string;
  /** Folha digitalizada: vai para a IA como imagem. */
  imagem: boolean;
};

/**
 * Carimbo que o tribunal imprime em toda página. Sai porque não diz nada do
 * processo e porque faz a folha digitalizada parecer que tem texto.
 */
const CARIMBO = [
  /(documento )?assinado (eletronicamente|digitalmente) por:?[^\n]{0,160}/gi,
  /este documento foi (gerado|assinado)[^\n]{0,200}/gi,
  /para (conferir|validar|verificar)[^\n]{0,160}(autenticidade|original|c[oó]digo)[^\n]{0,160}/gi,
  /https?:\/\/\S+/gi,
  /n[uú]mero do documento:\s*\d+/gi,
  /\bnum\.\s*\d+\s*-\s*p[aá]g\.\s*\d+/gi,
];

/** Tira o carimbo e esconde o CPF, que não ajuda a decidir. */
export function limparPagina(texto: string): string {
  return CARIMBO.reduce((t, re) => t.replace(re, ' '), texto)
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-\d{2}\b/g, '[CPF oculto]')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/** Menos letras que isso numa folha coberta por imagem: é digitalizada. */
const MIN_LETRAS = 200;

export const ehDigitalizada = (
  limpo: string,
  p: { textLength: number; invisibleTextLength: number; imageCoverage: number },
): boolean =>
  p.imageCoverage > 0.5 &&
  // O texto escondido atrás da imagem é leitura automática, cheia de erro.
  (limpo.length < MIN_LETRAS || p.invisibleTextLength > p.textLength / 2);

/** A IA recebe a imagem da folha (até 1.568) e o texto que houver. */
const TOKENS_IMAGEM = 2_200;
export const tokensDaPagina = (p: Pagina): number =>
  p.imagem ? TOKENS_IMAGEM : tokensDe(p.texto.length) + 15;

/** Cabe com folga na memória da IA (1 milhão), com espaço para ela pensar. */
export const MAX_TOKENS_AUTOS = 600_000;
/** A IA aceita 600 folhas de imagem por leitura. */
export const MAX_IMAGENS = 400;

const normal = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** O que costuma decidir a compra. Cada assunto conta uma vez por página. */
const DECISIVO = [
  /transit(o|ou|ado) em julgado/,
  /sentenca|acordao|julgo procedente/,
  /homolog/,
  /precatorio|oficio requisitorio|requisicao de pagamento/,
  /cessao|cession|cedente|escritura publica/,
  /penhora|arresto|bloqueio|sequestro/,
  /alvara|levantamento|deposito judicial|pagamento efetuado|satisfacao da obrigacao/,
  /obito|falec|espolio|herdeir|habilitacao|inventario/,
  /honorarios (contratuais|sucumbenciais)|destaque de honorarios/,
  /impugnacao|embargos|agravo|recurso|rescisoria|suspens/,
  /calculo|planilha|valor (devido|total)|atualizado ate/,
];

/**
 * Cabe tudo? Vai tudo. Não cabe: ficam o começo, o fim e as páginas com os
 * assuntos que decidem. As que ficam de fora voltam na lista, para a tela e o
 * parecer dizerem quais são.
 */
export function escolherPaginas(
  paginas: readonly Pagina[],
  maxTokens = MAX_TOKENS_AUTOS,
  maxImagens = MAX_IMAGENS,
): { dentro: Pagina[]; fora: Pagina[] } {
  const n = paginas.length;
  const ordem = paginas
    .map((p, i) => {
      const t = normal(p.texto);
      const ponta = i < 20 || i >= n - 40 ? 4 : 0;
      return { i, peso: ponta + DECISIVO.filter((re) => re.test(t)).length + (p.imagem ? 1 : 0) };
    })
    // Empate: o mais novo, que fica no fim dos autos.
    .sort((a, b) => b.peso - a.peso || b.i - a.i);
  const vai = new Set<number>();
  let tokens = 0;
  let imagens = 0;
  for (const { i } of ordem) {
    const p = paginas[i];
    const custa = tokensDaPagina(p);
    if (tokens + custa > maxTokens || (p.imagem && imagens >= maxImagens)) continue;
    vai.add(i);
    tokens += custa;
    if (p.imagem) imagens++;
  }
  return {
    dentro: paginas.filter((_, i) => vai.has(i)),
    fora: paginas.filter((_, i) => !vai.has(i)),
  };
}

/** "3 a 7, 12" */
export function emIntervalos(numeros: readonly number[]): string {
  const partes: string[] = [];
  const l = [...numeros].sort((a, b) => a - b);
  for (let i = 0; i < l.length; i++) {
    const de = l[i];
    while (l[i + 1] === l[i] + 1) i++;
    partes.push(de === l[i] ? `${de}` : `${de} a ${l[i]}`);
  }
  return partes.join(', ');
}

/** "páginas 3 a 7" ou, com mais de um PDF, "arquivo 1: páginas 3 a 7; arquivo 2: ..." */
export function ondeFicam(paginas: readonly Pagina[], arquivos: number): string {
  const nomes = [...new Set(paginas.map((p) => p.arquivo))].map((a) => {
    const texto = emIntervalos(paginas.filter((p) => p.arquivo === a).map((p) => p.pagina));
    return `${arquivos > 1 ? `arquivo ${a}: ` : ''}páginas ${texto}`;
  });
  return nomes.join('; ');
}
