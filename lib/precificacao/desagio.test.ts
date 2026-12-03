import { describe, expect, it } from 'vitest';
import {
  avaliarProposta,
  fatorVigente,
  fmtPercentual,
  fmtVigencia,
  precoPeloFator,
  sugerirPreco,
  type FatorLoa,
} from './desagio';

/**
 * O cenário destes testes é o que o Renato descreveu no áudio de 2026-10-20:
 * LOA 26 pagando 55% em outubro e 65% em novembro.
 */
const OUT: FatorLoa = {
  id: 'f-out',
  loaAno: 2026,
  percentual: 55,
  base: 'liquido',
  vigenteDesde: '2026-10-01',
  observacao: null,
  esfera: null,
  ofertaMinPct: null,
  ofertaMaxPct: null,
};
const NOV: FatorLoa = {
  id: 'f-nov',
  loaAno: 2026,
  percentual: 65,
  base: 'liquido',
  vigenteDesde: '2026-11-01',
  observacao: 'mais perto do pagamento',
  esfera: null,
  ofertaMinPct: null,
  ofertaMaxPct: null,
};
const LOA27: FatorLoa = {
  id: 'f-27',
  loaAno: 2027,
  percentual: 40,
  base: 'liquido',
  vigenteDesde: '2026-10-01',
  observacao: null,
  esfera: null,
  ofertaMinPct: null,
  ofertaMaxPct: null,
};

const TODOS = [OUT, NOV, LOA27];

describe('fatorVigente', () => {
  it('pega o mais recente que já começou a valer', () => {
    expect(fatorVigente(TODOS, 2026, '2026-10-20')?.id).toBe('f-out');
    expect(fatorVigente(TODOS, 2026, '2026-11-05')?.id).toBe('f-nov');
  });

  it('vigência futura não vale hoje', () => {
    // Ele pode deixar novembro cadastrado em outubro sem mudar o preço de hoje.
    expect(fatorVigente(TODOS, 2026, '2026-10-31')?.percentual).toBe(55);
    expect(fatorVigente(TODOS, 2026, '2026-11-01')?.percentual).toBe(65);
  });

  it('o primeiro dia da vigência já conta', () => {
    expect(fatorVigente(TODOS, 2026, '2026-10-01')?.id).toBe('f-out');
  });

  it('data anterior a qualquer vigência não tem fator', () => {
    expect(fatorVigente(TODOS, 2026, '2026-09-30')).toBeNull();
  });

  it('não mistura LOAs', () => {
    // 2027 tem percentual próprio e menor — está mais longe do pagamento.
    expect(fatorVigente(TODOS, 2027, '2026-10-20')?.percentual).toBe(40);
    expect(fatorVigente(TODOS, 2029, '2026-10-20')).toBeNull();
  });

  it('não depende da ordem da lista', () => {
    const baguncado = [NOV, LOA27, OUT];
    expect(fatorVigente(baguncado, 2026, '2026-10-20')?.id).toBe('f-out');
  });
});

describe('precoPeloFator', () => {
  const VALORES = { face: 1_000_000, liquido: 600_000 };

  it('sobre o líquido', () => {
    expect(precoPeloFator(OUT, VALORES)).toBe(330_000);
  });

  it('sobre a face', () => {
    expect(precoPeloFator({ ...OUT, base: 'face' }, VALORES)).toBe(550_000);
  });

  it('a base muda o preço em centenas de milhares', () => {
    // É o motivo de `base` ser NOT NULL sem default no banco, e de a pergunta
    // ter ido pro Renato antes de ligar o cálculo. R$ 220 mil numa operação.
    const liquido = precoPeloFator(OUT, VALORES)!;
    const face = precoPeloFator({ ...OUT, base: 'face' }, VALORES)!;
    expect(face - liquido).toBe(220_000);
  });

  it('devolve null quando falta o valor que a base exige', () => {
    // Preço calculado sobre valor ausente seria número inventado com cara de
    // conta — a regra do módulo de precificação.
    expect(precoPeloFator(OUT, { face: 1_000_000, liquido: null })).toBeNull();
    expect(precoPeloFator({ ...OUT, base: 'face' }, { face: null, liquido: 600_000 })).toBeNull();
  });

  it('devolve null em valor zero ou negativo', () => {
    expect(precoPeloFator(OUT, { face: 0, liquido: 0 })).toBeNull();
    expect(precoPeloFator(OUT, { face: 0, liquido: -5 })).toBeNull();
  });

  it('percentual fracionário não perde centavo relevante', () => {
    const f = { ...OUT, percentual: 62.5 };
    expect(precoPeloFator(f, { face: null, liquido: 3_678_710.56 })).toBeCloseTo(2299194.1, 1);
  });
});

describe('sugerirPreco', () => {
  const VALORES = { brutoAtualizado: 1_000_000, liquido: 600_000, provisorio: false };

  it('líquido × percentual da LOA, crédito inteiro', () => {
    const r = sugerirPreco({ fator: OUT, ...VALORES, percentualAquisicao: 100 });
    expect(r).toMatchObject({ ok: true, preco: 330_000, valorBase: 600_000 });
  });

  it('face usa o bruto atualizado', () => {
    const r = sugerirPreco({
      fator: { ...OUT, base: 'face' },
      ...VALORES,
      percentualAquisicao: 100,
    });
    expect(r).toMatchObject({ ok: true, preco: 550_000, valorBase: 1_000_000 });
  });

  it('compra parcial reduz o preço, não o percentual da LOA', () => {
    const r = sugerirPreco({ fator: OUT, ...VALORES, percentualAquisicao: 50 });
    expect(r).toMatchObject({ ok: true, preco: 165_000 });
  });

  it('arredonda no centavo', () => {
    const r = sugerirPreco({
      fator: { ...OUT, percentual: 62.5 },
      brutoAtualizado: null,
      liquido: 123_456.78,
      provisorio: false,
      percentualAquisicao: 100,
    });
    expect(r).toMatchObject({ ok: true, preco: 77_160.49 });
  });

  it('sem o valor que a base exige, não inventa preço', () => {
    const r = sugerirPreco({
      fator: OUT,
      brutoAtualizado: 1_000_000,
      liquido: null,
      provisorio: false,
      percentualAquisicao: 100,
    });
    expect(r).toEqual({ ok: false, motivo: 'base_indisponivel', fator: OUT });
  });

  it('líquido provisório passa adiante como estimativa', () => {
    const r = sugerirPreco({ fator: OUT, ...VALORES, provisorio: true, percentualAquisicao: 100 });
    expect(r).toMatchObject({ ok: true, provisorio: true });
  });
});

describe('avaliarProposta', () => {
  const BASE = { fatores: TODOS, hojeIso: '2026-10-20' };

  it('sem LOA preenchida não dá pra saber o percentual', () => {
    const r = avaliarProposta({ ...BASE, loaAno: null, fatorUsadoId: null, temProposta: false });
    expect(r.situacao).toBe('sem_loa');
  });

  it('LOA sem percentual cadastrado é estado próprio, não zero', () => {
    const r = avaliarProposta({ ...BASE, loaAno: 2029, fatorUsadoId: null, temProposta: false });
    expect(r.situacao).toBe('sem_fator');
    expect(r.situacao === 'sem_fator' && r.loaAno).toBe(2029);
  });

  it('sem proposta ainda, mostra o percentual vigente', () => {
    const r = avaliarProposta({ ...BASE, loaAno: 2026, fatorUsadoId: null, temProposta: false });
    expect(r.situacao).toBe('sem_proposta');
    expect(r.situacao === 'sem_proposta' && r.atual.percentual).toBe(55);
  });

  it('proposta que usou o percentual vigente está em dia', () => {
    const r = avaliarProposta({ ...BASE, loaAno: 2026, fatorUsadoId: 'f-out', temProposta: true });
    expect(r.situacao).toBe('em_dia');
  });

  it('percentual mudou depois da proposta → desatualizada', () => {
    // O caso que a frase "eu tenho que atualizar as propostas todos os meses"
    // descreve: a operação ficou parada e o parâmetro andou.
    const r = avaliarProposta({
      fatores: TODOS,
      hojeIso: '2026-11-10',
      loaAno: 2026,
      fatorUsadoId: 'f-out',
      temProposta: true,
    });
    expect(r.situacao).toBe('desatualizada');
    if (r.situacao !== 'desatualizada') throw new Error('tipo');
    expect(r.usado.percentual).toBe(55);
    expect(r.atual.percentual).toBe(65);
    expect(r.variacaoPontos).toBe(10);
  });

  it('a variação é em pontos percentuais e não acumula lixo de float', () => {
    const a: FatorLoa = { ...OUT, id: 'a', percentual: 55.1 };
    const b: FatorLoa = { ...NOV, id: 'b', percentual: 65.3 };
    const r = avaliarProposta({
      fatores: [a, b],
      hojeIso: '2026-11-10',
      loaAno: 2026,
      fatorUsadoId: 'a',
      temProposta: true,
    });
    expect(r.situacao === 'desatualizada' && r.variacaoPontos).toBe(10.2);
  });

  it('variação negativa quando ele baixou o percentual', () => {
    const menor: FatorLoa = { ...NOV, id: 'menor', percentual: 45 };
    const r = avaliarProposta({
      fatores: [OUT, menor],
      hojeIso: '2026-11-10',
      loaAno: 2026,
      fatorUsadoId: 'f-out',
      temProposta: true,
    });
    expect(r.situacao === 'desatualizada' && r.variacaoPontos).toBe(-10);
  });

  it('proposta sem fator vinculado é origem desconhecida, não "em dia"', () => {
    // As 7 operações que já têm preço foram precificadas à mão, antes da
    // tabela existir. Chamar isso de "em dia" afirmaria que elas seguiram um
    // percentual que ninguém aplicou.
    const r = avaliarProposta({ ...BASE, loaAno: 2026, fatorUsadoId: null, temProposta: true });
    expect(r.situacao).toBe('origem_desconhecida');
  });

  it('fator vinculado que não está na lista carregada não vira "em dia"', () => {
    // Defesa contra lista parcial: silenciar isso mostraria um selo verde
    // sobre uma comparação que não aconteceu.
    const r = avaliarProposta({
      ...BASE,
      loaAno: 2026,
      fatorUsadoId: 'f-sumiu',
      temProposta: true,
    });
    expect(r.situacao).toBe('origem_desconhecida');
  });
});

describe('formatação', () => {
  it('vigência em mês abreviado', () => {
    expect(fmtVigencia('2026-10-01')).toBe('out/2026');
    expect(fmtVigencia('2027-01-01')).toBe('jan/2027');
  });

  it('vigência no meio do mês mostra o dia, senão empata com a do dia 1º', () => {
    expect(fmtVigencia('2026-10-22')).toBe('22/10/2026');
    expect(fmtVigencia('2026-10-22')).not.toBe(fmtVigencia('2026-10-01'));
  });

  it('percentual inteiro sem casa decimal', () => {
    expect(fmtPercentual(55)).toBe('55%');
    expect(fmtPercentual(62.5)).toBe('62,5%');
  });
});

/**
 * Reunião de 03/12/2026: o percentual é o TETO da gestora (65% na LOA 2027),
 * a oferta ao credor começa em 45% e vai até 65%, e estadual e federal podem
 * ter preços diferentes.
 */
describe('faixa de oferta e esfera (migration 052)', () => {
  const GERAL: FatorLoa = {
    id: 'g-27',
    loaAno: 2027,
    percentual: 65,
    base: 'liquido',
    vigenteDesde: '2026-12-03',
    observacao: null,
    esfera: null,
    ofertaMinPct: 45,
    ofertaMaxPct: 65,
  };
  const FEDERAL: FatorLoa = {
    ...GERAL,
    id: 'f-27',
    esfera: 'federal',
    percentual: 80,
    ofertaMinPct: 60,
    ofertaMaxPct: 75,
  };

  it('a sugestão é o mínimo da faixa, não o teto', () => {
    const r = sugerirPreco({
      fator: GERAL,
      brutoAtualizado: 1000,
      liquido: 800,
      percentualAquisicao: 100,
      provisorio: false,
    });
    expect(r.ok && r.preco).toBe(360);
    expect(r.ok && r.faixa).toEqual({ minPct: 45, maxPct: 65, precoMin: 360, precoMax: 520 });
  });

  it('o % de aquisição reduz a faixa inteira', () => {
    const r = sugerirPreco({
      fator: GERAL,
      brutoAtualizado: 1000,
      liquido: 800,
      percentualAquisicao: 80,
      provisorio: false,
    });
    expect(r.ok && r.faixa).toEqual({ minPct: 45, maxPct: 65, precoMin: 288, precoMax: 416 });
  });

  it('vigência antiga sem faixa: o teto vale como mínimo e máximo', () => {
    const r = sugerirPreco({
      fator: OUT,
      brutoAtualizado: 1000,
      liquido: 800,
      percentualAquisicao: 100,
      provisorio: false,
    });
    expect(r.ok && r.faixa).toEqual({ minPct: 55, maxPct: 55, precoMin: 440, precoMax: 440 });
  });

  it('a esfera com vigência própria vence a geral; sem ela, vale a geral', () => {
    const lista = [GERAL, FEDERAL];
    expect(fatorVigente(lista, 2027, '2026-12-10', 'federal')?.id).toBe('f-27');
    expect(fatorVigente(lista, 2027, '2026-12-10', 'estadual')?.id).toBe('g-27');
    expect(fatorVigente(lista, 2027, '2026-12-10')?.id).toBe('g-27');
  });

  it('vigência de outra esfera nunca vale pra quem não é dela', () => {
    expect(fatorVigente([FEDERAL], 2027, '2026-12-10', 'estadual')).toBeNull();
  });
});
