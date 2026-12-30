import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Conferir o papel que acabou de ser anexado. O envio já foi feito: nada aqui
 * pode derrubá-lo. Banco simulado, dados inventados.
 */

const mundo = vi.hoisted(() => ({
  baixou: [] as string[],
  gravou: [] as Record<string, unknown>[],
  erroAoBaixar: null as Error | null,
  trava: false,
}));

vi.mock('./ler-papel', () => ({
  lerPapel: vi.fn(async () => ({ lido: true, avisos: ['X.'], validaAte: '2027-01-29' })),
}));
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    storage: {
      from: () => ({
        download: async (caminho: string) => {
          if (mundo.trava) await new Promise(() => {});
          mundo.baixou.push(caminho);
          return mundo.erroAoBaixar
            ? { data: null, error: mundo.erroAoBaixar }
            : { data: new Blob(['%PDF']), error: null };
        },
      }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { cedente_nome: 'Credora Teste', cedente_cpf: '52998224725' },
            error: null,
          }),
        }),
      }),
      upsert: async (linha: Record<string, unknown>) => {
        mundo.gravou.push(linha);
        return { error: null };
      },
    }),
  }),
}));

import { guardarPapel } from './guardar-papel';
import { lerPapel } from './ler-papel';

const DOC = {
  id: 'doc-1',
  operacaoId: 'op-1',
  tipo: 'certidao_civel_tj_estadual',
  caminho: 'op-1/x.pdf',
  mime: 'application/pdf',
};

beforeEach(() => {
  Object.assign(mundo, { baixou: [], gravou: [], erroAoBaixar: null, trava: false });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('guardarPapel', () => {
  it('lê com os dados do credor e grava o que viu', async () => {
    await guardarPapel(DOC);
    expect(vi.mocked(lerPapel).mock.lastCall?.[1]).toEqual({
      tipo: DOC.tipo,
      cpf: '52998224725',
      nome: 'Credora Teste',
    });
    expect(mundo.gravou).toEqual([
      {
        documento_id: 'doc-1',
        operacao_id: 'op-1',
        lido: true,
        avisos: ['X.'],
        valida_ate: '2027-01-29',
      },
    ]);
  });

  it('foto: nem baixa, e grava que não leu', async () => {
    await guardarPapel({ ...DOC, mime: 'image/jpeg' });
    expect(mundo.baixou).toEqual([]);
    expect(mundo.gravou).toMatchObject([{ lido: false, avisos: [], valida_ate: null }]);
  });

  it('o RG e os diversos não passam por aqui', async () => {
    for (const tipo of ['rg', 'diversos_certidoes']) await guardarPapel({ ...DOC, tipo });
    expect(mundo.gravou).toEqual([]);
  });

  it('não baixou: não grava nada e não lança', async () => {
    mundo.erroAoBaixar = new Error('fora do ar');
    await expect(guardarPapel(DOC)).resolves.toBeUndefined();
    expect(mundo.gravou).toEqual([]);
  });

  it('demorou mais de 10 segundos: solta a pessoa', async () => {
    vi.useFakeTimers();
    mundo.trava = true;
    const envio = guardarPapel(DOC);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(envio).resolves.toBeUndefined();
  });
});
