import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buscarPorCnj } from './client';

/** O que o Diário responde quando não está bem. Sem rede: o fetch é de mentira. */
const NUMERO = '99999990120258020001';
const responder = (corpo: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(corpo), { status }));

/** Sem esperar de verdade: o relógio do teste anda sozinho. */
async function buscar(opts?: Parameters<typeof buscarPorCnj>[1]) {
  const r = buscarPorCnj(NUMERO, opts).then(
    (v) => v,
    (e: { codigo: string }) => e.codigo,
  );
  await vi.runAllTimersAsync();
  return r;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  {},
  { status: 'error', message: 'Sistema em manutenção' },
  { status: 'error', count: 0, items: [] },
  { status: 'success', count: 3, items: [] },
  { status: 'success', count: 0, items: null },
])('200 sem a lista não é "sem publicação": %j', async (corpo) => {
  vi.stubGlobal('fetch', responder(corpo));
  expect(await buscar()).toBe('SERVER_ERROR');
});

it('lista vazia de verdade continua vazia', async () => {
  vi.stubGlobal('fetch', responder({ status: 'success', count: 0, items: [] }));
  expect(await buscar()).toEqual([]);
});

it('pedido demais: espera só as vezes combinadas e avisa', async () => {
  const fetch = responder({}, 429);
  vi.stubGlobal('fetch', fetch);
  expect(await buscar({ esperas429: 1 })).toBe('RATE_LIMIT');
  expect(fetch).toHaveBeenCalledTimes(2);
});
