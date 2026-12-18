import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A busca programada gasta saldo da IA. Em produção ela só roda com a chave
 * de ligar E o segredo do cron, como a leitura automática.
 */

vi.mock('@/lib/supabase/service', () => ({ createServiceClient: vi.fn(() => ({})) }));
vi.mock('@/lib/ia/client', () => ({ iaConfigurada: () => true }));
vi.mock('@/lib/triagem/ler', () => ({ lerProcesso: vi.fn() }));
vi.mock('@/lib/triagem/mesmo-credor', () => ({ comMesmoCredor: vi.fn() }));
vi.mock('@/lib/triagem/tribunal', () => ({ SEM_DADOS: 'sem dados' }));
vi.mock('@/lib/contato/automatico', () => ({
  contatoAutomaticoLigado: () => true,
  contatoDosBons: vi.fn(async () => []),
}));
vi.mock('@/lib/busca-programada/rodar', () => ({ voltaDaBusca: vi.fn(async () => null) }));

const { voltaDaBusca } = await import('@/lib/busca-programada/rodar');
const { contatoDosBons } = await import('@/lib/contato/automatico');
const { GET } = await import('./route');

const SEGREDO = 'c'.repeat(64);
const pedir = (segredo = SEGREDO) =>
  GET(
    new Request('http://localhost/api/cron/buscas', {
      headers: { authorization: `Bearer ${segredo}` },
    }),
  );

beforeEach(() => vi.stubEnv('CRON_SECRET', SEGREDO));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('buscas programadas: portão', () => {
  it('em produção, sem a chave de ligar → 404, mesmo com o segredo', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('LEITURA_AUTOMATICA_LIGADA', '');
    expect((await pedir()).status).toBe(404);
    expect(voltaDaBusca).not.toHaveBeenCalled();
  });

  it('segredo errado → 401 e não roda', async () => {
    expect((await pedir('d'.repeat(64))).status).toBe(401);
    expect(voltaDaBusca).not.toHaveBeenCalled();
  });

  it('nada para rodar; duas ao mesmo tempo → a segunda espera', async () => {
    const [a, b] = await Promise.all([pedir(), pedir()]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(voltaDaBusca).toHaveBeenCalledTimes(1);
  });

  it('só quem saiu "Vale ligar" ganha busca de contato', async () => {
    vi.mocked(voltaDaBusca).mockResolvedValueOnce({
      fim: 'acabou',
      lidosAgora: [
        { numero: '1', decisao: 'BOM' },
        { numero: '2', decisao: 'NAO' },
      ],
    } as never);
    await pedir();
    expect(contatoDosBons).toHaveBeenCalledWith(expect.anything(), ['1'], true);
  });
});
