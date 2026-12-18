import type { Publicacao } from '@/lib/djen/types';
import { limparTexto, VALOR_MINIMO, VALOR_PEQUENO } from './freios';

/**
 * A olhada grátis: antes de gastar com a IA, lê o texto do Diário com regra
 * simples e diz em que ordem vale ler. Só ordena, nunca descarta: a regra
 * erra, e quem decide é a IA.
 *
 * Por quê (18/12/2026): a nota do Banco punha na frente sentença recém-saída
 * com o texto padrão "após, expeça-se precatório ou RPV". Medido nos 37
 * processos já lidos: 18 eram de Juizado Especial e nenhum deu "vale ligar";
 * 3 mostravam valor acima do mínimo e 2 deram.
 *
 *   1 = pronto: o texto mostra valor acima do mínimo
 *   2 = maduro: já está na fase de cobrar, mas sem valor no texto
 *   3 = cru: Juizado Especial, só valor baixo, ou ainda na fase de sentença
 */
export type Nivel = 1 | 2 | 3;
export type Olhada = { nivel: Nivel; motivo: string };

type Pub = { classe: Pick<Publicacao['classe'], 'nome'>; texto: string };

const normal = (s: string | null | undefined) =>
  limparTexto(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();

/** A causa no Juizado tem teto de 60 salários mínimos: quase sempre vira RPV. */
const RE_JUIZADO = /JUIZADO ESPECIAL|RECURSO INOMINADO/;
const RE_CLASSE_COBRANCA =
  /^PRECATORIO|CUMPRIMENTO (PROVISORIO )?DE SENTENCA|EXECUCAO CONTRA A FAZENDA/;
const RE_CALCULO_APROVADO =
  /HOMOLOG(O|A|ADOS?|ADAS?|OU-SE|ANDO)\b[^.]{0,120}\b(CALCULOS?|CONTAS?)\b|\b(CALCULOS?|CONTAS?)\b[^.]{0,60}HOMOLOGAD/;
const RE_REQUISICAO_FEITA =
  /\b(PRECATORIO|REQUISITORIO|REQUISICAO DE PAGAMENTO)\b[^.]{0,60}\b(EXPEDID|TRANSMITID|CADASTRAD|AUTUAD|INSCRIT)/;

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
    (p) => /^PRECATORIO/.test(normal(p.classe.nome)) || RE_REQUISICAO_FEITA.test(normal(p.texto)),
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
  if (pubs.some((p) => RE_CALCULO_APROVADO.test(normal(p.texto)))) return 'calculo';
  if (pubs.some((p) => RE_CLASSE_COBRANCA.test(normal(p.classe.nome)))) return 'cobranca';
  return 'sentenca';
}

const reais = (v: number) => `R$ ${Math.round(v).toLocaleString('pt-BR')}`;

export function olhar(pubs: readonly Pub[], deAlagoas: boolean): Olhada {
  if (pubs.length === 0) return { nivel: 3, motivo: 'sem publicação no Diário' };
  const classes = pubs.map((p) => normal(p.classe.nome));
  const texto = pubs.map((p) => normal(p.texto)).join(' \n ');
  const minimo = deAlagoas ? VALOR_MINIMO.estadual : VALOR_MINIMO.federal;
  const juizado = classes.some((c) => RE_JUIZADO.test(c));
  const valor = maiorValor(texto);

  if (valor >= minimo) {
    // No Juizado o valor alto pode ser o acumulado do processo inteiro: lê depois.
    return juizado
      ? { nivel: 2, motivo: `Juizado Especial, mas cita ${reais(valor)}` }
      : { nivel: 1, motivo: `cita ${reais(valor)}` };
  }
  // O teto do Juizado passa do mínimo de Alagoas (R$ 70 mil), então lá não pesa.
  if (juizado && !deAlagoas) return { nivel: 3, motivo: 'Juizado Especial: causa de valor baixo' };
  // De Alagoas, o valor médio ainda interessa (a gestão decide). Federal nessa
  // faixa é RPV (até 60 salários mínimos).
  if (deAlagoas && valor > VALOR_PEQUENO) return { nivel: 2, motivo: `cita ${reais(valor)}` };
  // Abaixo de R$ 1 mil é custa ou parcela, não o crédito.
  if (valor >= 1_000) return { nivel: 3, motivo: `maior valor citado é ${reais(valor)}` };
  if (classes.some((c) => RE_CLASSE_COBRANCA.test(c)))
    return { nivel: 2, motivo: 'já está na fase de cobrança' };
  if (RE_CALCULO_APROVADO.test(texto)) return { nivel: 2, motivo: 'cálculo aprovado' };
  if (RE_REQUISICAO_FEITA.test(texto)) return { nivel: 2, motivo: 'requisição já feita' };
  return { nivel: 3, motivo: 'ainda na fase de sentença' };
}
