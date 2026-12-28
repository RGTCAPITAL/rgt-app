import { describe, expect, it } from 'vitest';
import type { Venda } from '@/lib/conferencia/tipos';
import { detalheDaVenda, fmtBRL, fmtDataHora, fmtHora } from './textos';

const venda = (p: Partial<Venda> = {}): Venda => ({
  data: '2026-03-12',
  comprador: 'FUNDO ALFA FIDC',
  percentual: 80,
  quem: 'credor',
  vendedor: 'MARIA EXEMPLO DA SILVA',
  ...p,
});

describe('detalhe da venda em uma linha', () => {
  it('quanto, para quem e quando', () => {
    expect(detalheDaVenda({ situacao: 'credor_vendeu', vendas: [venda()], motivo: null })).toBe(
      '80% para FUNDO ALFA FIDC, 12/03/2026',
    );
  });

  it('sem comprador no texto', () => {
    const sem = { situacao: 'em_analise', motivo: null } as const;
    expect(detalheDaVenda({ ...sem, vendas: [venda({ comprador: '' })] })).toBe('80%, 12/03/2026');
    expect(detalheDaVenda({ ...sem, vendas: [venda({ comprador: '', percentual: null })] })).toBe(
      'em 12/03/2026',
    );
  });

  it('sem percentual no texto, não inventa', () => {
    expect(
      detalheDaVenda({
        situacao: 'em_analise',
        vendas: [venda({ percentual: null })],
        motivo: null,
      }),
    ).toBe('para FUNDO ALFA FIDC, 12/03/2026');
  });

  it('mostra a do credor mesmo que a do advogado seja mais nova', () => {
    const vendas = [
      venda({ quem: 'advogado', percentual: 20, data: '2026-08-01', comprador: 'FUNDO BETA' }),
      venda({ percentual: 33.33 }),
    ];
    expect(detalheDaVenda({ situacao: 'credor_vendeu', vendas, motivo: null })).toBe(
      '33,33% para FUNDO ALFA FIDC, 12/03/2026 e mais 1 venda',
    );
  });

  it('em análise, a do advogado não aparece no lugar do pedido', () => {
    const advogado = venda({ quem: 'advogado', percentual: 20, data: '2026-08-01' });
    const emAnalise = (vendas: Venda[], motivo: string | null = null) =>
      detalheDaVenda({ situacao: 'em_analise', vendas, motivo });
    expect(emAnalise([advogado], 'Há outro pedido.')).toBe('Há outro pedido.');
    expect(emAnalise([advogado, venda({ quem: 'nao_diz', percentual: 40 })])).toBe(
      '40% para FUNDO ALFA FIDC, 12/03/2026 e mais 1 venda',
    );
  });

  it('só o advogado vendeu', () => {
    const vendas = [venda({ quem: 'advogado', percentual: 20 })];
    expect(detalheDaVenda({ situacao: 'so_advogado', vendas, motivo: null })).toBe(
      'Só honorários: 20% para FUNDO ALFA FIDC, 12/03/2026',
    );
  });

  it('em "conferir" vale o que a pessoa tem que olhar', () => {
    expect(
      detalheDaVenda({ situacao: 'conferir', vendas: [venda()], motivo: 'Fala em pagamento.' }),
    ).toBe('Fala em pagamento.');
  });

  it('sem venda não tem detalhe', () => {
    expect(detalheDaVenda({ situacao: 'livre', vendas: [], motivo: null })).toBeNull();
  });
});

it('valor sempre com centavos, hora sempre de Maceió', () => {
  expect(fmtBRL(1234.5).replace(/\s/g, ' ')).toBe('R$ 1.234,50');
  expect(fmtDataHora('2026-12-28T18:05:00Z')).toBe('28/12/2026 às 15:05');
});

it('hora curta, no fuso de Maceió', () => {
  expect(fmtHora('2026-12-28T17:37:20Z')).toBe('14h37');
});
