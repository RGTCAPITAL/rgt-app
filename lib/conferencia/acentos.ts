const ACENTOS: Record<string, string> = {
  acute: '\u0301',
  grave: '\u0300',
  circ: '\u0302',
  tilde: '\u0303',
  cedil: '\u0327',
  uml: '\u0308',
};

/** "Or&ccedil;amento" → "Orçamento". Só as letras: &lt; e &amp; ficam como estão. */
export const traduzirAcentos = (s: string) =>
  s
    .replace(/&([a-zA-Z])(acute|grave|circ|tilde|cedil|uml);/g, (_, l, a) => l + ACENTOS[a])
    .replace(/&ordm;/g, 'º')
    .replace(/&ordf;/g, 'ª')
    .normalize('NFC');
