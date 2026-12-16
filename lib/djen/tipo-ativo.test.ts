import { describe, expect, it } from 'vitest';
import { esferaPeloTribunal, naturezaCredito, tipoRequisicao } from './tipo-ativo';
import type { Publicacao } from './types';

function pub(
  texto: string,
  classe = 'CUMPRIMENTO DE SENTENÇA CONTRA A FAZENDA PÚBLICA',
): Publicacao {
  return { texto, classe: { codigo: '0', nome: classe } } as unknown as Publicacao;
}

describe('tipoRequisicao', () => {
  it('classe Precatório decide', () => {
    expect(tipoRequisicao([pub('Intime-se.', 'Precatório')])).toBe('Precatório');
  });

  it('classe RPV decide', () => {
    expect(tipoRequisicao([pub('Intime-se.', 'Requisição de Pequeno Valor')])).toBe('RPV');
  });

  it('expeça-se precatório no texto', () => {
    expect(
      tipoRequisicao([pub('Homologo os cálculos. Expeça-se o precatório em favor do exequente.')]),
    ).toBe('Precatório');
  });

  it('expeça-se RPV no texto', () => {
    expect(tipoRequisicao([pub('Expeça-se requisição de pequeno valor.')])).toBe('RPV');
  });

  it('precatório do principal e RPV dos honorários: vale o precatório', () => {
    expect(
      tipoRequisicao([
        pub('Expeça-se RPV dos honorários sucumbenciais. Expeça-se precatório do valor principal.'),
      ]),
    ).toBe('Precatório');
  });

  it('classe e texto nulos não quebram', () => {
    const p = { texto: null, classe: { codigo: '0', nome: null } } as unknown as Publicacao;
    expect(tipoRequisicao([p])).toBeNull();
    expect(naturezaCredito([p], 'TJSP')).toBeNull();
  });

  it('só citar a palavra "precatório" não basta', () => {
    expect(
      tipoRequisicao([pub('A parte requer informações sobre o regime de precatórios.')]),
    ).toBeNull();
  });
});

describe('naturezaCredito', () => {
  it('rótulo "natureza alimentar"', () => {
    expect(naturezaCredito([pub('Crédito de natureza alimentar.')], 'TJAL')).toBe('Alimentar');
  });

  it('rótulo "natureza não alimentar" é comum, não alimentar', () => {
    expect(naturezaCredito([pub('Precatório de natureza não alimentar.')], 'TJAL')).toBe('Comum');
  });

  it('rótulos contraditórios ficam em branco', () => {
    expect(
      naturezaCredito(
        [pub('Natureza alimentar quanto aos honorários e natureza comum quanto ao principal.')],
        'TJSP',
      ),
    ).toBeNull();
  });

  it('Justiça do Trabalho é alimentar', () => {
    expect(naturezaCredito([pub('Expeça-se precatório.')], 'TRT19')).toBe('Alimentar');
  });

  it('benefício previdenciário sem rótulo é alimentar', () => {
    expect(
      naturezaCredito([pub('Concessão de aposentadoria por invalidez. Expeça-se.')], 'TRF5'),
    ).toBe('Alimentar');
  });

  it('desapropriação sem rótulo é comum', () => {
    expect(naturezaCredito([pub('Ação de desapropriação. Expeça-se precatório.')], 'TJSP')).toBe(
      'Comum',
    );
  });

  it('sem sinal fica em branco', () => {
    expect(naturezaCredito([pub('Expeça-se precatório.')], 'TJSP')).toBeNull();
  });
});

describe('esferaPeloTribunal', () => {
  it('TRF é federal', () => expect(esferaPeloTribunal('TRF1')).toBe('Federal'));
  it('TJ e TRT ficam em branco', () => {
    expect(esferaPeloTribunal('TJAL')).toBeNull();
    expect(esferaPeloTribunal('TRT19')).toBeNull();
  });
});
