import { limparTexto } from '@/lib/triagem/freios';
import type { Publicacao } from './types';

/**
 * Sobre o que é o processo, pelo texto do Diário (grátis, sem IA). É o que
 * deixa a busca programada pedir "INSS, auxílio-acidente" (Renato, 18/12/2026).
 *
 * Um processo pode ter mais de um assunto: pedido de auxílio-doença costuma
 * citar a aposentadoria por incapacidade. Texto que não diz (só "intime-se")
 * fica sem assunto, e a tela mostra isso em vez de chutar.
 */
export const ASSUNTOS = [
  {
    key: 'auxilio_acidente',
    rotulo: 'Auxílio-acidente',
    re: /AUXILIO[ -]?ACIDENTE|ACIDENTE DO TRABALHO|ACIDENTARI[AO]/,
  },
  {
    key: 'incapacidade',
    rotulo: 'Auxílio-doença e incapacidade',
    re: /AUXILIO[ -]?DOENCA|INCAPACIDADE (TEMPORARIA|PERMANENTE|LABOR)|APOSENTADORIA POR (INVALIDEZ|INCAPACIDADE)/,
  },
  {
    key: 'aposentadoria',
    rotulo: 'Aposentadoria',
    re: /APOSENTADORIA (POR|ESPECIAL|RURAL|HIBRIDA|DA PESSOA)(?! (INVALIDEZ|INCAPACIDADE))|REVISAO D[AEO] (APOSENTADORIA|BENEFICIO|RENDA MENSAL)/,
  },
  {
    key: 'bpc',
    rotulo: 'Benefício assistencial (BPC)',
    re: /BENEFICIO ASSISTENCIAL|PRESTACAO CONTINUADA|\bBPC\b|\bLOAS\b|AMPARO (SOCIAL|ASSISTENCIAL)/,
  },
  { key: 'maternidade', rotulo: 'Salário-maternidade', re: /SALARIO[ -]?MATERNIDADE/ },
  { key: 'pensao', rotulo: 'Pensão por morte', re: /PENSAO POR MORTE/ },
  {
    key: 'servidor',
    rotulo: 'Servidor público',
    re: /SERVIDOR(A|ES|AS)? PUBLIC|GRATIFICACAO|QUINTOS|REAJUSTE (SALARIAL|DE VENCIMENTOS|DE REMUNERACAO|DOS SERVIDORES)|DIFERENCAS? (SALARIA|REMUNERATORIA|DE VENCIMENTOS)|PISO (SALARIAL|NACIONAL)|\bFUNDEF\b|LICENCA[ -]PREMIO|PROGRESSAO FUNCIONAL/,
  },
  { key: 'desapropriacao', rotulo: 'Desapropriação', re: /DESAPROPRIA/ },
  {
    key: 'tributario',
    rotulo: 'Devolução de imposto',
    re: /REPETICAO D[EO] INDEBITO|RESTITUICAO D[EO] (INDEBITO|IMPOSTO|TRIBUTO)|IMPOSTO DE RENDA RETIDO/,
  },
] as const;

export type Assunto = (typeof ASSUNTOS)[number]['key'];

const normal = (s: string | null | undefined) =>
  limparTexto(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();

export function assuntosDoProcesso(
  pubs: readonly { classe: Pick<Publicacao['classe'], 'nome'>; texto: string }[],
): Assunto[] {
  const texto = pubs.map((p) => `${normal(p.classe.nome)} \n ${normal(p.texto)}`).join(' \n ');
  return ASSUNTOS.filter((a) => a.re.test(texto)).map((a) => a.key);
}
