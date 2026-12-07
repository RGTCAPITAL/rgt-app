import { describe, expect, it } from 'vitest';
import { credoresPorEtapa, larguraBarra, operacoesPorEtapa, totalAberto } from './painel';

describe('operacoesPorEtapa', () => {
  it('soma quantidade e valor por etapa, na ordem do fluxo', () => {
    const etapas = operacoesPorEtapa([
      { etapa_atual: 'aceite', valor_total: 1000 },
      { etapa_atual: 'precificacao', valor_total: '250.50' },
      { etapa_atual: 'precificacao', valor_total: 100 },
      { etapa_atual: 'pagamento', valor_total: null },
    ]);
    expect(etapas.map((e) => e.etapa)).toEqual([
      'precificacao',
      'aceite',
      'due_diligence_juridica',
      'due_diligence_fiscal',
      'analise_investimento',
      'cartorio',
      'pagamento',
    ]);
    expect(etapas[0]).toEqual({
      etapa: 'precificacao',
      label: 'Precificação',
      qtd: 2,
      valor: 350.5,
    });
    expect(etapas[1].qtd).toBe(1);
    // Etapa vazia aparece com zero.
    expect(etapas[2]).toMatchObject({ qtd: 0, valor: 0 });
    // Valor em branco conta a operação, mas não soma.
    expect(etapas[6]).toMatchObject({ qtd: 1, valor: 0 });
  });

  it('finalizada e cancelada ficam de fora', () => {
    const etapas = operacoesPorEtapa([
      { etapa_atual: 'finalizada', valor_total: 9 },
      { etapa_atual: 'cancelada', valor_total: 9 },
    ]);
    expect(totalAberto(etapas)).toEqual({ qtd: 0, valor: 0 });
    expect(etapas.some((e) => e.etapa === 'finalizada')).toBe(false);
  });

  it('etapa fora da lista vai pro fim, pra soma bater com o total', () => {
    const etapas = operacoesPorEtapa([{ etapa_atual: 'etapa_antiga', valor_total: 10 }]);
    expect(etapas.at(-1)).toEqual({
      etapa: 'etapa_antiga',
      label: 'etapa_antiga',
      qtd: 1,
      valor: 10,
    });
    expect(totalAberto(etapas)).toEqual({ qtd: 1, valor: 10 });
  });
});

describe('credoresPorEtapa', () => {
  it('conta na ordem das colunas do CRM, sem os perdidos', () => {
    const r = credoresPorEtapa([
      { status: 'ganho' },
      { status: 'novo' },
      { status: 'novo' },
      { status: 'perdido' },
      { status: 'proposta_enviada' },
    ]);
    expect(r.map((e) => [e.label, e.qtd])).toEqual([
      ['Novo', 2],
      ['Em contato', 0],
      ['Qualificado', 0],
      ['Proposta enviada', 1],
      ['Ganho', 1],
    ]);
  });
});

describe('larguraBarra', () => {
  it('proporcional ao maior', () => {
    expect(larguraBarra(50, 100)).toBe(50);
    expect(larguraBarra(100, 100)).toBe(100);
  });

  it('zero não desenha; pouco ainda aparece', () => {
    expect(larguraBarra(0, 100)).toBe(0);
    expect(larguraBarra(0, 0)).toBe(0);
    expect(larguraBarra(1, 1000)).toBe(3);
  });
});
