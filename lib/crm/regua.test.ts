import { describe, expect, it } from 'vitest';
import { PASSOS_REGUA, reguaDoCredor } from './regua';

describe('reguaDoCredor', () => {
  it('uma régua só: 4 etapas de contato e 7 da operação, nesta ordem', () => {
    expect(PASSOS_REGUA.map((p) => p.label)).toEqual([
      'Novo',
      'Em contato',
      'Qualificado',
      'Proposta enviada',
      'Precificação',
      'Aceite',
      'DD Jurídica',
      'DD Fiscal',
      'Análise Investimento',
      'Cartório',
      'Pagamento',
    ]);
  });

  it('contato ainda é o começo', () => {
    expect(reguaDoCredor('novo')).toMatchObject({ pct: 0, etapa: 'Novo', proxima: 'Em contato' });
    expect(reguaDoCredor('em_contato')).toMatchObject({ pct: 9, proxima: 'Qualificado' });
    expect(reguaDoCredor('proposta_enviada')).toMatchObject({ pct: 27, proxima: 'Precificação' });
  });

  it('virou operação: a etapa da operação continua a mesma conta', () => {
    expect(reguaDoCredor('ganho', 'due_diligence_juridica')).toMatchObject({
      etapa: 'DD Jurídica',
      pct: 55,
      proxima: 'DD Fiscal',
    });
    expect(reguaDoCredor('ganho', 'pagamento')).toMatchObject({ pct: 91, proxima: null });
    expect(reguaDoCredor('ganho', 'finalizada')).toMatchObject({ pct: 100, etapa: 'Finalizada' });
    expect(reguaDoCredor('ganho')).toMatchObject({ etapa: 'Precificação', pct: 36 });
  });

  it('a porcentagem só cresce de uma etapa para a outra', () => {
    const pcts = PASSOS_REGUA.map((p) =>
      p.fase === 'contato' ? reguaDoCredor(p.valor).pct! : reguaDoCredor('ganho', p.valor).pct!,
    );
    expect(pcts).toEqual([...new Set(pcts)].sort((a, b) => a - b));
    expect(Math.max(...pcts)).toBeLessThan(100);
  });

  it('perdido e operação cancelada saem do caminho: sem porcentagem', () => {
    expect(reguaDoCredor('perdido')).toMatchObject({ etapa: 'Perdido', pct: null });
    expect(reguaDoCredor('ganho', 'cancelada')).toMatchObject({
      etapa: 'Operação cancelada',
      pct: null,
    });
  });
});
