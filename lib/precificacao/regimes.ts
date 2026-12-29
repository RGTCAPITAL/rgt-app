/**
 * Correção do precatório mês a mês, pelo regime que vale em cada mês.
 *
 * Até dez/2026 a plataforma multiplicava o crédito inteiro por um índice só
 * (o que o ofício mandava), da data-base até hoje. Conferido contra dois casos
 * reais precificados pela Lajedo, isso superestimou o crédito em 7% e 12%:
 * desde a EC 136/2025 o índice muda no meio do caminho, e no período de graça
 * não correm juros.
 *
 * As regras abaixo são literais de três fontes, lidas no texto oficial:
 *
 *  - Manual de Cálculos da Justiça Federal (jul/2026), item 4.2.2, e Res. CNJ
 *    303, art. 21-A: até nov/2021, IPCA-E (TR na Justiça do Trabalho estadual
 *    e municipal entre dez/2009 e mar/2015) + juros de mora simples sobre o
 *    principal corrigido — 0,5% a.m. até abr/2012, juros da poupança depois.
 *
 *  - Resolução CNJ 303/2019, arts. 21, 21-A e 22 (redação das Res. 448/2022 e
 *    482/2022): de dez/2021 até o corte, Selic "acumulada mensalmente" sobre o
 *    valor consolidado (principal + juros). No período de graça do art. 100
 *    §5º da CF, só correção monetária pelo IPCA-E (art. 21-A §5º).
 *
 *  - Provimento CNJ 207/2025, arts. 2º a 4º: a partir de ago/2025 (estados,
 *    DF, municípios) ou set/2025 (União), IPCA sobre principal + juros
 *    somados, mais juros de 2% a.a. calculados mês a mês só sobre o principal.
 *    Se IPCA + juros passar da Selic do mês, vale a Selic. No período de graça,
 *    só o IPCA. Tributário: sempre Selic.
 *
 * Detalhe completo, com os casos de conferência: RGT-OS,
 * knowledge/regra-correcao-precatorio-2026-12-03.md.
 *
 * Três escolhas que o texto não fecha, tomadas porque bateram com a Lajedo
 * (diferença de 0,04% a 0,08% nos dois casos):
 *  1. A Selic é encadeada (composta) mês a mês.
 *  2. A correção começa no mês SEGUINTE à data-base, como já fazia
 *     `calcularFator` (o valor do ofício já está expresso naquele mês) —
 *     exceto quando a data-base cai no dia 1º: aí o valor está no começo do
 *     mês e o índice daquele mês ainda não correu, então ele entra.
 *  3. A base dos 2% é o principal do ofício corrigido por tudo que correu
 *     desde a data-base.
 *
 * Função pura: sem banco, sem relógio. Quem chama carrega as séries.
 */

import { competenciaDe, competenciasEntre, proximaCompetencia } from '@/lib/indices/fator';

export type Esfera = 'federal' | 'estadual' | 'municipal';

/** Variação mensal em %, por competência ('2025-08-01' → 0,26). */
export type SerieMensal = ReadonlyMap<string, number>;

export type EntradaRegimes = {
  /** Componentes do crédito na data-base, como o ofício entrega. */
  principal: number;
  juros: number;
  /** Correção que o tribunal já aplicou até a data-base. */
  correcao: number;
  dataBase: string;
  /** Última competência a corrigir (ISO, dia 1). Quem chama já limita à série publicada. */
  competenciaFinal: string;
  esfera: Esfera;
  tributario: boolean;
  /**
   * Mês em que o precatório foi inscrito (expedição/apresentação). Começa aí o
   * período de graça. `null` = não informado: a conta corre como se não
   * houvesse período de graça, que é o lado de valor MAIOR — por isso a tela
   * avisa quando falta.
   */
  competenciaInscricao: string | null;
  /** Ano da LOA. O período de graça vai até dezembro dele. */
  loa: number | null;
  /**
   * Precatório expedido pela Justiça do Trabalho. Só muda a conta de estados e
   * municípios antes de dez/2021: TR de dez/2009 a mar/2015 (Res. 303, art. 21-A §3º).
   */
  justicaTrabalho: boolean;
  series: {
    selic: SerieMensal;
    ipca: SerieMensal;
    ipcaE: SerieMensal;
    /** Só exigidas quando a data-base é anterior a dez/2021. */
    tr?: SerieMensal;
    /** Rentabilidade da poupança (TR + juros), SGS 196. */
    poupanca?: SerieMensal;
  };
};

export type Regime =
  | 'ipca_e_juros' // Res. 303 + Lei 11.960: IPCA-E + juros de mora simples (até nov/2021)
  | 'tr_juros' // idem, TR na Justiça do Trabalho estadual/municipal (dez/2009–mar/2015)
  | 'tr_graca' // período de graça no trecho da TR
  | 'selic' // Res. 303, regime da EC 113
  | 'ipca_e_graca' // Res. 303, período de graça antes do corte
  | 'ipca_juros' // Prov. 207, IPCA + 2% a.a.
  | 'ipca_graca' // Prov. 207, período de graça: só IPCA
  | 'selic_teto' // Prov. 207, IPCA + juros passou da Selic do mês
  | 'selic_tributario'; // Prov. 207, art. 4º

export type MesCorrigido = {
  competencia: string;
  regime: Regime;
  /** Quanto o crédito cresceu no mês, em reais. */
  valor: number;
  /** Crescimento do mês sobre o total do mês anterior, em %. */
  taxaPct: number;
};

export type TrechoRegime = {
  regime: Regime;
  de: string;
  ate: string;
  meses: number;
  valor: number;
};

export type ResultadoRegimes =
  | {
      ok: true;
      total: number;
      /** Principal do ofício corrigido (base dos 2% e do imposto). */
      principalAtualizado: number;
      meses: MesCorrigido[];
      /** Meses consecutivos do mesmo regime, prontos pra virar linha na tela. */
      trechos: TrechoRegime[];
    }
  | { ok: false; erro: string };

/** Primeiro mês do regime da EC 136, por esfera (Prov. 207, art. 2º §1º e art. 3º §2º). */
export function competenciaCorte(esfera: Esfera): string {
  return esfera === 'federal' ? '2025-09-01' : '2025-08-01';
}

/** A partir daqui, Selic (EC 113/2021). Antes, IPCA-E + juros de mora. */
const INICIO_REGIME_SELIC = '2021-12-01';
/**
 * Antes de jul/2009 os juros e índices mudam de novo (1% a.m., UFIR…). Ainda
 * não calculado: a tela pede conferência à mão.
 */
const INICIO_REGIME_ANTIGO = '2009-07-01';
/** Juros da poupança no lugar dos 0,5% fixos (Lei 12.703/2012). */
const INICIO_JUROS_POUPANCA = '2012-05-01';
/** TR na Justiça do Trabalho, estados e municípios (Res. 303, art. 21-A §3º). */
export const TR_TRABALHO = { de: '2009-12-01', ate: '2015-03-01' } as const;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function emGraca(competencia: string, inscricao: string | null, loa: number | null): boolean {
  if (!inscricao || !loa) return false;
  return competencia >= inscricao && competencia <= `${loa}-12-01`;
}

export function corrigirPorRegime(e: EntradaRegimes): ResultadoRegimes {
  const compBase = competenciaDe(e.dataBase);
  if (!e.tributario && compBase < INICIO_REGIME_ANTIGO) {
    return {
      ok: false,
      erro: 'Data-base anterior a jul/2009: a correção desse período (UFIR, juros de 1% a.m.…) ainda não é calculada pela plataforma. Confira à mão.',
    };
  }

  const inicio = e.dataBase.slice(8, 10) === '01' ? compBase : proximaCompetencia(compBase);
  if (e.competenciaFinal < inicio) {
    return {
      ok: true,
      total: round2(e.principal + e.juros + e.correcao),
      principalAtualizado: e.principal,
      meses: [],
      trechos: [],
    };
  }

  const corte = competenciaCorte(e.esfera);
  let total = e.principal + e.juros + e.correcao;
  let principal = e.principal;
  const meses: MesCorrigido[] = [];
  const competencias = competenciasEntre(inicio, e.competenciaFinal);

  // ---- Regime antigo: da data-base até nov/2021 (não tributário) ----
  //
  // Manual de Cálculos da JF (item 4.2.2) e Res. 303, art. 21-A. O principal
  // é corrigido pelo índice e ganha juros de mora SIMPLES: a taxa de cada mês
  // se soma às anteriores e incide sobre o principal corrigido. Os juros e a
  // correção que já vieram no ofício só são corrigidos, sem juros sobre eles.
  // Em dez/2021 tudo é consolidado e a Selic passa a incidir sobre o total.
  const antigos = e.tributario ? [] : competencias.filter((c) => c < INICIO_REGIME_SELIC);
  if (antigos.length > 0) {
    let principalCorr = e.principal;
    let acessoriosCorr = e.juros + e.correcao;
    let jurosPct = 0;

    for (const c of antigos) {
      const usaTr =
        e.justicaTrabalho && e.esfera !== 'federal' && c >= TR_TRABALHO.de && c <= TR_TRABALHO.ate;
      const indice = usaTr ? e.series.tr?.get(c) : e.series.ipcaE.get(c);
      if (indice === undefined) return faltaSerie(usaTr ? 'TR' : 'IPCA-E', c);

      // Período de graça: só correção, sem juros (Súmula Vinculante 17; Res. 303, art. 21-A §5º).
      const graca = emGraca(c, e.competenciaInscricao, e.loa);
      let jurosMes = 0;
      if (!graca) {
        if (c < INICIO_JUROS_POUPANCA) {
          jurosMes = 0.5;
        } else {
          // Juros da poupança = rentabilidade da poupança sem a TR.
          const poup = e.series.poupanca?.get(c);
          const tr = e.series.tr?.get(c);
          if (poup === undefined) return faltaSerie('poupança', c);
          if (tr === undefined) return faltaSerie('TR', c);
          jurosMes = ((1 + poup / 100) / (1 + tr / 100) - 1) * 100;
        }
      }

      principalCorr *= 1 + indice / 100;
      acessoriosCorr *= 1 + indice / 100;
      jurosPct += jurosMes;

      const novoTotal = principalCorr * (1 + jurosPct / 100) + acessoriosCorr;
      const crescimento = novoTotal - total;
      const regime: Regime = usaTr
        ? graca
          ? 'tr_graca'
          : 'tr_juros'
        : graca
          ? 'ipca_e_graca'
          : 'ipca_e_juros';
      meses.push({
        competencia: c,
        regime,
        valor: round2(crescimento),
        taxaPct: total > 0 ? (crescimento / total) * 100 : 0,
      });
      total = novoTotal;
    }
    principal = principalCorr;
  }

  for (const c of competencias.slice(antigos.length)) {
    const selic = e.series.selic.get(c);
    if (selic === undefined) return faltaSerie('Selic', c);

    let regime: Regime;
    let crescimento: number;

    if (e.tributario) {
      regime = 'selic_tributario';
      crescimento = total * (selic / 100);
    } else if (c < corte) {
      if (emGraca(c, e.competenciaInscricao, e.loa)) {
        const ipcaE = e.series.ipcaE.get(c);
        if (ipcaE === undefined) return faltaSerie('IPCA-E', c);
        regime = 'ipca_e_graca';
        crescimento = total * (ipcaE / 100);
      } else {
        regime = 'selic';
        crescimento = total * (selic / 100);
      }
    } else {
      const ipca = e.series.ipca.get(c);
      if (ipca === undefined) return faltaSerie('IPCA', c);
      const graca = emGraca(c, e.competenciaInscricao, e.loa);
      const correcaoMes = total * (ipca / 100);
      const jurosMes = graca ? 0 : principal * (0.02 / 12);
      const proposto = correcaoMes + jurosMes;

      if (proposto > total * (selic / 100)) {
        regime = 'selic_teto';
        // União: "aplica-se essa última exclusivamente sobre o principal"
        // (Prov. 207, art. 2º, III). Demais entes: Selic "em substituição".
        crescimento = e.esfera === 'federal' ? principal * (selic / 100) : total * (selic / 100);
      } else {
        regime = graca ? 'ipca_graca' : 'ipca_juros';
        crescimento = proposto;
      }
    }

    const taxa = total > 0 ? crescimento / total : 0;
    principal *= 1 + taxa;
    total += crescimento;
    meses.push({ competencia: c, regime, valor: round2(crescimento), taxaPct: taxa * 100 });
  }

  return {
    ok: true,
    total: round2(total),
    principalAtualizado: round2(principal),
    meses,
    trechos: agruparTrechos(meses),
  };
}

function faltaSerie(nome: string, competencia: string): ResultadoRegimes {
  return {
    ok: false,
    erro: `Falta o índice ${nome} de ${competencia.slice(5, 7)}/${competencia.slice(0, 4)}. Sincronize os índices antes de precificar.`,
  };
}

function agruparTrechos(meses: MesCorrigido[]): TrechoRegime[] {
  const out: TrechoRegime[] = [];
  for (const m of meses) {
    const ultimo = out[out.length - 1];
    if (ultimo && ultimo.regime === m.regime) {
      ultimo.ate = m.competencia;
      ultimo.meses += 1;
      ultimo.valor += m.valor;
    } else {
      out.push({
        regime: m.regime,
        de: m.competencia,
        ate: m.competencia,
        meses: 1,
        valor: m.valor,
      });
    }
  }
  return out.map((t) => ({ ...t, valor: round2(t.valor) }));
}
