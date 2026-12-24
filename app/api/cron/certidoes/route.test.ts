import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * O servidor chama a si mesmo para continuar esperando um órgão lento. A rota é
 * pública na internet: sem o segredo ou com pedido torto, nada roda. O portão
 * em si tem bateria completa em ../indices.
 */

const depois = vi.hoisted(() => [] as (() => unknown)[]);
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (tarefa: () => unknown) => void depois.push(tarefa),
}));
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => 'servidor' }));
vi.mock('@/lib/certidoes/puxar', () => ({ acompanharLote: vi.fn(async () => undefined) }));

const { acompanharLote } = await import('@/lib/certidoes/puxar');
const { MAX_VOLTAS } = await import('@/lib/certidoes/continuar');
const { POST } = await import('./route');

const SEGREDO = 'c'.repeat(64);
const LOTE = '11111111-1111-4111-8111-111111111111';

const chamar = (corpo: unknown, segredo: string | null = SEGREDO) =>
  POST(
    new Request('https://rgt.example/api/cron/certidoes', {
      method: 'POST',
      headers: segredo ? { authorization: `Bearer ${segredo}` } : {},
      body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
    }),
  );

beforeEach(() => {
  depois.length = 0;
  vi.stubEnv('CRON_SECRET', SEGREDO);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('continuar a espera das certidões', () => {
  it.each([
    ['sem segredo', null],
    ['com segredo errado', 'x'.repeat(64)],
  ])('%s: 401 e nada roda', async (_nome, segredo) => {
    expect((await chamar({ lote: LOTE, volta: 1 }, segredo)).status).toBe(401);
    expect(depois).toHaveLength(0);
  });

  it('servidor sem CRON_SECRET: fecha, não abre', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await chamar({ lote: LOTE, volta: 1 })).status).toBe(500);
    expect(depois).toHaveLength(0);
  });

  it.each([
    ['corpo que não é JSON', 'oi'],
    ['sem lote', { volta: 1 }],
    ['lote que não é um id', { lote: 'todos', volta: 1 }],
    ['volta zero', { lote: LOTE, volta: 0 }],
    ['volta quebrada', { lote: LOTE, volta: 1.5 }],
    ['volta acima do limite', { lote: LOTE, volta: MAX_VOLTAS + 1 }],
  ])('%s: 400 e nada roda', async (_nome, corpo) => {
    expect((await chamar(corpo)).status).toBe(400);
    expect(depois).toHaveLength(0);
  });

  it.each([1, MAX_VOLTAS])('volta %i: responde na hora e espera depois', async (volta) => {
    expect((await chamar({ lote: LOTE, volta })).status).toBe(202);
    expect(acompanharLote).not.toHaveBeenCalled();
    await Promise.all(depois.map((tarefa) => tarefa()));
    expect(vi.mocked(acompanharLote).mock.calls).toEqual([['servidor', LOTE, volta]]);
  });
});
