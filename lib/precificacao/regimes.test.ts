import { describe, expect, it } from 'vitest';
import { corrigirPorRegime, type EntradaRegimes } from './regimes';

/**
 * Séries do Banco Central (SGS 4390 Selic, 433 IPCA, 7478 IPCA-15/IPCA-E),
 * congeladas como foram baixadas em 03/12/2026. Congeladas de propósito: o
 * teste precisa dar o mesmo resultado amanhã, e o IBGE revisa valores.
 */
// 32 meses
const SELIC: [string, number][] = [
  ['2024-02', 0.8],
  ['2024-03', 0.83],
  ['2024-04', 0.89],
  ['2024-05', 0.83],
  ['2024-06', 0.79],
  ['2024-07', 0.91],
  ['2024-08', 0.87],
  ['2024-09', 0.84],
  ['2024-10', 0.93],
  ['2024-11', 0.79],
  ['2024-12', 0.93],
  ['2025-01', 1.01],
  ['2025-02', 0.99],
  ['2025-03', 0.96],
  ['2025-04', 1.06],
  ['2025-05', 1.14],
  ['2025-06', 1.1],
  ['2025-07', 1.28],
  ['2025-08', 1.16],
  ['2025-09', 1.22],
  ['2025-10', 1.28],
  ['2025-11', 1.05],
  ['2025-12', 1.22],
  ['2026-01', 1.16],
  ['2026-02', 1.0],
  ['2026-03', 1.21],
  ['2026-04', 1.09],
  ['2026-05', 1.07],
  ['2026-06', 1.12],
  ['2026-07', 1.22],
  ['2026-08', 1.09],
  ['2026-09', 1.08],
];
// 32 meses
const IPCA: [string, number][] = [
  ['2024-02', 0.83],
  ['2024-03', 0.16],
  ['2024-04', 0.38],
  ['2024-05', 0.46],
  ['2024-06', 0.21],
  ['2024-07', 0.38],
  ['2024-08', -0.02],
  ['2024-09', 0.44],
  ['2024-10', 0.56],
  ['2024-11', 0.39],
  ['2024-12', 0.52],
  ['2025-01', 0.16],
  ['2025-02', 1.31],
  ['2025-03', 0.56],
  ['2025-04', 0.43],
  ['2025-05', 0.26],
  ['2025-06', 0.24],
  ['2025-07', 0.26],
  ['2025-08', -0.11],
  ['2025-09', 0.48],
  ['2025-10', 0.09],
  ['2025-11', 0.18],
  ['2025-12', 0.33],
  ['2026-01', 0.33],
  ['2026-02', 0.7],
  ['2026-03', 0.88],
  ['2026-04', 0.67],
  ['2026-05', 0.58],
  ['2026-06', 0.16],
  ['2026-07', 0.07],
  ['2026-08', -0.32],
  ['2026-09', 0.82],
];
// 32 meses
const IPCA_E: [string, number][] = [
  ['2024-02', 0.78],
  ['2024-03', 0.36],
  ['2024-04', 0.21],
  ['2024-05', 0.44],
  ['2024-06', 0.39],
  ['2024-07', 0.3],
  ['2024-08', 0.19],
  ['2024-09', 0.13],
  ['2024-10', 0.54],
  ['2024-11', 0.62],
  ['2024-12', 0.34],
  ['2025-01', 0.11],
  ['2025-02', 1.23],
  ['2025-03', 0.64],
  ['2025-04', 0.43],
  ['2025-05', 0.36],
  ['2025-06', 0.26],
  ['2025-07', 0.33],
  ['2025-08', -0.14],
  ['2025-09', 0.48],
  ['2025-10', 0.18],
  ['2025-11', 0.2],
  ['2025-12', 0.25],
  ['2026-01', 0.2],
  ['2026-02', 0.84],
  ['2026-03', 0.44],
  ['2026-04', 0.89],
  ['2026-05', 0.62],
  ['2026-06', 0.41],
  ['2026-07', 0.06],
  ['2026-08', -0.4],
  ['2026-09', 0.7],
];

const mapa = (pares: [string, number][]) => new Map(pares.map(([c, v]) => [`${c}-01`, v]));
const SERIES = { selic: mapa(SELIC), ipca: mapa(IPCA), ipcaE: mapa(IPCA_E) };

/** Distância relativa, em %. */
const dif = (a: number, b: number) => Math.abs(a / b - 1) * 100;

/**
 * Dois casos reais precificados pela Lajedo em 15/09/2026, usados como
 * conferência (não como gabarito: a referência é a norma). Só valores e datas:
 * nome e número do processo ficam no RGT-OS, que é privado.
 */
const ESTADUAL: EntradaRegimes = {
  principal: 18578.16,
  juros: 13387.31,
  correcao: 8240.71,
  dataBase: '2024-02-07',
  competenciaFinal: '2026-09-01',
  esfera: 'estadual',
  tributario: false,
  competenciaInscricao: '2025-08-01',
  loa: 2027,
  justicaTrabalho: false,
  series: SERIES,
};
const ESTADUAL_LAJEDO = 49597.64;

const FEDERAL: EntradaRegimes = {
  principal: 409840.12,
  juros: 15731.94,
  correcao: 0,
  dataBase: '2024-11-01',
  competenciaFinal: '2026-09-01',
  esfera: 'federal',
  tributario: false,
  competenciaInscricao: null,
  loa: 2027,
  justicaTrabalho: false,
  series: SERIES,
};
const FEDERAL_LAJEDO = 506140.11;

function ok(e: EntradaRegimes) {
  const r = corrigirPorRegime(e);
  if (!r.ok) throw new Error(r.erro);
  return r;
}

describe('corrigirPorRegime — conferência com a Lajedo', () => {
  it('estadual: Selic até jul/2025, depois só IPCA (período de graça) — a 0,5% da Lajedo', () => {
    const r = ok(ESTADUAL);
    expect(dif(r.total, ESTADUAL_LAJEDO)).toBeLessThan(0.5);
    expect(r.trechos.map((t) => [t.regime, t.de, t.ate])).toEqual([
      ['selic', '2024-03-01', '2025-07-01'],
      ['ipca_graca', '2025-08-01', '2026-09-01'],
    ]);
  });

  it('federal com data-base no dia 1º: o mês da data-base entra, e o corte é set/2025 — a 0,5% da Lajedo', () => {
    const r = ok(FEDERAL);
    expect(dif(r.total, FEDERAL_LAJEDO)).toBeLessThan(0.5);
    expect(r.trechos.map((t) => [t.regime, t.de, t.ate])).toEqual([
      ['selic', '2024-11-01', '2025-08-01'],
      ['ipca_juros', '2025-09-01', '2026-09-01'],
    ]);
  });

  it('a conta antiga (Selic o tempo todo) ficava 7% a 12% acima: a nova não pode voltar pra perto dela', () => {
    expect(ok(ESTADUAL).total).toBeLessThan(ESTADUAL_LAJEDO * 1.05);
    expect(ok(FEDERAL).total).toBeLessThan(FEDERAL_LAJEDO * 1.05);
  });
});

describe('corrigirPorRegime — regras da norma', () => {
  it('período de graça tira os 2% de juros: com inscrição informada o valor é menor', () => {
    const sem = ok(FEDERAL).total;
    const com = ok({ ...FEDERAL, competenciaInscricao: '2026-01-01' });
    expect(com.total).toBeLessThan(sem);
    expect(com.trechos.map((t) => t.regime)).toEqual(['selic', 'ipca_juros', 'ipca_graca']);
    expect(com.trechos[2]!.de).toBe('2026-01-01');
  });

  it('o corte é ago/2025 para estados e set/2025 para a União', () => {
    const base = { ...ESTADUAL, competenciaInscricao: null };
    const est = ok(base).meses.find((m) => m.competencia === '2025-08-01')!;
    const fed = ok({ ...base, esfera: 'federal' }).meses.find(
      (m) => m.competencia === '2025-08-01',
    )!;
    expect(est.regime).toBe('ipca_juros');
    expect(fed.regime).toBe('selic');
  });

  it('juros de 2% a.a. incidem só sobre o principal, não sobre o total', () => {
    const r = ok({ ...ESTADUAL, competenciaInscricao: null });
    const set = r.meses.find((m) => m.competencia === '2025-09-01')!;
    const anterior = r.meses.find((m) => m.competencia === '2025-08-01')!;
    expect(set.regime).toBe('ipca_juros');
    expect(anterior.regime).toBe('ipca_juros');
    // Se os 2% incidissem sobre o total, o mês teria IPCA + 0,1667%.
    expect(set.taxaPct).toBeLessThan(0.48 + 2 / 12);
    expect(set.taxaPct).toBeGreaterThan(0.48);
  });

  it('se IPCA + juros passa da Selic do mês, vale a Selic', () => {
    const ipcaAlto = new Map(SERIES.ipca);
    ipcaAlto.set('2025-10-01', 5);
    const r = ok({
      ...ESTADUAL,
      competenciaInscricao: null,
      series: { ...SERIES, ipca: ipcaAlto },
    });
    const out = r.meses.find((m) => m.competencia === '2025-10-01')!;
    expect(out.regime).toBe('selic_teto');
    expect(out.taxaPct).toBeCloseTo(1.28, 6);
  });

  it('depois de dezembro do ano da LOA, sem pagamento, os juros voltam', () => {
    const r = ok({ ...ESTADUAL, loa: 2025, competenciaFinal: '2026-03-01' });
    expect(r.meses.find((m) => m.competencia === '2025-12-01')!.regime).toBe('ipca_graca');
    expect(r.meses.find((m) => m.competencia === '2026-01-01')!.regime).toBe('ipca_juros');
  });

  it('tributário corrige só pela Selic, o período inteiro', () => {
    const r = ok({ ...ESTADUAL, tributario: true });
    expect(new Set(r.meses.map((m) => m.regime))).toEqual(new Set(['selic_tributario']));
  });

  it('período de graça antes do corte usa IPCA-E (Res. 303, art. 21-A §5º)', () => {
    const r = ok({ ...ESTADUAL, competenciaInscricao: '2025-01-01' });
    expect(r.meses.find((m) => m.competencia === '2025-03-01')!.regime).toBe('ipca_e_graca');
    expect(r.meses.find((m) => m.competencia === '2025-09-01')!.regime).toBe('ipca_graca');
  });
});

describe('corrigirPorRegime — quando não dá pra calcular', () => {
  it('data-base anterior a jul/2009 avisa em vez de inventar número', () => {
    const r = corrigirPorRegime({ ...ESTADUAL, dataBase: '2009-06-10' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/anterior a jul\/2009/);
  });

  it('falta de índice no meio do período falha e diz qual mês', () => {
    const furada = new Map(SERIES.selic);
    furada.delete('2025-01-01');
    const r = corrigirPorRegime({ ...ESTADUAL, series: { ...SERIES, selic: furada } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/01\/2025/);
  });

  it('competência final antes do primeiro mês de correção devolve o valor do ofício', () => {
    const r = ok({ ...ESTADUAL, competenciaFinal: '2024-02-01' });
    expect(r.total).toBe(40206.18);
    expect(r.meses).toEqual([]);
  });
});

/**
 * Regime antigo (data-base antes de dez/2021). Séries sintéticas e constantes:
 * aqui o que se testa é a REGRA (qual índice, quais juros, simples ou não),
 * não o valor de um caso real — por isso dá pra conferir a conta à mão.
 */
function serieConstante(de: string, ate: string, valor: number): Map<string, number> {
  const m = new Map<string, number>();
  let [a, mes] = [Number(de.slice(0, 4)), Number(de.slice(5, 7))];
  const [aF, mF] = [Number(ate.slice(0, 4)), Number(ate.slice(5, 7))];
  while (a < aF || (a === aF && mes <= mF)) {
    m.set(`${a}-${String(mes).padStart(2, '0')}-01`, valor);
    if (mes === 12) {
      a += 1;
      mes = 1;
    } else {
      mes += 1;
    }
  }
  return m;
}
const ANTIGAS = {
  selic: serieConstante('2009-01', '2026-09', 1.0),
  ipca: serieConstante('2009-01', '2026-09', 0.4),
  ipcaE: serieConstante('2009-01', '2026-09', 0.3),
  tr: serieConstante('2009-01', '2026-09', 0.1),
  poupanca: serieConstante('2012-05', '2026-09', 0.6),
};
const ANTIGO: EntradaRegimes = {
  principal: 100000,
  juros: 10000,
  correcao: 5000,
  dataBase: '2019-01-15',
  competenciaFinal: '2021-11-01',
  esfera: 'estadual',
  tributario: false,
  competenciaInscricao: null,
  loa: null,
  justicaTrabalho: false,
  series: ANTIGAS,
};
const JUROS_POUPANCA = (1.006 / 1.001 - 1) * 100; // 0,6% de poupança menos 0,1% de TR

describe('corrigirPorRegime — regime antigo (antes de dez/2021)', () => {
  it('IPCA-E no principal + juros da poupança SIMPLES; juros e correção do ofício só corrigidos', () => {
    const r = ok(ANTIGO);
    const meses = 34; // fev/2019 a nov/2021
    const fator = 1.003 ** meses;
    const esperado = 100000 * fator * (1 + (JUROS_POUPANCA * meses) / 100) + 15000 * fator;
    expect(r.total).toBeCloseTo(esperado, 1);
    expect(r.trechos.map((t) => t.regime)).toEqual(['ipca_e_juros']);
    expect(r.principalAtualizado).toBeCloseTo(100000 * fator, 1);
  });

  it('juros da poupança = rentabilidade sem a TR', () => {
    const r = ok({ ...ANTIGO, juros: 0, correcao: 0, competenciaFinal: '2019-02-01' });
    expect(r.total).toBeCloseTo(100000 * 1.003 * (1 + JUROS_POUPANCA / 100), 2);
  });

  it('antes de mai/2012 os juros são 0,5% fixos e a poupança não é exigida', () => {
    const semPoupanca = { ...ANTIGAS, poupanca: new Map<string, number>() };
    const r = ok({
      ...ANTIGO,
      juros: 0,
      correcao: 0,
      dataBase: '2010-03-10',
      competenciaFinal: '2010-04-01',
      series: semPoupanca,
    });
    expect(r.total).toBeCloseTo(100000 * 1.003 * 1.005, 2);
  });

  it('em dez/2021 consolida e passa pra Selic sobre o total', () => {
    const r = ok({ ...ANTIGO, competenciaFinal: '2021-12-01' });
    const nov = ok(ANTIGO).total;
    const dez = r.meses.find((m) => m.competencia === '2021-12-01')!;
    expect(dez.regime).toBe('selic');
    expect(r.total).toBeCloseTo(nov * 1.01, 1);
  });

  it('data-base em 2010 (exemplo do Renato) passa pelos três regimes', () => {
    const r = ok({ ...ANTIGO, dataBase: '2010-05-20', competenciaFinal: '2026-09-01' });
    expect(r.trechos.map((t) => t.regime)).toEqual(['ipca_e_juros', 'selic', 'ipca_juros']);
    expect(r.trechos[1]!.de).toBe('2021-12-01');
    expect(r.trechos[2]!.de).toBe('2025-08-01');
  });

  it('Justiça do Trabalho, estado ou município: TR de dez/2009 a mar/2015, IPCA-E fora disso', () => {
    const r = ok({ ...ANTIGO, dataBase: '2009-08-10', justicaTrabalho: true });
    expect(r.trechos.map((t) => [t.regime, t.de, t.ate])).toEqual([
      ['ipca_e_juros', '2009-09-01', '2009-11-01'],
      ['tr_juros', '2009-12-01', '2015-03-01'],
      ['ipca_e_juros', '2015-04-01', '2021-11-01'],
    ]);
  });

  it('Justiça do Trabalho federal continua no IPCA-E', () => {
    const r = ok({ ...ANTIGO, dataBase: '2009-08-10', justicaTrabalho: true, esfera: 'federal' });
    expect(r.trechos.map((t) => t.regime)).toEqual(['ipca_e_juros']);
  });

  it('período de graça antigo: só IPCA-E, sem juros; depois do prazo os juros voltam', () => {
    const r = ok({
      ...ANTIGO,
      dataBase: '2015-06-10',
      competenciaInscricao: '2016-07-01',
      loa: 2017,
    });
    expect(r.trechos.map((t) => [t.regime, t.de, t.ate])).toEqual([
      ['ipca_e_juros', '2015-07-01', '2016-06-01'],
      ['ipca_e_graca', '2016-07-01', '2017-12-01'],
      ['ipca_e_juros', '2018-01-01', '2021-11-01'],
    ]);
    const graca = r.meses.find((m) => m.competencia === '2017-03-01')!;
    expect(graca.taxaPct).toBeCloseTo(0.3, 6); // só a correção
  });

  it('sem a série da poupança depois de mai/2012, falha dizendo o mês', () => {
    const r = corrigirPorRegime({ ...ANTIGO, series: { ...ANTIGAS, poupanca: new Map() } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/poupança.*02\/2019/);
  });

  it('tributário antigo vai pela Selic desde a data-base, sem limite de jul/2009', () => {
    const r = ok({ ...ANTIGO, tributario: true, dataBase: '2009-02-10' });
    expect(new Set(r.meses.map((m) => m.regime))).toEqual(new Set(['selic_tributario']));
  });
});
