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
    grupo: 'Benefícios do INSS',
    rotulo: 'Auxílio-acidente e acidente de trabalho',
    re: /AUXILIO[ -]?ACIDENTE|ACIDENTE D[EO] TRABALHO|ACIDENTARI[AO]/,
  },
  {
    key: 'auxilio_doenca',
    grupo: 'Benefícios do INSS',
    rotulo: 'Auxílio-doença',
    re: /AUXILIO[ -]?DOENCA|(AUXILIO|BENEFICIOS?) POR INCAPACIDADE|INCAPACIDADE (TEMPORARIA|LABORATIVA)/,
  },
  {
    key: 'invalidez',
    grupo: 'Benefícios do INSS',
    rotulo: 'Aposentadoria por invalidez',
    re: /APOSENTADORIA POR (INVALIDEZ|INCAPACIDADE)|INCAPACIDADE (LABORATIVA )?PERMANENTE/,
  },
  {
    key: 'aposentadoria_idade',
    grupo: 'Benefícios do INSS',
    rotulo: 'Aposentadoria por idade (urbana ou híbrida)',
    re: /APOSENTADORIA (POR IDADE(?! (D[EO] |A[O]? )?(TRABALHADORA? |SEGURAD[AO] )?(ESPECIAL )?RURAL)|URBANA|HIBRIDA|PROGRAMADA)/,
  },
  {
    key: 'aposentadoria_rural',
    grupo: 'Benefícios do INSS',
    rotulo: 'Aposentadoria rural',
    re: /APOSENTADORIA (RURAL|(POR IDADE )?(D[EO] )?(TRABALHADORA? |SEGURAD[AO] )?(RURAL|ESPECIAL RURAL))/,
  },
  {
    key: 'aposentadoria_tempo',
    grupo: 'Benefícios do INSS',
    rotulo: 'Aposentadoria por tempo de contribuição',
    re: /APOSENTADORIA (INTEGRAL |PROPORCIONAL )?POR TEMPO/,
  },
  {
    key: 'aposentadoria_especial',
    grupo: 'Benefícios do INSS',
    rotulo: 'Aposentadoria especial',
    re: /APOSENTADORIA ESPECIAL/,
  },
  {
    key: 'aposentadoria_deficiencia',
    grupo: 'Benefícios do INSS',
    rotulo: 'Aposentadoria da pessoa com deficiência',
    re: /APOSENTADORIA (POR (IDADE|TEMPO DE CONTRIBUICAO) )?(D[AEO]|A|AO) (PESSOA COM DEFICIENCIA|DEFICIENTE|PCD)/,
  },
  {
    key: 'pensao',
    grupo: 'Benefícios do INSS',
    rotulo: 'Pensão por morte',
    re: /PENSAO (POR MORTE|VITALICIA|ESTATUTARIA|MILITAR)/,
  },
  {
    key: 'bpc',
    grupo: 'Benefícios do INSS',
    rotulo: 'Benefício assistencial (BPC/LOAS)',
    re: /BENEFICIO ASSISTENCIAL|PRESTACAO CONTINUADA|\bBPC\b|\bLOAS\b|AMPARO (SOCIAL|ASSISTENCIAL)/,
    // Na lista de assuntos do CNJ, "Pessoa com Deficiência" e "Idoso" são o BPC.
    declarado:
      /^(CONCESSAO, |RESTABELECIMENTO, )?(PESSOAS? COM DEFICIENCIA|DEFICIENTE|(PESSOA )?IDOS[AO])\b/,
  },
  {
    key: 'maternidade',
    grupo: 'Benefícios do INSS',
    rotulo: 'Salário-maternidade',
    re: /SALARIO[ -]?MATERNIDADE/,
  },
  {
    key: 'reclusao',
    grupo: 'Benefícios do INSS',
    rotulo: 'Auxílio-reclusão',
    re: /AUXILIO[ -]?RECLUSAO/,
  },
  {
    key: 'seguro_defeso',
    grupo: 'Benefícios do INSS',
    rotulo: 'Seguro-defeso e seguro-desemprego',
    re: /SEGURO[ -]?(DEFESO|DESEMPREGO)/,
  },
  {
    key: 'revisao',
    grupo: 'Benefícios do INSS',
    rotulo: 'Revisão de benefício',
    re: /(?<!\/)REVISAO D[AEO]S? (SEU |SUA )?(APOSENTADORIA|BENEFICIO|RENDA MENSAL|RMI|PENSAO)|REVISIONAL D[AEO] (BENEFICIO|APOSENTADORIA)|REVISAO DA VIDA TODA/,
    declarado: /^RMI\b|RENDA MENSAL INICIAL|ALTERACAO DO COEFICIENTE|^REVISAO\b/,
  },
  {
    key: 'servidor',
    grupo: 'Servidor público',
    rotulo: 'Salário, gratificação e progressão',
    re: /GRATIFICACAO (?!NATALINA)|QUINTOS|REAJUSTE (SALARIAL|DE VENCIMENTOS|DE REMUNERACAO|DOS SERVIDORES|DE 28|DE 3,17)|\b28,86 ?%|\b3,17 ?%|DIFERENCAS? (SALARIA|REMUNERATORIA|DE VENCIMENTOS)|PISO (SALARIAL|NACIONAL)|PROGRESSAO (FUNCIONAL|HORIZONTAL|VERTICAL|POR TITUL|ENTRE CLASSES)|SERVIDOR(A|ES|AS)? PUBLIC|ADICIONAL DE (INSALUBRIDADE|PERICULOSIDADE|QUALIFICACAO|TEMPO)/,
    declarado: /GRATIFICACOES|SISTEMA REMUNERATORIO|DATA BASE|SERVIDOR/,
  },
  {
    key: 'licenca_ferias',
    grupo: 'Servidor público',
    rotulo: 'Licença-prêmio e férias em dinheiro',
    re: /LICENCA[ -]PREMIO|FERIAS (NAO GOZADAS|EM PECUNIA|NAO USUFRUIDAS)|ABONO PECUNIARIO|TERCO (CONSTITUCIONAL )?DE FERIAS/,
    declarado: /FERIAS|CONVERSAO EM PECUNIA/,
  },
  {
    key: 'abono_permanencia',
    grupo: 'Servidor público',
    rotulo: 'Abono de permanência',
    re: /ABONO (DE )?PERMANENCIA/,
  },
  {
    key: 'militar',
    grupo: 'Servidor público',
    rotulo: 'Militar (reforma, soldo, promoção)',
    re: /REFORMA (DO |DE )?MILITAR|MILITAR (REFORMADO|TEMPORARIO|INATIVO|DA RESERVA)|\bSOLDO\b|AUXILIO[ -]INVALIDEZ|AJUDA DE CUSTO MILITAR|PROVENTOS D[EO] (GRAU|POSTO)/,
    declarado: /MILITAR/,
  },
  {
    key: 'anistia',
    grupo: 'Servidor público',
    rotulo: 'Anistia política',
    re: /ANISTIA(D[AO]S?)? POLITIC|REPARACAO ECONOMICA/,
  },
  {
    key: 'imposto_doenca',
    grupo: 'Impostos',
    rotulo: 'Isenção de imposto de renda por doença grave',
    re: /ISENCAO D[EO] (IMPOSTO DE RENDA|IMPOSTO SOBRE A RENDA|IRPF|IR)\b|(MOLESTIA|DOENCA) GRAVE/,
  },
  {
    key: 'tributario',
    grupo: 'Impostos',
    rotulo: 'Devolução de imposto e contribuição',
    re: /REPETICAO D[EO] INDEBITO|(RESTITUICAO|DEVOLUCAO|COMPENSACAO) D[EO]S? (INDEBITO|IMPOSTO|TRIBUTO|VALORES RECOLHIDOS|CONTRIBUIC)|IMPOSTO DE RENDA RETIDO|INDEBITO TRIBUTARIO/,
    declarado: /IMPOSTO|\bIRPF\b|\bICMS\b|\bIPI\b|\bPIS\b|COFINS|CONTRIBUICOES|INDEBITO|TRIBUT/,
  },
  {
    key: 'desapropriacao',
    grupo: 'Outros',
    rotulo: 'Desapropriação',
    re: /DESAPROPRIA/,
  },
  {
    key: 'indenizacao',
    grupo: 'Outros',
    rotulo: 'Indenização (dano moral ou material)',
    re: /INDENIZACAO POR DANOS?|DANOS? (MORAIS|MORAL|MATERIAIS|MATERIAL)|RESPONSABILIDADE CIVIL/,
  },
  {
    key: 'saude',
    grupo: 'Outros',
    rotulo: 'Saúde (remédio e tratamento)',
    re: /FORNECIMENTO D[EO] (MEDICAMENTO|TRATAMENTO)|MEDICAMENTOS?\b|TRATAMENTO MEDICO/,
    declarado: /SAUDE|MEDICAMENTO/,
  },
  {
    key: 'trabalhista',
    grupo: 'Outros',
    rotulo: 'Verbas trabalhistas e FGTS',
    re: /VERBAS? (TRABALHISTA|RESCISORIA)|HORAS EXTRAS|\bFGTS\b|VINCULO (DE EMPREGO|EMPREGATICIO)|EQUIPARACAO SALARIAL|ADICIONAL NOTURNO/,
  },
  {
    key: 'contrato',
    grupo: 'Outros',
    rotulo: 'Contrato com o governo',
    re: /CONTRATOS? ADMINISTRATIVO|\bLICITACAO|REEQUILIBRIO ECONOMICO/,
  },
  {
    key: 'educacao',
    grupo: 'Outros',
    rotulo: 'FUNDEF e FUNDEB',
    re: /\bFUNDEF\b|\bFUNDEB\b/,
  },
  {
    key: 'honorarios',
    grupo: 'Outros',
    rotulo: 'Honorários de advogado',
    re: /EXECUCAO (AUTONOMA )?D[EO]S? HONORARIOS/,
    declarado: /^HONORARIOS/,
  },
] as const satisfies readonly AssuntoDoDiario[];

type AssuntoDoDiario = {
  key: string;
  grupo: string;
  rotulo: string;
  /** Como o texto chama o assunto. */
  re: RegExp;
  /** Nomes que só valem na linha em que o tribunal declara o assunto. */
  declarado?: RegExp;
};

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
  /HIPOTESES? DE|CASOS? DE|PARA PEDIDOS DE|ENVOLVAM|TRATANDO DE|TENHAM POR OBJETO|QUESITO|TEMA \d|SUMULA|ART\. ?\d+[^.]{0,20}$|INACUMUL|VEDAD|DESCONT|COMPENSAD|DEDU[ZC]|EXCETO|JUSTIFIQUE/;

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
      for (const d of [classe, ...declarados])
        if (a.re.test(d) || ('declarado' in a && a.declarado.test(d.trim())))
          somar(a.key, PESO_DECLARADO);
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
  // Até três: auxílio-doença, invalidez e auxílio-acidente costumam vir juntos.
  return [...pontos]
    .filter(([, n]) => n >= maior * 0.6)
    .sort((x, y) => y[1] - x[1])
    .slice(0, 3)
    .map(([k]) => k);
}
