import type { Publicacao } from '@/lib/djen/types';
import { limparTexto, VALOR_MINIMO, VALOR_PEQUENO } from './freios';

/**
 * A olhada grátis: antes de gastar com a IA, lê o texto do Diário com regra
 * simples e diz em que ordem vale ler. Não muda a decisão de nenhum processo:
 * a regra erra, e quem decide é a IA.
 *
 * Por quê (18/12/2026): a nota do Banco punha na frente sentença recém-saída
 * com o texto padrão "após, expeça-se precatório ou RPV". Medido nos 37
 * processos já lidos: 18 eram de Juizado Especial e nenhum deu "vale ligar";
 * 3 mostravam valor acima do mínimo e 2 deram.
 *
 *   1 = pronto: o texto mostra valor acima do mínimo
 *   2 = maduro: já está na fase de cobrar, mas sem valor no texto
 *   3 = cru: Juizado Especial, só valor baixo, ou ainda na fase de sentença
 *
 * Dois crus não gastam leitura (teste de 18/12/2026 com 30 processos: 22 das
 * 28 leituras foram neles): quem já foi pago e quem ainda não tem a conta
 * aprovada. Os dois exigem prova no texto; sem prova, o processo segue normal.
 * O que espera a conta é olhado de novo a cada 3 dias e entra quando ela sair.
 */
export type Nivel = 1 | 2 | 3;
export type Olhada = { nivel: Nivel; motivo: string };

type Pub = {
  classe: Pick<Publicacao['classe'], 'nome'>;
  texto: string;
  dataDisponibilizacao?: string;
};

const normal = (s: string | null | undefined) =>
  limparTexto(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    // O ponto de "art. 924" não acaba a frase: as regras param no ponto.
    .replace(/\b(ARTS?|INC|N|FLS?|DRA?)\. /g, '$1 ');

/** A causa no Juizado tem teto de 60 salários mínimos: quase sempre vira RPV. */
const RE_JUIZADO = /JUIZADO ESPECIAL|RECURSO INOMINADO/;
const RE_CLASSE_COBRANCA =
  /^PRECATORIO|CUMPRIMENTO (PROVISORIO )?DE SENTENCA|EXECUCAO CONTRA A FAZENDA/;
const RE_CALCULO_APROVADO =
  /HOMOLOG(O|A|OU|ADOS?|ADAS?|OU-SE|ANDO)\b[^.]{0,120}\b(CALCULOS?|CONTAS?)\b|\b(CALCULOS?|CONTAS?)\b[^.]{0,60}HOMOLOGAD|(IMPOE-SE A( SUA)? HOMOLOGACAO|DECIDO: HOMOLOGAR)\b[^.]{0,120}\b(CALCULOS?|CONTAS?)\b/g;
const RE_REQUISICAO_FEITA =
  /\b(PRECATORIO|REQUISITORIO|REQUISICAO DE PAGAMENTO)\b[^.]{0,60}\b(EXPEDID|TRANSMITID|CADASTRAD|AUTUAD|INSCRIT)|CIENCIA DA EXPEDICAO DO OFICIO (PRECATORIO|REQUISITORIO)/g;

/**
 * O despacho que explica os próximos passos usa as mesmas palavras de quem já
 * chegou lá: "não havendo impugnação, homologo os cálculos", "o precatório a
 * ser expedido". Na mesma frase, uma destas palavras diz que ainda é futuro.
 */
const RE_CONDICAO =
  /\b(NAO HAVENDO|HAVENDO|EM CASO D[EO]|NO CASO D[EO]|CASO (NAO |O |A |HAJA|SEJA|VENHA|QUEIRA)|SEM IMPUGNACAO:|NA INEXISTENCIA|DE-SE VISTA|SE HOUVER|SE NAO HOUVER|FICAM|FICARAO|FICA DESDE|DESDE JA|RESTANDO|APOS A (HOMOLOGACAO|EXPEDICAO|ELABORACAO))\b/;
const RE_AINDA_NAO = /\b(A SER(EM)?|SERA|SERAO|DEVERA|DEVERAO|NAO)\b/;

/** O texto diz que aconteceu, não que vai acontecer se algo ocorrer antes. */
function aconteceu(texto: string, re: RegExp): boolean {
  for (const m of texto.matchAll(re)) {
    const antes = texto.slice(Math.max(0, m.index - 220), m.index);
    const frase = antes.slice(Math.max(antes.lastIndexOf('. '), antes.lastIndexOf('; ')) + 1);
    // "ficam as partes intimadas do teor do ofício expedido" é aviso, não condição.
    const condicao = /FICAM? (AS PARTES |A PARTE \w+ )?(CIENTES?|INTIMAD)/.test(frase)
      ? false
      : RE_CONDICAO.test(frase);
    if (!condicao && !RE_AINDA_NAO.test(m[0])) return true;
  }
  return false;
}

/** Aviso padrão da Justiça Federal de que o dinheiro da requisição caiu na conta. */
const RE_DEPOSITO_FEITO = /CIENCIA QUANTO AO DEPOSITO DA REQUISICAO DE PAGAMENTO EXPEDIDA/;
/** Encerrou a cobrança inteira, não só uma parte dela (a obrigação de fazer, os honorários). */
const RE_ENCERROU =
  /JULGO EXTINT[AO] (A |O )?(PRESENTE )?(EXECUCAO|CUMPRIMENTO DE SENTENCA|FASE DE CUMPRIMENTO DE SENTENCA)\b([^.]{0,200})/g;
const RE_SO_PARTE = /OBRIGACAO DE FAZER|HONORARIOS|EM RELACAO|QUANTO A|PARCIAL/;
/** O artigo do encerramento porque a dívida foi paga. */
const RE_PORQUE_PAGOU = /\b924\b[^.]{0,20}\bII\b|\bII\b[^.]{0,20}\b924\b|SATISFACAO DA OBRIGACAO/;
/** Precatório que saiu de verdade. "RPV/precatório" não diz qual dos dois. */
const RE_PRECATORIO_SAIU =
  /(?<!RPVS?\/|RPV OU |E\/OU )\bPRECATORIOS?(\(S\))?(?!\/RPV| OU RPV| E\/OU)[^./]{0,60}\b(EXPEDID|TRANSMITID|CADASTRAD|AUTUAD|INSCRIT|MIGRAD)/g;

/** O credor já recebeu, com prova no texto. O encerramento só vale se for a última notícia. */
function foiPago(
  textos: readonly string[],
  ultimos: readonly string[],
  classes: readonly string[],
  valorAlto: boolean,
): boolean {
  const encerrou = ultimos.some((t) =>
    [...t.matchAll(RE_ENCERROU)].some((m) => {
      const antes = t.slice(Math.max(0, m.index - 400), m.index);
      const frase = antes.slice(antes.lastIndexOf('. ') + 1);
      return (
        !RE_SO_PARTE.test(m[4]) &&
        !/\b(APOS|EFETUADO|COMPROVADO|HAVENDO|CASO|QUANDO|(?<!-)SE)\b/.test(frase) &&
        RE_PORQUE_PAGOU.test(`${antes} ${m[0]}`)
      );
    }),
  );
  if (encerrou) return true;
  // O aviso de depósito é igual para a RPV do advogado: com precatório ou valor
  // alto no processo, o do credor pode estar esperando ainda.
  return (
    textos.some((t) => RE_DEPOSITO_FEITO.test(t)) &&
    !valorAlto &&
    !classes.some((c) => /^PRECATORIO/.test(c)) &&
    !textos.some((t) => aconteceu(t, RE_PRECATORIO_SAIU))
  );
}

/** A última publicação mostra que a conta ainda vai ser feita ou discutida. */
const RE_FALTA_CONTA = [
  /HOMOLOGO\b[^.]{0,120}\b(ACORDO|TRANSACAO|AUTOCOMPOSICAO)\b/,
  /\bJULGO (PARCIALMENTE )?PROCEDENTES?\b/,
  /\b(APRESENTAR|APRESENTE|ELABORE|ELABORAR|JUNTAR|JUNTE)\b[^.]{0,100}\b(CALCULOS?|PLANILHA|MEMORIA)\b/,
  /\b(IMPUGNAR|IMPUGNACAO)\b[^.]{0,120}\b535\b|\b535\b[^.]{0,120}\b(IMPUGNAR|IMPUGNACAO)\b/,
  /\b(INTIME-SE|OFICIE-SE)\b[^.]{0,120}\b(IMPLANTACAO|IMPLANTAR|IMPLANTE)\b/,
];

/** As publicações do dia mais recente. Sem data (teste), todas. */
function doUltimoDia<T extends Pub>(pubs: readonly T[]): T[] {
  const dia = pubs.reduce(
    (d, p) => ((p.dataDisponibilizacao ?? '') > d ? p.dataDisponibilizacao! : d),
    '',
  );
  return pubs.filter((p) => (p.dataDisponibilizacao ?? '') === dia);
}

/** Motivos dos que não gastam leitura. Vão no motivo guardado, como as fases. */
const JA_PAGO = 'já pago ou encerrado';
const SEM_CONTA = 'a conta ainda não foi aprovada';
export const jaPago = (o: Pick<Olhada, 'motivo'>) => o.motivo.includes(JA_PAGO);
export const esperaConta = (o: Pick<Olhada, 'motivo'>) => o.motivo.includes(SEM_CONTA);

const RE_REAIS = /R\$ ?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}))?/g;
/** Valor que não é o crédito: vem logo depois de uma destas palavras. */
const RE_NAO_E_CREDITO = /(CAUSA|MULTA|CUSTAS|TETO|LIMITE|ASTREINTES|DANOS? MORA(L|IS))[^$]{0,40}$/;

/** O maior valor em reais que pode ser o crédito, ou 0. */
export function maiorValor(textoNormal: string): number {
  let maior = 0;
  for (const m of textoNormal.matchAll(RE_REAIS)) {
    if (RE_NAO_E_CREDITO.test(textoNormal.slice(Math.max(0, m.index - 60), m.index))) continue;
    const v = Number(m[1].replace(/\./g, '')) + Number(m[2] ?? 0) / 100;
    if (v > maior) maior = v;
  }
  return maior;
}

/** O texto ou a classe mostram que o precatório já foi pedido ao tribunal. */
export function jaRequisitado(pubs: readonly Pub[]): boolean {
  return pubs.some(
    (p) =>
      /^PRECATORIO/.test(normal(p.classe.nome)) || aconteceu(normal(p.texto), RE_REQUISICAO_FEITA),
  );
}

/** Em que pé está, do mais adiantado ao mais cru. O texto vai no motivo guardado. */
export const FASES_DA_OLHADA = {
  precatorio: 'requisição já feita',
  calculo: 'cálculo aprovado',
  cobranca: 'já está na fase de cobrança',
  sentenca: 'ainda na fase de sentença',
} as const;
export type Fase = keyof typeof FASES_DA_OLHADA;

export function faseDoTexto(pubs: readonly Pub[]): Fase {
  if (jaRequisitado(pubs)) return 'precatorio';
  if (pubs.some((p) => aconteceu(normal(p.texto), RE_CALCULO_APROVADO))) return 'calculo';
  if (pubs.some((p) => RE_CLASSE_COBRANCA.test(normal(p.classe.nome)))) return 'cobranca';
  return 'sentenca';
}

const reais = (v: number) => `R$ ${Math.round(v).toLocaleString('pt-BR')}`;

export function olhar(pubs: readonly Pub[], deAlagoas: boolean): Olhada {
  if (pubs.length === 0) return { nivel: 3, motivo: 'sem publicação no Diário' };
  const classes = pubs.map((p) => normal(p.classe.nome));
  const textos = pubs.map((p) => normal(p.texto));
  const texto = textos.join(' \n ');
  const minimo = deAlagoas ? VALOR_MINIMO.estadual : VALOR_MINIMO.federal;
  const juizado = classes.some((c) => RE_JUIZADO.test(c));
  const valor = maiorValor(texto);
  const fase = faseDoTexto(pubs);
  const ultimos = doUltimoDia(pubs).map((p) => normal(p.texto));

  if (foiPago(textos, ultimos, classes, valor >= minimo)) return { nivel: 3, motivo: JA_PAGO };
  if (valor >= minimo) {
    // No Juizado o valor alto pode ser o acumulado do processo inteiro: lê depois.
    return juizado
      ? { nivel: 2, motivo: `Juizado Especial, mas cita ${reais(valor)}` }
      : { nivel: 1, motivo: `cita ${reais(valor)}` };
  }
  if (
    (fase === 'cobranca' || fase === 'sentenca') &&
    ultimos.some((t) => RE_FALTA_CONTA.some((re) => re.test(t)))
  )
    return { nivel: 3, motivo: SEM_CONTA };
  // O teto do Juizado passa do mínimo de Alagoas (R$ 70 mil), então lá não pesa.
  if (juizado && !deAlagoas) return { nivel: 3, motivo: 'Juizado Especial: causa de valor baixo' };
  // De Alagoas, o valor médio ainda interessa (a gestão decide). Federal nessa
  // faixa é RPV (até 60 salários mínimos).
  if (deAlagoas && valor > VALOR_PEQUENO) return { nivel: 2, motivo: `cita ${reais(valor)}` };
  // Abaixo de R$ 1 mil é custa ou parcela, não o crédito.
  if (valor >= 1_000) return { nivel: 3, motivo: `maior valor citado é ${reais(valor)}` };
  if (classes.some((c) => RE_CLASSE_COBRANCA.test(c)))
    return { nivel: 2, motivo: 'já está na fase de cobrança' };
  if (fase === 'calculo' || fase === 'precatorio')
    return { nivel: 2, motivo: FASES_DA_OLHADA[fase] };
  return { nivel: 3, motivo: 'ainda na fase de sentença' };
}
