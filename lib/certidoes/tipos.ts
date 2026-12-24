/**
 * As certidões do cedente que a plataforma puxa sozinha na DD fiscal (Direct
 * Data, testada em 24/12/2026: RGT-OS/knowledge/automatizar-dd-e-cpf-2026-12-24.md).
 * As dos Tribunais de Justiça e o Serasa continuam à mão.
 *
 * Puro: nomes, regiões e formatos. Usado pela tela e pelo servidor.
 */

export const CONSULTAS = [
  'federal_civel',
  'federal_criminal',
  'trabalhista',
  'tributos_federais',
  'tributos_estaduais',
] as const;
export type Consulta = (typeof CONSULTAS)[number];

export const ehConsulta = (v: string): v is Consulta =>
  (CONSULTAS as readonly string[]).includes(v);

export const NOME_CONSULTA: Record<Consulta, string> = {
  federal_civel: 'Cível federal',
  federal_criminal: 'Criminal federal',
  trabalhista: 'Trabalhista',
  tributos_federais: 'Impostos federais',
  tributos_estaduais: 'Impostos do estado',
};

/**
 * As linhas da tela de documentos que cada consulta preenche. A cível federal
 * preenche duas: os tribunais emitem uma certidão "Regional", que cobre o 1º e
 * o 2º grau (está escrito no PDF do TRF1 e do TRF3; o do TRF5 traz só o título).
 */
export const DOCUMENTOS_DA_CONSULTA: Record<Consulta, readonly string[]> = {
  federal_civel: ['certidao_civel_federal_1_grau', 'certidao_civel_federal_2_grau'],
  federal_criminal: ['certidao_criminal_federal'],
  trabalhista: ['certidao_trabalhista'],
  tributos_federais: ['cnd_tributos_federais'],
  tributos_estaduais: ['cnd_tributos_estaduais'],
};

export function consultaDoDocumento(tipo: string): Consulta | null {
  return CONSULTAS.find((c) => DOCUMENTOS_DA_CONSULTA[c].includes(tipo)) ?? null;
}

/** Cada estado e o tribunal federal que o atende. */
export const TRF_DA_UF = {
  AC: 'TRF1',
  AL: 'TRF5',
  AM: 'TRF1',
  AP: 'TRF1',
  BA: 'TRF1',
  CE: 'TRF5',
  DF: 'TRF1',
  ES: 'TRF2',
  GO: 'TRF1',
  MA: 'TRF1',
  MG: 'TRF6',
  MS: 'TRF3',
  MT: 'TRF1',
  PA: 'TRF1',
  PB: 'TRF5',
  PE: 'TRF5',
  PI: 'TRF1',
  PR: 'TRF4',
  RJ: 'TRF2',
  RN: 'TRF5',
  RO: 'TRF1',
  RR: 'TRF1',
  RS: 'TRF4',
  SC: 'TRF4',
  SE: 'TRF5',
  SP: 'TRF3',
  TO: 'TRF1',
} as const;
export type Uf = keyof typeof TRF_DA_UF;
export const UFS = Object.keys(TRF_DA_UF) as Uf[];

export const ehUf = (v: string): v is Uf => Object.hasOwn(TRF_DA_UF, v);

/** Quem emitiu: o estado ("AL"), o tribunal ("TRF5") ou null quando vale no país todo. */
export function lugarDa(consulta: Consulta, uf: Uf): string | null {
  if (consulta === 'tributos_estaduais') return uf;
  if (consulta === 'federal_civel' || consulta === 'federal_criminal') return TRF_DA_UF[uf];
  return null;
}

/** "Impostos do estado (AL)", "Cível federal (TRF5)", "Trabalhista". */
export function nomeComLugar(consulta: Consulta, uf: Uf): string {
  const lugar = lugarDa(consulta, uf);
  return lugar ? `${NOME_CONSULTA[consulta]} (${lugar})` : NOME_CONSULTA[consulta];
}

/** A consulta feita para um estado serve para o outro? (Nacional serve sempre.) */
export function mesmoLugar(consulta: Consulta, a: Uf, b: Uf): boolean {
  return lugarDa(consulta, a) === lugarDa(consulta, b);
}

/**
 * Por onde a consulta anda: reservada (gravada antes de pedir, para nunca pagar
 * duas vezes) → esperando (o órgão está respondendo) → guardando (baixando o
 * PDF) → pronta, ou falhou.
 */
export type StatusConsulta = 'reservada' | 'esperando' | 'guardando' | 'pronta' | 'falhou';
export const EM_ANDAMENTO: readonly StatusConsulta[] = ['reservada', 'esperando', 'guardando'];

/** O que a certidão diz: nada consta; uma pessoa precisa ler; tem pendência. */
export type ResultadoCertidao = 'limpa' | 'conferir' | 'pendencia';

/** Linha de certidao_consultas que a tela usa. */
export type ConsultaFeita = {
  id: string;
  consulta: Consulta;
  uf: Uf;
  status: StatusConsulta;
  resultado: ResultadoCertidao | null;
  /** O que o órgão respondeu, em uma frase nossa, sem CPF. */
  resumo: string | null;
  /** Os primeiros processos ou débitos, quando a certidão lista. */
  detalhes: string[];
  emitida_em: string | null; // yyyy-mm-dd
  valida_ate: string | null; // yyyy-mm-dd
  erro: string | null;
  documento_ids: string[];
  created_at: string;
  concluida_em: string | null;
  criado_por: string | null;
};

/** Vai no fim do resumo quando a resposta veio e o arquivo não. */
export const PDF_NAO_ABRIU = 'O PDF não abriu';
