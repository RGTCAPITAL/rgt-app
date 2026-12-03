import { describe, expect, it } from 'vitest';
import { rotuloPrevidencia } from './previdencia';

describe('rotuloPrevidencia', () => {
  it('Alagoas Previdência como o ofício do TJAL escreve', () => {
    expect(rotuloPrevidencia('ALAGOAS PREVIDENCIA', 'estadual')).toBe('AL Previdência');
    expect(rotuloPrevidencia('Alagoas Previdência', 'estadual')).toBe('AL Previdência');
  });
  it('sem órgão: PSS no federal, Previdência no resto', () => {
    expect(rotuloPrevidencia(null, 'federal')).toBe('PSS');
    expect(rotuloPrevidencia(null, 'estadual')).toBe('Previdência');
  });
  it('outro órgão aparece pelo nome', () => {
    expect(rotuloPrevidencia('FUNAPE', 'estadual')).toBe('Funape');
  });
});
