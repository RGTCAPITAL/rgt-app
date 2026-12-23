import { describe, expect, it } from 'vitest';
import {
  corDoPreco,
  dentroDaFaixa,
  gerouParaEstePreco,
  passoDaProposta,
  reabreResposta,
} from './passos-proposta';

/** Faixa fictícia: de R$ 300.000,00 a R$ 350.000,50. */
const FAIXA = { precoMin: 300000, precoMax: 350000.5 };

describe('dentroDaFaixa', () => {
  it('sem valor ou sem faixa, não julga', () => {
    expect(dentroDaFaixa(null, FAIXA)).toBeNull();
    expect(dentroDaFaixa(320000, null)).toBeNull();
    expect(dentroDaFaixa(null, null)).toBeNull();
  });

  it('dentro, nas pontas e no meio', () => {
    expect(dentroDaFaixa(300000, FAIXA)).toBe(true);
    expect(dentroDaFaixa(325000.25, FAIXA)).toBe(true);
    expect(dentroDaFaixa(350000.5, FAIXA)).toBe(true);
  });

  it('aceita até meio centavo de diferença nas pontas', () => {
    expect(dentroDaFaixa(299999.996, FAIXA)).toBe(true);
    expect(dentroDaFaixa(350000.504, FAIXA)).toBe(true);
  });

  it('um centavo fora já é fora', () => {
    expect(dentroDaFaixa(299999.99, FAIXA)).toBe(false);
    expect(dentroDaFaixa(350000.51, FAIXA)).toBe(false);
  });

  it('bem longe da faixa', () => {
    expect(dentroDaFaixa(100000, FAIXA)).toBe(false);
    expect(dentroDaFaixa(900000, FAIXA)).toBe(false);
  });
});

describe('corDoPreco', () => {
  it('recusado é vermelho, mesmo dentro da faixa', () => {
    expect(corDoPreco({ preco: 320000, faixa: FAIXA, aceito: false })).toBe('vermelho');
  });

  it('aceito é verde, mesmo fora da faixa', () => {
    expect(corDoPreco({ preco: 900000, faixa: FAIXA, aceito: true })).toBe('verde');
  });

  it('a resposta do credor vence mesmo sem preço ou sem faixa', () => {
    expect(corDoPreco({ preco: null, faixa: null, aceito: false })).toBe('vermelho');
    expect(corDoPreco({ preco: null, faixa: null, aceito: true })).toBe('verde');
  });

  it('sem preço salvo fica neutro', () => {
    expect(corDoPreco({ preco: null, faixa: FAIXA, aceito: null })).toBe('neutro');
  });

  it('sem faixa cadastrada fica neutro', () => {
    expect(corDoPreco({ preco: 320000, faixa: null, aceito: null })).toBe('neutro');
  });

  it('dentro da faixa é verde, fora é vermelho', () => {
    expect(corDoPreco({ preco: 320000, faixa: FAIXA, aceito: null })).toBe('verde');
    expect(corDoPreco({ preco: 299999.99, faixa: FAIXA, aceito: null })).toBe('vermelho');
    expect(corDoPreco({ preco: 350000.51, faixa: FAIXA, aceito: null })).toBe('vermelho');
  });

  it('na borda, com meio centavo de folga, ainda é verde', () => {
    expect(corDoPreco({ preco: 299999.996, faixa: FAIXA, aceito: null })).toBe('verde');
  });
});

describe('passoDaProposta', () => {
  it('sem preço: passo 1', () => {
    expect(passoDaProposta({ temPreco: false, gerou: false })).toBe(1);
    // Sem preço não existe proposta que valha, mesmo que algo tenha ficado salvo.
    expect(passoDaProposta({ temPreco: false, gerou: true })).toBe(1);
  });

  it('com preço e sem proposta gerada: passo 2', () => {
    expect(passoDaProposta({ temPreco: true, gerou: false })).toBe(2);
  });

  it('proposta gerada: passo 3', () => {
    expect(passoDaProposta({ temPreco: true, gerou: true })).toBe(3);
  });
});

describe('gerouParaEstePreco', () => {
  it('nada salvo ou sem preço: não gerou', () => {
    expect(gerouParaEstePreco(null, 320000)).toBe(false);
    expect(gerouParaEstePreco('320000', null)).toBe(false);
    expect(gerouParaEstePreco(null, null)).toBe(false);
  });

  it('mesmo preço: gerou', () => {
    expect(gerouParaEstePreco('320000', 320000)).toBe(true);
    expect(gerouParaEstePreco(String(325000.25), 325000.25)).toBe(true);
  });

  it('o preço mudou depois: volta para o passo 2', () => {
    expect(gerouParaEstePreco('320000', 330000)).toBe(false);
    expect(gerouParaEstePreco('320000', 320000.01)).toBe(false);
  });

  it('valor salvo estragado não conta', () => {
    expect(gerouParaEstePreco('', 0)).toBe(false);
    expect(gerouParaEstePreco('   ', 0)).toBe(false);
    expect(gerouParaEstePreco('abc', 320000)).toBe(false);
  });
});

describe('reabreResposta', () => {
  it('recusado e com outro valor: volta a esperar o credor', () => {
    expect(reabreResposta({ aceito: false, antes: 300000, novo: 305000 })).toBe(true);
    expect(reabreResposta({ aceito: false, antes: 300000, novo: 300000.01 })).toBe(true);
    expect(reabreResposta({ aceito: false, antes: null, novo: 300000 })).toBe(true);
  });

  it('mesmo valor, ou apagar o valor, não apaga a recusa', () => {
    expect(reabreResposta({ aceito: false, antes: 300000, novo: 300000 })).toBe(false);
    expect(reabreResposta({ aceito: false, antes: 300000, novo: null })).toBe(false);
  });

  it('sem recusa não há o que reabrir', () => {
    expect(reabreResposta({ aceito: null, antes: 300000, novo: 305000 })).toBe(false);
    expect(reabreResposta({ aceito: true, antes: 300000, novo: 305000 })).toBe(false);
  });
});
