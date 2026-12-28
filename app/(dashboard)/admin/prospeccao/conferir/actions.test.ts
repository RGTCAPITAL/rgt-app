import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LINHAS_POR_ENVIO,
  MAX_LINHAS,
  type LinhaPlanilha,
  type Situacao,
} from '@/lib/conferencia/tipos';

/**
 * Os cliques de verdade contra um banco de mentira. O que se confere: só admin
 * e gestão passam, dado torto não chega ao banco, e o erro do banco nunca
 * aparece na tela.
 */

type Chamada = { tabela: string; passos: [string, ...unknown[]][] };
type Resposta = { data?: unknown; error?: { code?: string; message: string } | null };

const mundo = vi.hoisted(() => ({
  perfil: 'gestao' as string | null,
  chamadas: [] as { tabela: string; passos: [string, ...unknown[]][] }[],
  respostas: [] as { data?: unknown; error?: { code?: string; message: string } | null }[],
  rpc: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/conferencia/andar', () => ({ andarDepois: vi.fn() }));
vi.mock('@/lib/auth/roles', () => ({
  exigirPerfil: vi.fn(async (aceitos: string[]) =>
    mundo.perfil && aceitos.includes(mundo.perfil)
      ? { ok: true, userId: 'eu', role: mundo.perfil }
      : { ok: false, error: 'Sem permissão' },
  ),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc: mundo.rpc }) }));
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    from: (tabela: string) => {
      const chamada: Chamada = { tabela, passos: [] };
      mundo.chamadas.push(chamada);
      const consulta: unknown = new Proxy(
        {},
        {
          get: (_, metodo: string) => {
            if (metodo === 'then') {
              const r = { data: null, error: null, ...mundo.respostas.shift() };
              return (ok: (v: unknown) => unknown) => Promise.resolve(r).then(ok);
            }
            return (...args: unknown[]) => (chamada.passos.push([metodo, ...args]), consulta);
          },
        },
      );
      return consulta;
    },
  }),
}));

const { andarDepois } = await import('@/lib/conferencia/andar');
const acoes = await import('./actions');

const ID = '11111111-1111-4111-8111-111111111111';
const LINHA: LinhaPlanilha = {
  numero: '99999990120258020001',
  origem: null,
  valor: 1234.56,
  orcamento: 2027,
  natureza: 'Alimentar',
  original: ['x', 1, null],
};
const responder = (...r: Resposta[]) => mundo.respostas.push(...r);
const passo = (i: number, metodo: string) =>
  mundo.chamadas[i]!.passos.filter(([m]) => m === metodo).map(([, ...args]) => args);
const CRU = { message: 'duplicate key value violates unique constraint "x"' };

beforeEach(() => {
  mundo.perfil = 'gestao';
  mundo.chamadas.length = 0;
  mundo.respostas.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  mundo.rpc.mockReset();
});

const TODAS: [string, () => Promise<{ ok: boolean }>][] = [
  ['criar', () => acoes.criarConferencia({ nome: 'Lista', colunas: ['A'] })],
  ['enviar', () => acoes.enviarLinhas({ id: ID, inicio: 0, linhas: [LINHA] })],
  ['iniciar', () => acoes.iniciarConferencia(ID)],
  ['tentar de novo', () => acoes.tentarDeNovo(ID)],
  ['apagar', () => acoes.apagarConferencia(ID)],
  ['mandar para o Banco', () => acoes.mandarParaBanco(ID, ['livre'])],
];

describe('quem pode', () => {
  it.each(TODAS)('%s: broker, comercial, jurídico e deslogado não passam', async (_n, chamar) => {
    for (const perfil of ['broker', 'comercial', 'juridico', null]) {
      mundo.perfil = perfil;
      expect(await chamar()).toEqual({ ok: false, error: 'Sem permissão' });
    }
    expect(mundo.chamadas).toHaveLength(0);
    expect(mundo.rpc).not.toHaveBeenCalled();
    expect(andarDepois).not.toHaveBeenCalled();
  });

  it.each(TODAS)('%s: o erro do banco não aparece na tela', async (_n, chamar) => {
    responder(...Array.from({ length: 5 }, () => ({ error: CRU })));
    mundo.rpc.mockResolvedValue({ data: null, error: CRU });
    const r = (await chamar()) as { ok: boolean; error?: string };
    expect(r.ok).toBe(false);
    expect(r.error).not.toMatch(/duplicate|constraint/);
    expect(console.error).toHaveBeenCalled();
  });
});

describe('criarConferencia', () => {
  it('limpa só a sobra velha da própria pessoa e cria no nome dela', async () => {
    responder({}, { data: { id: ID } });
    expect(await acoes.criarConferencia({ nome: '  Lista  ', colunas: ['A', 'B'] })).toEqual({
      ok: true,
      id: ID,
    });
    expect(passo(0, 'eq')).toEqual([
      ['status', 'montando'],
      ['criado_por', 'eu'],
    ]);
    const limite = Date.parse(passo(0, 'lt')[0]![1] as string);
    expect(Date.now() - limite).toBeGreaterThanOrEqual(60 * 60_000);
    expect(passo(1, 'insert')).toEqual([
      [{ nome: 'Lista', colunas: ['A', 'B'], criado_por: 'eu' }],
    ]);
  });

  it.each([
    ['nome vazio', { nome: '   ', colunas: ['A'] }],
    ['nome enorme', { nome: 'x'.repeat(201), colunas: ['A'] }],
    ['sem colunas', { nome: 'Lista', colunas: [] }],
  ])('%s: recusa', async (_n, p) => {
    expect((await acoes.criarConferencia(p)).ok).toBe(false);
    expect(mundo.chamadas).toHaveLength(0);
  });
});

describe('enviarLinhas', () => {
  const enviar = (p: Partial<Parameters<typeof acoes.enviarLinhas>[0]>) =>
    acoes.enviarLinhas({ id: ID, inicio: 0, linhas: [LINHA], ...p });

  it('grava na posição da planilha, e repetir o pedaço não duplica', async () => {
    responder({ data: { id: ID } });
    expect(await enviar({ inicio: 400, linhas: [LINHA, LINHA] })).toEqual({ ok: true });
    const [linhas, opcoes] = passo(1, 'upsert')[0] as [Record<string, unknown>[], object];
    expect(linhas.map((l) => [l.conferencia_id, l.ordem, l.status, l.situacao])).toEqual([
      [ID, 400, 'pendente', null],
      [ID, 401, 'pendente', null],
    ]);
    expect(opcoes).toEqual({ onConflict: 'conferencia_id,ordem', ignoreDuplicates: true });
  });

  it('de fora de Alagoas: já entra respondida, sem consultar', async () => {
    responder({ data: { id: ID } });
    await enviar({ linhas: [{ ...LINHA, numero: '99999990120254058000' }] });
    const [linhas] = passo(1, 'upsert')[0] as [Record<string, unknown>[]];
    expect(linhas[0]).toMatchObject({ status: 'feito', situacao: 'outro_tribunal' });
  });

  it('só na conferência da própria pessoa que ainda está subindo', async () => {
    responder({ data: null });
    expect((await enviar({})).ok).toBe(false);
    expect(passo(0, 'eq')).toEqual([
      ['id', ID],
      ['status', 'montando'],
      ['criado_por', 'eu'],
    ]);
    expect(mundo.chamadas).toHaveLength(1);
  });

  it('tira o caractere nulo, que o banco recusa', async () => {
    responder({ data: { id: ID } });
    await enviar({ linhas: [{ ...LINHA, original: ['a\0b'] }] });
    const [linhas] = passo(1, 'upsert')[0] as [Record<string, unknown>[]];
    expect(linhas[0]!.original).toEqual(['ab']);
  });

  it.each([
    ['número curto', { linhas: [{ ...LINHA, numero: '123' }] }],
    ['valor negativo', { linhas: [{ ...LINHA, valor: -1 }] }],
    ['valor que não é número', { linhas: [{ ...LINHA, valor: Number.NaN }] }],
    ['nenhuma linha', { linhas: [] }],
    ['linhas demais no pedaço', { linhas: Array(LINHAS_POR_ENVIO + 1).fill(LINHA) }],
    ['passou do limite da planilha', { inicio: MAX_LINHAS }],
    ['posição negativa', { inicio: -1 }],
    ['id torto', { id: 'x' }],
  ])('%s: recusa sem tocar no banco', async (_n, p) => {
    expect((await enviar(p)).ok).toBe(false);
    expect(mundo.chamadas).toHaveLength(0);
  });
});

describe('iniciarConferencia', () => {
  it('começa e já põe para andar', async () => {
    responder({ data: { status: 'montando', linhas: [{ count: 3 }] } });
    expect(await acoes.iniciarConferencia(ID)).toEqual({ ok: true });
    expect(passo(1, 'update')).toEqual([[{ status: 'andando' }]]);
    expect(andarDepois).toHaveBeenCalledOnce();
  });

  it('segundo clique: não mexe no estado', async () => {
    responder({ data: { status: 'pronta', linhas: [{ count: 3 }] } });
    expect(await acoes.iniciarConferencia(ID)).toEqual({ ok: true });
    expect(mundo.chamadas).toHaveLength(1);
  });

  it('nenhuma linha chegou: avisa em vez de fechar vazia', async () => {
    responder({ data: { status: 'montando', linhas: [{ count: 0 }] } });
    expect((await acoes.iniciarConferencia(ID)).ok).toBe(false);
    expect(andarDepois).not.toHaveBeenCalled();
  });

  it('de outra pessoa: não acha', async () => {
    responder({ data: null });
    expect((await acoes.iniciarConferencia(ID)).ok).toBe(false);
    expect(passo(0, 'eq')).toContainEqual(['criado_por', 'eu']);
    expect(andarDepois).not.toHaveBeenCalled();
  });
});

describe('tentarDeNovo', () => {
  it('só os que deram erro voltam, com as tentativas zeradas', async () => {
    responder({}, { data: [{ id: 'i' }] });
    expect(await acoes.tentarDeNovo(ID)).toEqual({ ok: true });
    expect(passo(0, 'update')).toEqual([[{ status: 'pendente', tentativas: 0 }]]);
    expect(passo(0, 'eq')).toContainEqual(['status', 'erro']);
    expect(passo(2, 'update')).toEqual([[{ status: 'andando', concluida_em: null }]]);
    expect(andarDepois).toHaveBeenCalledOnce();
  });

  it('nada para tentar: a conferência continua pronta', async () => {
    responder({}, { data: [] });
    expect(await acoes.tentarDeNovo(ID)).toEqual({ ok: true });
    expect(mundo.chamadas).toHaveLength(2);
    expect(andarDepois).not.toHaveBeenCalled();
  });
});

describe('mandarParaBanco', () => {
  it('devolve a conta do banco', async () => {
    mundo.rpc.mockResolvedValue({
      data: { novos: 2, ja_estavam: 1, sem_nome: 3, lote: 'conferida_1' },
      error: null,
    });
    expect(await acoes.mandarParaBanco(ID, ['livre', 'so_advogado'])).toEqual({
      ok: true,
      novos: 2,
      jaEstavam: 1,
      semNome: 3,
      lote: 'conferida_1',
    });
    expect(mundo.rpc).toHaveBeenCalledWith('conferencia_mandar_banco', {
      p_conferencia: ID,
      p_situacoes: ['livre', 'so_advogado'],
    });
  });

  it.each([
    ['vendido', ['credor_vendeu']],
    ['vendido no meio', ['livre', 'credor_vendeu']],
    ['em análise', ['em_analise']],
    ['nenhuma', []],
  ])('%s: recusa antes do banco', async (_n, situacoes) => {
    expect((await acoes.mandarParaBanco(ID, situacoes as Situacao[])).ok).toBe(false);
    expect(mundo.rpc).not.toHaveBeenCalled();
  });

  it('conferência apagada: diz isso', async () => {
    mundo.rpc.mockResolvedValue({ data: null, error: { code: 'P0002', message: 'x' } });
    expect(await acoes.mandarParaBanco(ID, ['livre'])).toEqual({
      ok: false,
      error: 'Não achei esta conferência. Atualize a página.',
    });
  });
});
