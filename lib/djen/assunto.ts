import { limparTexto } from '@/lib/triagem/freios';
import type { Publicacao } from './types';

/**
 * Sobre o que é o processo, pelo texto do Diário (grátis, sem IA). É o que
 * deixa a busca programada pedir "INSS, auxílio-acidente" (Renato, 18/12/2026).
 *
 * A sentença cita benefício que não é o pedido (perguntas padrão ao perito,
 * lei, decisão de outro caso). Por isso só conta o que aparece como assunto do
 * processo ou logo depois de um verbo de pedido, e fica o mais citado. Texto
 * que não diz fica sem assunto, e a tela mostra isso em vez de chutar.
 */
export const ASSUNTOS = [
  {
    key: 'auxilio_acidente',
    rotulo: 'Auxílio-acidente e acidente de trabalho',
    re: /AUXILIO[ -]?ACIDENTE|ACIDENTE DO TRABALHO|ACIDENTARI[AO]/,
  },
  {
    key: 'incapacidade',
    rotulo: 'Auxílio-doença e incapacidade',
    re: /AUXILIO[ -]?DOENCA|(AUXILIO|BENEFICIOS?|APOSENTADORIA) POR INCAPACIDADE|INCAPACIDADE (TEMPORARIA|PERMANENTE)|INCAPACIDADE LABORATIVA PARCIAL|APOSENTADORIA POR INVALIDEZ/,
  },
  {
    key: 'aposentadoria',
    rotulo: 'Aposentadoria',
    re: /APOSENTADORIA (POR (IDADE|TEMPO)|ESPECIAL|RURAL|HIBRIDA|PROGRAMADA|DA PESSOA)|REVISAO D[AEO] (APOSENTADORIA|RENDA MENSAL)/,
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
    re: /SERVIDOR(A|ES|AS)? PUBLIC|GRATIFICACAO|QUINTOS|REAJUSTE (SALARIAL|DE VENCIMENTOS|DE REMUNERACAO|DOS SERVIDORES)|DIFERENCAS? (SALARIA|REMUNERATORIA|DE VENCIMENTOS)|PISO (SALARIAL|NACIONAL)|\bFUNDEF\b|LICENCA[ -]PREMIO|PROGRESSAO (FUNCIONAL|HORIZONTAL|VERTICAL|POR TITUL|ENTRE CLASSES)/,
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

/**
 * Onde o texto declara o assunto: "Assunto: ...", "(6101)/[...]", "Espécie ..."
 * e o cabeçalho do TJSP, "Processo N - Precatório - Auxílio-Acidente (Art. 86) - ".
 */
const RE_DECLARADO =
  /\bASSUNTOS?(?: PRINCIPAL| DO PROCESSO)?\s*:\s*\[?([^\]]{0,120})|\(\d{1,5}\)\s*\/?\s*\[([^\]]{3,120})\]|(?<!\bNA )\bESPECIE(?: DO BENEFICIO)?\s*:?\s*(.{0,60})|^PROCESSO \d[\d./-]+(?: \([^)]{0,60}\))? - [^-]{3,60} - (.{3,60}?) - /g;
const RE_PEDIDO =
  /\b(CONCE(SSAO|DER|DEU|DIDO|DENDO|DA)|IMPLANT\w+|RESTABELEC\w+|REVISAO|REVISAR|RECEBIMENTO|RECEBER|OBTENCAO|OBTER|PLEITEI\w+|POSTUL\w+|OBJETIV\w+|REQUER(ENDO|IMENTO|EU|IDO)?|PEDIDO|CONVER(SAO|TER)|FAZ JUS|DIREITO|CONDEN\w+|PAGAMENTO|PAGAR|PARCELAS|ATRASAD\w+|ACAO)\b/;
/** Texto padrão, lei ou exceção: não é o pedido deste processo. */
const RE_NAO_E_PEDIDO =
  /HIPOTESES? DE|CASOS? DE|PARA PEDIDOS DE|ENVOLVAM|TRATANDO DE|TENHAM POR OBJETO|QUESITO|TEMA \d|SUMULA|ART\. ?\d+[^.]{0,20}$|INACUMUL|VEDAD|EXCETO|JUSTIFIQUE/;

const PESO_DECLARADO = 5;
/** Na mesma publicação, repetir mais que isso não prova mais nada. */
const MAX_POR_PUBLICACAO = 3;

export function assuntosDoProcesso(
  pubs: readonly { classe: Pick<Publicacao['classe'], 'nome'>; texto: string }[],
): Assunto[] {
  const pontos = new Map<Assunto, number>();
  const somar = (k: Assunto, n: number) => n > 0 && pontos.set(k, (pontos.get(k) ?? 0) + n);
  for (const p of pubs) {
    const classe = normal(p.classe.nome);
    let texto = normal(p.texto).replace(/\s+/g, ' ');
    // Lista de perguntas ao perito: cita todos os benefícios que existem.
    if (texto.split('QUESITO').length > 3) texto = texto.slice(0, texto.indexOf('QUESITO'));
    const declarados = [...texto.matchAll(RE_DECLARADO)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4]);
    for (const a of ASSUNTOS) {
      for (const d of [classe, ...declarados]) if (a.re.test(d)) somar(a.key, PESO_DECLARADO);
      let pedidos = 0;
      for (const m of texto.matchAll(new RegExp(a.re, 'g'))) {
        const antes = texto.slice(Math.max(0, m.index - 90), m.index);
        const frase = antes.split(/(?<=[A-Z]{3})\. |; /).at(-1)!;
        const depois = texto.slice(m.index + m[0].length, m.index + m[0].length + 40);
        if (
          RE_PEDIDO.test(frase) &&
          !RE_NAO_E_PEDIDO.test(frase.slice(-60)) &&
          !depois.includes('?')
        )
          pedidos++;
      }
      somar(a.key, Math.min(pedidos, MAX_POR_PUBLICACAO));
    }
  }
  const maior = Math.max(0, ...pontos.values());
  // Até dois: pedido de auxílio-doença costuma vir com o auxílio-acidente.
  return [...pontos]
    .filter(([, n]) => n >= maior * 0.6)
    .sort((x, y) => y[1] - x[1])
    .slice(0, 2)
    .map(([k]) => k);
}
