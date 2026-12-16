/**
 * Tipo de ativo do processo do Banco: precatório ou RPV, natureza alimentar ou
 * comum, e a esfera quando o devedor não foi reconhecido.
 *
 * Pedido do Renato (15/12/2026): "o tipo de ativo também, a demanda, qual o
 * devedor" pra ele se mapear no Banco. As colunas já existiam
 * (`tipo_requisicao`, `natureza_credito`) mas nenhum caminho as preenchia.
 *
 * Regra de ouro: precisão antes de cobertura. Sem sinal claro o campo fica
 * vazio ("não sei"), porque um "Alimentar" errado muda prioridade e preço.
 * Toda a busca do robô usa a palavra "precatório", então a simples menção à
 * palavra não serve de sinal: só contam a classe processual e frases de
 * expedição ("expeça-se precatório", "RPV expedida").
 */

import type { Publicacao } from './types';

export type TipoRequisicao = 'Precatório' | 'RPV';
export type NaturezaCredito = 'Alimentar' | 'Comum';

// A API do Diário às vezes manda classe ou texto nulos.
const normal = (s: string | null | undefined) =>
  (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

const RPV = String.raw`(?:RPV|REQUISICAO DE PEQUENO VALOR|REQUISICOES DE PEQUENO VALOR)`;
const RE_CLASSE_PRECATORIO = /^PRECATORIO/;
const RE_CLASSE_RPV = new RegExp(String.raw`^${RPV}|\bRPV\b`);
const RE_EXPEDE_PRECATORIO =
  /EXPE(?:C|DI)A-?SE[^.]{0,80}PRECATORIO|PRECATORIO[^.]{0,40}(?:EXPEDID|TRANSMITID|CADASTRAD|AUTUAD|INSCRIT)/;
const RE_EXPEDE_RPV = new RegExp(
  String.raw`EXPE(?:C|DI)A-?SE[^.]{0,80}${RPV}|${RPV}[^.]{0,40}(?:EXPEDID|TRANSMITID|CADASTRAD|AUTUAD|INSCRIT)`,
);

/**
 * Precatório ou RPV. Quando o processo tem os dois (é comum: precatório do
 * principal e RPV dos honorários), vale o precatório, que é o crédito do
 * credor e o que a RGT compra.
 */
export function tipoRequisicao(pubs: readonly Publicacao[]): TipoRequisicao | null {
  const classes = pubs.map((p) => normal(p.classe.nome));
  if (classes.some((c) => RE_CLASSE_PRECATORIO.test(c))) return 'Precatório';
  const texto = normal(pubs.map((p) => p.texto).join(' \n '));
  if (RE_EXPEDE_PRECATORIO.test(texto)) return 'Precatório';
  if (classes.some((c) => RE_CLASSE_RPV.test(c))) return 'RPV';
  if (RE_EXPEDE_RPV.test(texto)) return 'RPV';
  return null;
}

/** Rótulo explícito do próprio tribunal: o sinal mais forte que existe. */
const RE_ROTULO_ALIMENTAR =
  /NATUREZA (?:ALIMENTAR|ALIMENTICIA)|CARATER ALIMENTAR|CREDITO ALIMENTAR|VERBA ALIMENTAR/;
const RE_ROTULO_COMUM =
  /NATUREZA (?:COMUM|NAO ALIMENTAR|NAO ALIMENTICIA)|CREDITO COMUM|NAO ALIMENTAR/;

/**
 * Sem rótulo, o objeto da causa: benefício previdenciário, salário e afins são
 * alimentares pela Constituição (art. 100 §1º); desapropriação e tributo são
 * comuns. Só decide se apontar pra um lado só.
 */
const RE_OBJETO_ALIMENTAR =
  /BENEFICIO PREVIDENCIARIO|APOSENTADORIA|PENSAO POR MORTE|AUXILIO-DOENCA|AUXILIO DOENCA|BENEFICIO ASSISTENCIAL|\bLOAS\b|SALARIO|VENCIMENTOS|PROVENTOS|REMUNERACA|DIFERENCAS SALARIAIS|PISO SALARIAL/;
const RE_OBJETO_COMUM =
  /DESAPROPRIACA|REPETICAO DE INDEBITO|TRIBUTARI|RESTITUICAO DE TRIBUTO|COMPENSACAO TRIBUTARIA/;

export function naturezaCredito(
  pubs: readonly Publicacao[],
  siglaTribunal: string,
): NaturezaCredito | null {
  const texto = normal(pubs.map((p) => p.texto).join(' \n '));
  const rotAlim = RE_ROTULO_ALIMENTAR.test(texto);
  const rotComum = RE_ROTULO_COMUM.test(texto.replace(RE_ROTULO_ALIMENTAR, ' '));
  if (rotAlim !== rotComum) return rotAlim ? 'Alimentar' : 'Comum';
  if (rotAlim && rotComum) return null;

  // Na Justiça do Trabalho o crédito é verba trabalhista: alimentar.
  if (/^TRT\d/.test(siglaTribunal)) return 'Alimentar';

  const alvo = texto + ' ' + normal(pubs.map((p) => p.classe.nome).join(' '));
  const alim = RE_OBJETO_ALIMENTAR.test(alvo);
  const comum = RE_OBJETO_COMUM.test(alvo);
  if (alim !== comum) return alim ? 'Alimentar' : 'Comum';
  return null;
}

/**
 * Esfera quando o devedor não foi reconhecido: na Justiça Federal o
 * precatório é sempre contra ente federal (União, INSS, autarquia federal).
 * Nos TJs e TRTs o devedor pode ser estadual, municipal ou até federal
 * (competência delegada), então fica vazio.
 */
export function esferaPeloTribunal(siglaTribunal: string): 'Federal' | null {
  return /^TRF\d$/.test(siglaTribunal) ? 'Federal' : null;
}
