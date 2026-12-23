/**
 * O negrito do WhatsApp (`*assim*`) mostrado como negrito de verdade.
 *
 * Achado 12 do teste de 22/12/2026: a proposta abria com os asteriscos à
 * mostra e, para o estagiário, parecia código. Aqui o texto é quebrado em
 * pedaços normais e em negrito, seguindo a mesma regra do WhatsApp:
 *
 *  - o asterisco de abertura vem no começo do texto ou depois de espaço ou
 *    pontuação (em `2*3*4` nada vira negrito);
 *  - o asterisco de fechamento vem no fim do texto ou antes de espaço ou
 *    pontuação;
 *  - o que fica entre eles não começa nem termina com espaço e não atravessa
 *    quebra de linha;
 *  - asterisco que não fecha fica como está.
 *
 * Só mexe na exibição: o que vai para o WhatsApp continua com os asteriscos.
 */

export type ParteWhatsApp = { texto: string; negrito: boolean };

/** Espaço (inclui quebra de linha), pontuação ou símbolo. */
const SEPARADOR = /[\s\p{P}\p{S}]/u;
const ESPACO = /\s/u;

function podeAbrir(texto: string, i: number): boolean {
  return i === 0 || SEPARADOR.test(texto[i - 1]);
}

function podeFechar(texto: string, j: number): boolean {
  return j === texto.length - 1 || SEPARADOR.test(texto[j + 1]);
}

/** Onde fecha o negrito aberto em `i`, ou -1 se não fecha. */
function acharFechamento(texto: string, i: number): number {
  // Conteúdo começando com espaço nunca vale, então nem procura.
  if (i + 1 >= texto.length || ESPACO.test(texto[i + 1])) return -1;
  for (let j = i + 1; j < texto.length; j++) {
    const c = texto[j];
    if (c === '\n') return -1;
    if (c !== '*') continue;
    const conteudo = texto.slice(i + 1, j);
    if (conteudo.length === 0) continue;
    if (ESPACO.test(conteudo[conteudo.length - 1])) continue;
    if (podeFechar(texto, j)) return j;
  }
  return -1;
}

export function partesWhatsApp(texto: string): ParteWhatsApp[] {
  const partes: ParteWhatsApp[] = [];
  let normal = '';

  const soltarNormal = () => {
    if (normal) partes.push({ texto: normal, negrito: false });
    normal = '';
  };

  let i = 0;
  while (i < texto.length) {
    if (texto[i] === '*' && podeAbrir(texto, i)) {
      const j = acharFechamento(texto, i);
      if (j !== -1) {
        soltarNormal();
        partes.push({ texto: texto.slice(i + 1, j), negrito: true });
        i = j + 1;
        continue;
      }
    }
    normal += texto[i];
    i++;
  }
  soltarNormal();
  return partes;
}
