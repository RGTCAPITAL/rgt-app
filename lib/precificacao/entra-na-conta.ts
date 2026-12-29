import { competenciaDe, proximaCompetencia } from '@/lib/indices/fator';
import type { OperacaoParaCalculo } from './calcular-operacao';
import { TR_TRABALHO } from './regimes';

/**
 * O que, na operação, muda o valor que a RGT oferece ao credor. Serve para
 * saber se uma correção de dados derruba o preço: índice de correção, órgão da
 * previdência, espécie e ente aparecem na tela, mas não mudam um centavo.
 *
 * Tem que andar junto com `calcularOperacao` e com a faixa de oferta (LOA,
 * esfera e percentual de aquisição): entra-na-conta.test.ts confere os dois.
 */
export type OperacaoDaConta = Omit<
  OperacaoParaCalculo,
  'indice_correcao' | 'previdencia_orgao' | 'esfera'
> & {
  esfera: string | null;
  percentual_aquisicao: number | null;
};

function oQueEntra(o: OperacaoDaConta): string {
  const tributaria = o.natureza === 'tributaria';
  // No dia 1º o índice do próprio mês entra na conta; nos outros dias, não.
  const mesBase = o.data_base ? competenciaDe(o.data_base) : null;
  const primeiroMes =
    mesBase && o.data_base?.slice(8, 10) !== '01' ? proximaCompetencia(mesBase) : mesBase;
  // Começo do período sem juros: sem a LOA, ou no tributário, não conta. Antes
  // do primeiro mês corrigido, tanto faz quanto antes.
  const semJurosDesde =
    tributaria || !o.loa || !o.data_expedicao_oficio
      ? null
      : [competenciaDe(o.data_expedicao_oficio), primeiroMes ?? ''].sort()[1];
  return JSON.stringify([
    o.valor_principal,
    // Juros e correção do ofício entram sempre somados.
    Math.round(((o.valor_juros ?? 0) + (o.valor_selic ?? 0)) * 100),
    mesBase,
    primeiroMes,
    o.atualizar_valores_ate,
    o.esfera,
    o.loa,
    tributaria,
    semJurosDesde,
    // Justiça do Trabalho muda o índice antigo de estados e municípios.
    o.esfera !== 'federal' &&
      !tributaria &&
      (primeiroMes ?? '') <= TR_TRABALHO.ate &&
      o.numero_processo.split('.')[2] === '5',
    o.pss_ativo ? (o.pss_valor ?? o.pss_pct ?? 0) : null,
    o.rra_ativo ? o.rra_meses : null,
    o.retencao_honorarios_pct ?? 0,
    o.percentual_aquisicao ?? 100,
  ]);
}

/** A conta do preço deu, ou pode dar, outro resultado. */
export function contaMudou(antes: OperacaoDaConta, depois: OperacaoDaConta): boolean {
  return oQueEntra(antes) !== oQueEntra(depois);
}
