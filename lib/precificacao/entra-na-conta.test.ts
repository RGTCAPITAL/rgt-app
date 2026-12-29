import { describe, expect, it } from 'vitest';
import { COLUNAS_CALCULO } from './calcular-operacao';
import { contaMudou, type OperacaoDaConta } from './entra-na-conta';

const base: OperacaoDaConta = {
  numero_processo: '0001234-56.2020.8.02.0001',
  esfera: 'estadual',
  natureza: 'alimentar',
  loa: 2027,
  data_base: '2024-03-15',
  data_expedicao_oficio: '2025-06-10',
  atualizar_valores_ate: null,
  valor_principal: 100_000,
  valor_juros: 20_000,
  valor_selic: null,
  pss_ativo: true,
  pss_pct: 11,
  pss_valor: null,
  rra_ativo: true,
  rra_meses: 60,
  retencao_honorarios_pct: 20,
  percentual_aquisicao: 100,
};
const muda = (depois: Partial<OperacaoDaConta>, antes: Partial<OperacaoDaConta> = {}) =>
  contaMudou({ ...base, ...antes }, { ...base, ...antes, ...depois });

/** Uma troca que muda o preço, para cada coluna que entra na conta. */
const ENTRA: { [K in keyof OperacaoDaConta]: Partial<OperacaoDaConta> } = {
  numero_processo: { numero_processo: '0001234-56.2020.5.19.0001' },
  esfera: { esfera: 'federal' },
  natureza: { natureza: 'tributaria' },
  loa: { loa: 2028 },
  data_base: { data_base: '2024-04-15' },
  data_expedicao_oficio: { data_expedicao_oficio: '2025-07-10' },
  atualizar_valores_ate: { atualizar_valores_ate: '2026-01-31' },
  valor_principal: { valor_principal: 100_000.01 },
  valor_juros: { valor_juros: 2_000 },
  valor_selic: { valor_selic: 1 },
  pss_ativo: { pss_ativo: false },
  pss_pct: { pss_pct: 14 },
  pss_valor: { pss_valor: 5_000 },
  rra_ativo: { rra_ativo: false },
  rra_meses: { rra_meses: 61 },
  retencao_honorarios_pct: { retencao_honorarios_pct: 30 },
  percentual_aquisicao: { percentual_aquisicao: 50 },
};
/** Aparecem na conta, mas são só rótulo. */
const SO_ROTULO = ['indice_correcao', 'previdencia_orgao'];

describe('contaMudou', () => {
  it.each(Object.entries(ENTRA))('%s muda a conta', (coluna, troca) => {
    // A Justiça do Trabalho só tem índice próprio de dez/2009 a mar/2015.
    const antes = coluna === 'numero_processo' ? { data_base: '2014-03-15' } : {};
    expect(muda(troca, antes)).toBe(true);
  });

  it('coluna nova na conta precisa de decisão: muda o preço ou é só rótulo?', () => {
    const daConta = COLUNAS_CALCULO.split(',').map((c) => c.trim());
    expect(daConta.filter((c) => !(c in ENTRA) && !SO_ROTULO.includes(c))).toEqual([]);
  });

  it('não muda: mesmo mês, vazio que vale zero, número de processo da mesma Justiça', () => {
    expect(muda({})).toBe(false);
    expect(muda({ data_base: '2024-03-20' })).toBe(false);
    expect(muda({ data_expedicao_oficio: '2025-06-30' })).toBe(false);
    expect(muda({ valor_selic: 0 })).toBe(false);
    expect(muda({ natureza: 'comum' })).toBe(false);
    expect(muda({ numero_processo: '0009999-56.2020.8.02.0001' })).toBe(false);
  });

  it('não muda: juros que eram Selic, com a mesma soma', () => {
    expect(muda({ valor_juros: 15_000, valor_selic: 5_000 })).toBe(false);
    expect(muda({ valor_juros: 15_000, valor_selic: 5_000.01 })).toBe(true);
  });

  it('não muda: Justiça do Trabalho com data-base depois de mar/2015, ou no tributário', () => {
    const trabalho = { numero_processo: '0001234-56.2020.5.19.0001' };
    expect(muda(trabalho)).toBe(false);
    expect(muda(trabalho, { data_base: '2015-02-28' })).toBe(true);
    expect(muda(trabalho, { data_base: '2015-03-02' })).toBe(false);
    expect(muda(trabalho, { data_base: '2014-03-15', natureza: 'tributaria' })).toBe(false);
  });

  it('não muda: expedição antes do primeiro mês corrigido', () => {
    const antes = { data_expedicao_oficio: '2023-05-10' };
    expect(muda({ data_expedicao_oficio: '2024-02-10' }, antes)).toBe(false);
    expect(muda({ data_expedicao_oficio: '2024-04-10' }, antes)).toBe(false);
    expect(muda({ data_expedicao_oficio: '2024-05-10' }, antes)).toBe(true);
    expect(muda({ data_expedicao_oficio: null }, antes)).toBe(true);
  });

  it('dia 1º conta diferente: o índice do próprio mês entra', () => {
    expect(muda({ data_base: '2024-03-01' })).toBe(true);
  });

  it('desligado não conta: percentual de previdência, meses e expedição sem LOA', () => {
    expect(muda({ pss_pct: 14 }, { pss_ativo: false })).toBe(false);
    expect(muda({ rra_meses: 3 }, { rra_ativo: false })).toBe(false);
    expect(muda({ data_expedicao_oficio: '2020-01-01' }, { loa: null })).toBe(false);
    expect(muda({ data_expedicao_oficio: '2020-01-01' }, { natureza: 'tributaria' })).toBe(false);
  });

  it('federal não olha a Justiça do Trabalho', () => {
    expect(muda({ numero_processo: '0001234-56.2020.5.19.0001' }, { esfera: 'federal' })).toBe(
      false,
    );
  });
});
