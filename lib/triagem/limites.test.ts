import { APIConnectionError, APIConnectionTimeoutError, APIError } from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { cortarTexto, passageiro, podeTerCobrado } from './limites';

const semRede = (code: string) =>
  new APIConnectionError({
    message: 'Connection error.',
    cause: Object.assign(new Error('fetch failed'), { cause: { code } }),
  });

describe('erros da IA: o que pode ter sido cobrado', () => {
  it('tempo esgotado ou conexão cortada no meio: conta o pior caso', () => {
    expect(podeTerCobrado(new APIConnectionTimeoutError())).toBe(true);
    expect(podeTerCobrado(semRede('ECONNRESET'))).toBe(true);
    expect(passageiro(semRede('ECONNRESET'))).toBe(false);
  });

  it('o pedido nem saiu (rede ou endereço fora): não cobra e vale tentar de novo', () => {
    for (const code of ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED']) {
      expect(podeTerCobrado(semRede(code))).toBe(false);
      expect(passageiro(semRede(code))).toBe(true);
    }
  });

  it('tempo esgotado em poucos segundos é na conexão: o pedido nem saiu', () => {
    const t = new APIConnectionTimeoutError();
    expect(podeTerCobrado(t, 10_800)).toBe(false);
    expect(passageiro(t, 10_800)).toBe(true);
    expect(podeTerCobrado(t, 150_000)).toBe(true);
    expect(passageiro(t, 150_000)).toBe(false);
  });

  it('IA sobrecarregada: recusou antes de processar', () => {
    const e = new APIError(529, undefined, 'Overloaded', new Headers());
    expect(podeTerCobrado(e)).toBe(false);
    expect(passageiro(e)).toBe(true);
    expect(passageiro(new APIError(400, undefined, 'ruim', new Headers()))).toBe(false);
  });
});

describe('cortarTexto', () => {
  it('corta no tamanho pedido e avisa', () => {
    expect(cortarTexto('abc')).toBe('abc');
    expect(cortarTexto('abcdef', 3)).toMatch(/^abc\n\[\.\.\. cortado/);
  });
});
