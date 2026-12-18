import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A busca só de telefone gasta saldo: mesmas travas da leitura automática. */

const BONS = ['1', '2', '3'].map((n) => ({ id: n, numero: n, credor: 'ANA' }));

vi.mock('@/lib/supabase/service', () => ({ createServiceClient: vi.fn(() => ({})) }));
vi.mock('@/lib/triagem/fila-leitura', () => ({ todosValeLigar: vi.fn(async () => BONS) }));
vi.mock('@/lib/contato/buscar', () => ({ fonteDoContato: () => 'directdata' }));
vi.mock('@/lib/contato/automatico', () => ({
  contatoAutomaticoLigado: vi.fn(() => true),
  semContatoNaFonte: vi.fn(async (_sb: unknown, b: unknown[]) => b),
  cpfDeGraca: vi.fn(async () => 'diario'),
  buscarSoContato: vi.fn(async () => ({ contatos: [], parou: 'acabou' })),
}));

const { buscarSoContato, contatoAutomaticoLigado } = await import('@/lib/contato/automatico');
const { GET } = await import('./route');

const SEGREDO = 'c'.repeat(64);
const pedir = (q = '', comSegredo = true) =>
  GET(
    new Request(
      `http://localhost:3001/api/cron/contatos${q}`,
      comSegredo ? { headers: { authorization: `Bearer ${SEGREDO}` } } : {},
    ),
  );

beforeEach(() => vi.stubEnv('CRON_SECRET', SEGREDO));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('busca só de telefone', () => {
  it('não gasta: produção desligada, sem segredo, sem fonte ou parâmetro errado', async () => {
    expect((await pedir('', false)).status).toBe(401);
    expect((await pedir('?max=abc')).status).toBe(400);
    expect((await pedir('?desde=ontem')).status).toBe(400);
    vi.mocked(contatoAutomaticoLigado).mockReturnValueOnce(false);
    expect((await pedir()).status).toBe(503);
    vi.stubEnv('NODE_ENV', 'production');
    expect((await pedir()).status).toBe(404);
    expect(buscarSoContato).not.toHaveBeenCalled();
  });

  it('simular mostra quem falta e não busca', async () => {
    const r = await (await pedir('?simular=1&max=2')).json();
    expect(r).toMatchObject({ simulacao: true, fonte: 'directdata', bons: 3, pendentes: 3 });
    expect(r.proximos).toEqual([
      { numero: '1', cpf: 'diario' },
      { numero: '2', cpf: 'diario' },
    ]);
    expect(buscarSoContato).not.toHaveBeenCalled();
  });

  it('respeita o máximo e o "sem Judit"', async () => {
    expect((await pedir('?max=1&tribunal=0')).status).toBe(200);
    expect(vi.mocked(buscarSoContato).mock.calls[0][1]).toEqual([BONS[0]]);
    expect(vi.mocked(buscarSoContato).mock.calls[0][2]).toMatchObject({ pagarJudit: false });
  });
});
