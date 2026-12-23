import { describe, expect, it } from 'vitest';
import { iniciais, nomeCurto, nomeSemCargo } from './nomes';

describe('nomes da equipe', () => {
  it('o cargo entre parênteses não conta como sobrenome', () => {
    expect(nomeCurto('Teste Estagiário (Comercial)')).toBe('Teste E.');
    expect(nomeCurto('Teste Gestão (Gestão)')).toBe('Teste G.');
    expect(iniciais('Teste Estagiário (Comercial)')).toBe('TE');
    expect(nomeCurto('Beatriz (Diretora Operacional)')).toBe('Beatriz');
    expect(iniciais('Beatriz (Diretora Operacional)')).toBe('B');
  });

  it('usa o primeiro nome e a letra do último', () => {
    expect(nomeCurto('  Ana   Maria Souza ')).toBe('Ana S.');
    expect(iniciais('ana maria souza')).toBe('AS');
  });

  it('parêntese vazio, no meio ou sem fechar não quebra', () => {
    expect(nomeSemCargo('Ana ()')).toBe('Ana');
    expect(nomeSemCargo('Ana (Comercial) Souza')).toBe('Ana Souza');
    expect(nomeCurto('Ana (Comerc')).toBe('Ana');
  });

  it('sem nome', () => {
    for (const n of [null, undefined, '', '  ', '(Comercial)']) {
      expect(nomeCurto(n)).toBe('Sem nome');
      expect(iniciais(n)).toBe('?');
    }
  });
});
