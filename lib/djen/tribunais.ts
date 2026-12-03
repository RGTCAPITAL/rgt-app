/**
 * Tribunais que o Diário (DJEN, comunica.pje.jus.br) aceita em `siglaTribunal`.
 * O Renato compra no Brasil todo (reunião de 03/12/2026), então a busca
 * oferece todos, agrupados, com atalho pro Nordeste.
 */

const UFS = [
  'AC',
  'AL',
  'AM',
  'AP',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MG',
  'MS',
  'MT',
  'PA',
  'PB',
  'PE',
  'PI',
  'PR',
  'RJ',
  'RN',
  'RO',
  'RR',
  'RS',
  'SC',
  'SE',
  'SP',
  'TO',
] as const;

export type GrupoTribunal = { titulo: string; siglas: string[] };

export const TRIBUNAIS_DJEN: GrupoTribunal[] = [
  { titulo: 'Federais', siglas: ['TRF1', 'TRF2', 'TRF3', 'TRF4', 'TRF5', 'TRF6'] },
  {
    titulo: 'Estaduais',
    // TJDFT é a sigla do DF no DJEN.
    siglas: UFS.map((uf) => (uf === 'DF' ? 'TJDFT' : `TJ${uf}`)),
  },
  { titulo: 'Trabalho', siglas: Array.from({ length: 24 }, (_, i) => `TRT${i + 1}`) },
];

/** Atalho "Nordeste": TRF5, os TJs dos 9 estados e os TRTs da região. */
export const NORDESTE = [
  'TRF5',
  'TJAL',
  'TJBA',
  'TJCE',
  'TJMA',
  'TJPB',
  'TJPE',
  'TJPI',
  'TJRN',
  'TJSE',
  'TRT5',
  'TRT6',
  'TRT7',
  'TRT13',
  'TRT16',
  'TRT19',
  'TRT20',
  'TRT21',
  'TRT22',
];

/** Palavras-chave prontas pra marcar (as que o Renato usa no comunica.pje). */
export const PALAVRAS_DIARIO = [
  'expeça-se o precatório',
  'expeça-se o ofício requisitório',
  'expeça-se RPV',
  'requisição de pequeno valor',
  'ofício precatório',
];

export const SIGLAS_VALIDAS: ReadonlySet<string> = new Set(TRIBUNAIS_DJEN.flatMap((g) => g.siglas));

/**
 * Cada par tribunal × palavra é uma consulta ao Diário, e ele pede ~3s entre
 * consultas: 12 cabem no tempo de uma requisição da prévia.
 */
export const MAX_COMBINACOES = 12;
