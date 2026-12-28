import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { limparRascunhoDe, RASCUNHO_KEY } from './rascunho';

describe('limparRascunhoDe', () => {
  let guardado: Map<string, string>;
  const rascunho = (numero_processo: string) =>
    guardado.set(RASCUNHO_KEY, JSON.stringify({ savedAt: 1, s1: { numero_processo }, s2: {} }));

  beforeEach(() => {
    guardado = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => guardado.get(k) ?? null,
      removeItem: (k: string) => guardado.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('apaga o rascunho da operação criada, com ou sem a máscara do número', () => {
    rascunho('0000001-00.2026.8.02.0001');
    limparRascunhoDe('00000010020268020001');
    expect(guardado.has(RASCUNHO_KEY)).toBe(false);
  });

  it('não mexe no rascunho de outra operação', () => {
    rascunho('0000002-00.2026.8.02.0001');
    limparRascunhoDe('0000001-00.2026.8.02.0001');
    expect(guardado.has(RASCUNHO_KEY)).toBe(true);
  });

  it('sem rascunho, com rascunho estragado ou sem localStorage, segue sem erro', () => {
    limparRascunhoDe('1');
    guardado.set(RASCUNHO_KEY, '{');
    limparRascunhoDe('1');
    vi.stubGlobal('localStorage', undefined);
    expect(() => limparRascunhoDe('1')).not.toThrow();
  });
});
