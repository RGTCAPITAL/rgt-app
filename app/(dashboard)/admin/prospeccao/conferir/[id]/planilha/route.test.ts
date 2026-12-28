import { afterEach, describe, expect, it, vi } from 'vitest';

/** O Excel tem nome de credor: só admin e gestão baixam; para os outros não existe. */

const mundo = vi.hoisted(() => ({ perfil: 'gestao' as string | null }));
vi.mock('@/lib/auth/roles', () => ({
  exigirPerfil: vi.fn(async (aceitos: string[]) =>
    mundo.perfil && aceitos.includes(mundo.perfil)
      ? { ok: true, userId: 'eu', role: mundo.perfil }
      : { ok: false, error: 'Sem permissão' },
  ),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => 'pessoa' }));
vi.mock('@/lib/conferencia/carregar', () => ({ carregarConferencia: vi.fn() }));
vi.mock('@/lib/conferencia/exportar', async (original) => ({
  ...(await original<typeof import('@/lib/conferencia/exportar')>()),
  lerParaExportar: vi.fn(async () => ({ colunas: [], itens: [] })),
}));

const { carregarConferencia } = await import('@/lib/conferencia/carregar');
const { lerParaExportar } = await import('@/lib/conferencia/exportar');
const { GET } = await import('./route');

const RESUMO = {
  id: 'c1',
  nome: 'Lista "nova"\r\nX: 1',
  status: 'pronta' as const,
  criadaEm: '2026-12-28T12:00:00Z',
  concluidaEm: null,
  criadaPor: null,
  total: { qtd: 0, soma: 0 },
  porSituacao: {},
};
const baixar = () =>
  GET(new Request('https://rgt.example/x'), { params: Promise.resolve({ id: 'c1' }) });

afterEach(() => {
  mundo.perfil = 'gestao';
  vi.clearAllMocks();
});

describe('baixar a planilha', () => {
  it.each(['broker', 'comercial', 'juridico', null])('%s: 404 sem ler nada', async (perfil) => {
    mundo.perfil = perfil;
    expect((await baixar()).status).toBe(404);
    expect(carregarConferencia).not.toHaveBeenCalled();
  });

  it('conferência que não existe: 404', async () => {
    vi.mocked(carregarConferencia).mockResolvedValue(null);
    expect((await baixar()).status).toBe(404);
  });

  it('entrega um Excel, com nome de arquivo limpo e sem guardar em cache', async () => {
    vi.mocked(carregarConferencia).mockResolvedValue(RESUMO);
    const r = await baixar();
    expect(r.status).toBe(200);
    expect(r.headers.get('content-disposition')).toMatch(
      /^attachment; filename="lista-nova-x-1-conferida-\d{4}-\d{2}-\d{2}\.xlsx"$/,
    );
    expect(r.headers.get('cache-control')).toBe('private, no-store');
    // "PK": todo .xlsx é um zip.
    expect([...new Uint8Array(await r.arrayBuffer()).slice(0, 2)]).toEqual([0x50, 0x4b]);
  });

  it('o banco falhou: frase simples, sem o erro cru', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(carregarConferencia).mockResolvedValue(RESUMO);
    vi.mocked(lerParaExportar).mockRejectedValueOnce(new Error('statement timeout'));
    const r = await baixar();
    expect(r.status).toBe(500);
    expect(await r.text()).not.toMatch(/timeout/);
    expect(log).toHaveBeenCalled();
  });
});
