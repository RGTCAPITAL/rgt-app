import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * O relógio do banco chama esta rota. Ela é pública na internet: sem o segredo,
 * nada roda. O portão em si tem bateria completa em ../indices.
 */

vi.mock('@/lib/conferencia/andar', () => ({ andarDepois: vi.fn() }));

const { andarDepois } = await import('@/lib/conferencia/andar');
const { GET, POST, maxDuration } = await import('./route');

const SEGREDO = 'c'.repeat(64);
const pedido = (method: string, segredo: string | null) =>
  new Request('https://rgt.example/api/cron/conferencias', {
    method,
    headers: segredo ? { authorization: `Bearer ${segredo}` } : {},
    body: method === 'POST' ? '{}' : undefined,
  });

beforeEach(() => vi.stubEnv('CRON_SECRET', SEGREDO));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('continuar as planilhas', () => {
  it.each([
    ['sem segredo', null],
    ['com segredo errado', 'x'.repeat(64)],
  ])('%s: 401 e nada roda', async (_nome, segredo) => {
    expect((await POST(pedido('POST', segredo))).status).toBe(401);
    expect((await GET(pedido('GET', segredo))).status).toBe(401);
    expect(andarDepois).not.toHaveBeenCalled();
  });

  it('servidor sem CRON_SECRET: fecha, não abre', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await POST(pedido('POST', SEGREDO))).status).toBe(500);
    expect(andarDepois).not.toHaveBeenCalled();
  });

  it('com o segredo: responde na hora e trabalha depois', async () => {
    expect((await POST(pedido('POST', SEGREDO))).status).toBe(202);
    expect((await GET(pedido('GET', SEGREDO))).status).toBe(202);
    expect(andarDepois).toHaveBeenCalledTimes(2);
  });

  it('tem tempo para a volta inteira (190 segundos mais uma consulta lenta)', () => {
    expect(maxDuration).toBe(300);
  });
});
