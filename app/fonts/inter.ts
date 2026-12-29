import localFont from 'next/font/local';

/**
 * A letra do site, guardada no projeto. Antes a build buscava no Google, e
 * quando ele respondia errado a publicação falhava (aconteceu em 28/12/2026).
 *
 * É o mesmo arquivo que o Google mandava para o alfabeto latino, que cobre o
 * português: um arquivo só, com todos os pesos. A faixa de caracteres é a mesma
 * de antes, para setas e símbolos continuarem saindo na letra do sistema.
 * Licença em OFL.txt.
 */
export const inter = localFont({
  src: './inter-latin.woff2',
  weight: '400 700',
  style: 'normal',
  variable: '--font-sans',
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});
