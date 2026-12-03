/**
 * A conta de uma operação, do ofício até o líquido, num lugar só.
 *
 * A tela de Precificação e a aba Detalhes mostram os mesmos números (pedido
 * do Renato em 03/12/2026: o valor atualizado tem que aparecer na própria
 * operação, embaixo do valor do ofício). Se cada tela montasse a sua conta,
 * cedo ou tarde as duas discordariam — por isso as duas chamam esta função.
 */

import { hojeEmSaoPaulo } from '@/lib/datas';
import type { Serie } from '@/lib/indices/series';
import { montarCascata } from './cascata';
import { obterCorrecaoPorRegime } from './correcao';
import type { Esfera } from './regimes';
import { rotuloPrevidencia } from './previdencia';
import type { EntradaCascata, ResultadoCascata } from './tipos';

export type OperacaoParaCalculo = {
  numero_processo: string;
  esfera: Esfera | null;
  natureza: string | null;
  loa: number | null;
  data_base: string | null;
  data_expedicao_oficio: string | null;
  indice_correcao: Serie | null;
  atualizar_valores_ate: string | null;
  valor_principal: number | null;
  valor_juros: number | null;
  valor_selic: number | null;
  pss_ativo: boolean | null;
  pss_pct: number | null;
  pss_valor: number | null;
  rra_ativo: boolean | null;
  rra_meses: number | null;
  retencao_honorarios_pct: number | null;
  previdencia_orgao: string | null;
};

/** Colunas que `calcularOperacao` precisa, pra quem monta o select. */
export const COLUNAS_CALCULO = `numero_processo, esfera, natureza, loa, data_base, data_expedicao_oficio, indice_correcao,
  atualizar_valores_ate, valor_principal, valor_juros, valor_selic,
  pss_ativo, pss_pct, pss_valor, rra_ativo, rra_meses, retencao_honorarios_pct, previdencia_orgao`;

export type CalculoOperacao = {
  cascata: ResultadoCascata | null;
  /** O que falta na operação pra conta existir. */
  faltaBase: string[];
  erroFator: string | null;
  dataFinal: string;
  competenciaFinal: string | null;
  truncado: boolean;
  porRegime: boolean;
  /** Principal do ofício corrigido até `competenciaFinal` (null sem conta). */
  principalAtualizado: number | null;
  /** Ressalva da correção, pra quem mostra só o resumo. */
  aviso: string | null;
  /** 'PSS', 'AL Previdência'… */
  rotuloPrevidencia: string;
};

export async function calcularOperacao(op: OperacaoParaCalculo): Promise<CalculoOperacao> {
  const hoje = hojeEmSaoPaulo();
  const dataFinal = op.atualizar_valores_ate ?? hoje;

  // Sem esses dados a conta seria chute. A tela mostra o motivo.
  const faltaBase: string[] = [];
  if (!op.data_base) faltaBase.push('data-base do cálculo');
  if (op.valor_principal === null) faltaBase.push('valor principal');
  if (!op.esfera) faltaBase.push('esfera (federal, estadual ou municipal)');

  let erroFator: string | null = null;
  let competenciaFinal: string | null = null;
  let truncado = false;
  let correcaoPorRegime: EntradaCascata['correcaoPorRegime'] = null;

  if (faltaBase.length === 0) {
    // Justiça do Trabalho: o 5º bloco do número CNJ (NNNNNNN-DD.AAAA.J.TR.OOOO) é 5.
    const justicaTrabalho = op.numero_processo.split('.')[2] === '5';
    const tributario = op.natureza === 'tributaria';
    const r = await obterCorrecaoPorRegime({
      principal: op.valor_principal ?? 0,
      juros: op.valor_juros ?? 0,
      correcao: op.valor_selic ?? 0,
      dataBase: op.data_base!,
      dataFinal,
      esfera: op.esfera!,
      tributario,
      // Começo do período de graça. Sem a data, a conta segue sem ele e a
      // tela avisa (é o lado de valor maior).
      competenciaInscricao: op.data_expedicao_oficio
        ? `${op.data_expedicao_oficio.slice(0, 7)}-01`
        : null,
      loa: op.loa,
      justicaTrabalho,
    });
    if (r.ok) {
      competenciaFinal = r.competenciaFinal;
      truncado = r.truncadoNaUltima;
      correcaoPorRegime = {
        total: r.resultado.total,
        principalAtualizado: r.resultado.principalAtualizado,
        trechos: r.resultado.trechos,
        aviso:
          tributario || op.data_expedicao_oficio
            ? null
            : 'sem a data de expedição do ofício o período de graça não foi aplicado; o valor pode estar acima do real',
      };
    } else {
      erroFator = r.erro;
    }
  }

  const entrada: EntradaCascata = {
    composicao: {
      principal: op.valor_principal ?? 0,
      juros: op.valor_juros ?? 0,
      correcao: op.valor_selic ?? 0,
      dataBase: op.data_base ?? hoje,
      indice: op.indice_correcao ?? 'selic',
    },
    deducoes: {
      // O valor do ofício vence o percentual digitado: documento é mais
      // confiável que memória de quem cadastrou.
      pssValor:
        op.pss_valor ??
        (op.pss_pct !== null && op.valor_principal !== null
          ? Math.round(((op.valor_principal * op.pss_pct) / 100) * 100) / 100
          : null),
      pssIncide: op.pss_ativo ?? false,
      honorariosContratuaisValor: null,
      honorariosContratuaisPct: op.retencao_honorarios_pct,
      cessaoAnterior: null,
      penhora: null,
      compensacaoTributaria: null,
    },
    tributacao: {
      irIncide: op.rra_ativo ?? false,
      rraMeses: op.rra_meses,
    },
    // A conta vai até onde as séries alcançam.
    dataFinal: competenciaFinal ?? dataFinal,
    fatorCorrecao: null,
    correcaoPorRegime,
    rotuloPrevidencia: rotuloPrevidencia(op.previdencia_orgao, op.esfera),
  };

  const cascata = faltaBase.length === 0 ? montarCascata(entrada) : null;

  return {
    cascata,
    faltaBase,
    erroFator,
    dataFinal,
    competenciaFinal,
    truncado,
    porRegime: correcaoPorRegime !== null,
    principalAtualizado: correcaoPorRegime?.principalAtualizado ?? null,
    aviso: correcaoPorRegime?.aviso ?? null,
    rotuloPrevidencia: rotuloPrevidencia(op.previdencia_orgao, op.esfera),
  };
}
