import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A leitura automática gasta saldo da IA e da Judit. Em produção ela só roda
 * com a chave de ligar E o segredo do cron; no computador do Mateo, só com o
 * segredo (o endereço não serve de prova: no `next dev` ele é sempre
 * localhost). O portão em si tem bateria completa em ../indices.
 */

vi.mock('@/lib/supabase/service', () => ({ createServiceClient: vi.fn(() => ({})) }));
vi.mock('@/lib/ia/client', () => ({ iaConfigurada: () => true }));
vi.mock('@/lib/triagem/tribunal', () => ({
  consultarTribunal: vi.fn(),
  consultasDoDia: vi.fn(async () => 0),
  juditConfigurada: () => true,
  juditSemSaldo: vi.fn(async () => false),
  limiteDoDia: () => 5,
  SEM_DADOS: 'sem dados',
}));
vi.mock('@/lib/triagem/fila-leitura', () => ({
  bancoDaVolta: vi.fn(() => ({})),
  proximosDaFila: vi.fn(async () => []),
  olharNoDiario: vi.fn(),
  publicacaoNovaNoDiario: vi.fn(),
  rodarVolta: vi.fn(async () => ({
    parou: 'acabou',
    lidos: [],
    gastoDia: 0,
    limiteUsd: 4,
    prontos: 0,
    meta: 16,
  })),
}));

vi.mock('@/lib/contato/automatico', () => ({
  contatoAutomaticoLigado: vi.fn(() => true),
  contatoDosBons: vi.fn(async (_sb: unknown, numeros: string[]) =>
    numeros.map((numero) => ({ numero, encontrado: true })),
  ),
}));

const { rodarVolta, proximosDaFila } = await import('@/lib/triagem/fila-leitura');
const { contatoDosBons, contatoAutomaticoLigado } = await import('@/lib/contato/automatico');
const { GET } = await import('./route');

const SEGREDO = 'c'.repeat(64);
const autorizado = { headers: { authorization: `Bearer ${SEGREDO}` } };

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', SEGREDO);
  vi.stubEnv('LEITURA_META_PRONTOS', '16');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('leitura automática: portão', () => {
  it('em produção, sem a chave de ligar → 404 e não gasta, mesmo com o segredo', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const r = await GET(new Request('https://rgt.example/api/cron/leitura', autorizado));
    expect(r.status).toBe(404);
    expect(rodarVolta).not.toHaveBeenCalled();
  });

  it('em produção ligada, sem o segredo → 401 e não gasta', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('LEITURA_AUTOMATICA_LIGADA', '1');
    const r = await GET(new Request('https://rgt.example/api/cron/leitura'));
    expect(r.status).toBe(401);
    expect(rodarVolta).not.toHaveBeenCalled();
  });

  it('em produção ligada e com o segredo → roda', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('LEITURA_AUTOMATICA_LIGADA', '1');
    const r = await GET(new Request('https://rgt.example/api/cron/leitura', autorizado));
    expect(r.status).toBe(200);
    expect(rodarVolta).toHaveBeenCalledOnce();
  });

  it('no computador também exige o segredo', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect((await GET(new Request('http://localhost:3001/api/cron/leitura'))).status).toBe(401);
    expect(rodarVolta).not.toHaveBeenCalled();
    expect(
      (await GET(new Request('http://localhost:3001/api/cron/leitura', autorizado))).status,
    ).toBe(200);
  });

  it('simular=1 não lê nada', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const r = await GET(
      new Request('http://localhost:3001/api/cron/leitura?simular=1', autorizado),
    );
    expect(await r.json()).toMatchObject({ simulacao: true });
    expect(proximosDaFila).toHaveBeenCalledOnce();
    expect(rodarVolta).not.toHaveBeenCalled();
  });

  it('o teto da leitura automática fica abaixo do total do dia', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('TRIAGEM_LIMITE_USD_DIA', '2');
    vi.stubEnv('LEITURA_LIMITE_USD_DIA', '4');
    await GET(new Request('http://localhost:3001/api/cron/leitura', autorizado));
    expect(vi.mocked(rodarVolta).mock.calls[0][1].limiteUsdDia).toBe(2);
  });

  it('erro inesperado → 500 sem vazar a mensagem', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.mocked(rodarVolta).mockRejectedValueOnce(new Error('processo_triagens: coluna x'));
    const r = await GET(new Request('http://localhost:3001/api/cron/leitura', autorizado));
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain('coluna');
  });
});

describe('leitura automática: contato de quem sai "Vale ligar"', () => {
  const volta = (lidos: { numero: string; decisao: string | null }[]) => ({
    parou: 'acabou',
    lidos,
    gastoDia: 0,
    limiteUsd: 4,
    prontos: 0,
    meta: 16,
  });

  it('busca o contato só dos "Vale ligar" da volta', async () => {
    vi.mocked(rodarVolta).mockResolvedValueOnce(
      volta([
        { numero: '1', decisao: 'BOM' },
        { numero: '2', decisao: 'DESCARTAR' },
        { numero: '3', decisao: 'ACOMPANHAR' },
        { numero: '4', decisao: null },
      ]) as never,
    );
    const r = await GET(new Request('http://localhost/api/cron/leitura', autorizado));
    expect(r.status).toBe(200);
    expect(vi.mocked(contatoDosBons).mock.calls[0][1]).toEqual(['1']);
    expect((await r.json()).contatos).toHaveLength(1);
  });

  it('nenhum "Vale ligar": não chama a Credilink', async () => {
    vi.mocked(rodarVolta).mockResolvedValueOnce(
      volta([{ numero: '2', decisao: 'DESCARTAR' }]) as never,
    );
    await GET(new Request('http://localhost/api/cron/leitura', autorizado));
    const chamadas = vi.mocked(contatoDosBons).mock.calls;
    expect(chamadas.length === 0 || chamadas[0][1].length === 0).toBe(true);
  });

  it('Credilink desligada: a volta segue sem contato', async () => {
    vi.mocked(contatoAutomaticoLigado).mockReturnValueOnce(false);
    vi.mocked(rodarVolta).mockResolvedValueOnce(volta([{ numero: '1', decisao: 'BOM' }]) as never);
    const r = await GET(new Request('http://localhost/api/cron/leitura', autorizado));
    expect(r.status).toBe(200);
    expect(contatoDosBons).not.toHaveBeenCalled();
  });

  it('contato=0 na chamada: não busca nem gasta', async () => {
    vi.mocked(rodarVolta).mockResolvedValueOnce(volta([{ numero: '1', decisao: 'BOM' }]) as never);
    const r = await GET(new Request('http://localhost/api/cron/leitura?contato=0', autorizado));
    expect(r.status).toBe(200);
    expect(contatoDosBons).not.toHaveBeenCalled();
  });

  it('a Credilink falha: a leitura não perde o resultado', async () => {
    vi.mocked(contatoDosBons).mockRejectedValueOnce(new Error('rede'));
    vi.mocked(rodarVolta).mockResolvedValueOnce(volta([{ numero: '1', decisao: 'BOM' }]) as never);
    const r = await GET(new Request('http://localhost/api/cron/leitura', autorizado));
    expect(r.status).toBe(200);
    expect((await r.json()).lidos).toHaveLength(1);
  });
});
