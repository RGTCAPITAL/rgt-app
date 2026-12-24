import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Apagar um documento. Quem decide se a pessoa pode é a RLS da tabela; o
 * arquivo só sai do Storage depois disso, inclusive o PDF que o servidor
 * guardou (sem dono). Banco simulado, dados inventados.
 */

type Doc = { operacao_id: string; storage_path: string; uploaded_by: string };

const CAMINHO = 'op-1/certidao_trabalhista_1.pdf';
const mundo = vi.hoisted(() => ({
  logado: true,
  doc: null as Doc | null,
  rlsDeixa: true,
  erroAoApagar: null as { message: string } | null,
  /** O arquivo tem dono (enviado pela tela) ou foi o servidor que guardou? */
  temDono: true,
  erroDoServidor: null as { message: string } | null,
  passos: [] as string[],
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    storage: {
      from: () => ({
        remove: async ([caminho]: string[]) => {
          mundo.passos.push(`servidor apagou ${caminho}`);
          return { data: [], error: mundo.erroDoServidor };
        },
      }),
    },
  }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: mundo.logado ? { id: 'eu' } : null } }) },
    from: () => {
      let apagando = false;
      const q = {
        select: () => q,
        eq: () => q,
        delete: () => {
          apagando = true;
          return q;
        },
        maybeSingle: async () => {
          if (!apagando) return { data: mundo.doc, error: null };
          if (mundo.erroAoApagar) return { data: null, error: mundo.erroAoApagar };
          if (!mundo.rlsDeixa) return { data: null, error: null };
          mundo.passos.push('linha apagada');
          return { data: { id: 'doc-1' }, error: null };
        },
      };
      return q;
    },
    storage: {
      from: () => ({
        // A política de DELETE do bucket: sem ser dono, não apaga nem dá erro.
        remove: async ([caminho]: string[]) => {
          if (!mundo.temDono) return { data: [], error: null };
          mundo.passos.push(`pessoa apagou ${caminho}`);
          return { data: [{ name: caminho }], error: null };
        },
      }),
    },
  }),
}));

import { deletarDocumento } from './documentos-actions';

beforeEach(() => {
  Object.assign(mundo, {
    logado: true,
    doc: { operacao_id: 'op-1', storage_path: CAMINHO, uploaded_by: 'eu' },
    rlsDeixa: true,
    erroAoApagar: null,
    temDono: true,
    erroDoServidor: null,
    passos: [],
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('deletarDocumento', () => {
  it('arquivo enviado pela tela: sai como a pessoa, sem usar o servidor', async () => {
    expect(await deletarDocumento('op-1', 'doc-1')).toEqual({ ok: true });
    expect(mundo.passos).toEqual(['linha apagada', `pessoa apagou ${CAMINHO}`]);
  });

  it('PDF guardado pelo servidor: também sai do Storage', async () => {
    mundo.temDono = false;
    expect(await deletarDocumento('op-1', 'doc-1')).toEqual({ ok: true });
    expect(mundo.passos).toEqual(['linha apagada', `servidor apagou ${CAMINHO}`]);
  });

  it('o arquivo não saiu nem pelo servidor: fica no log', async () => {
    mundo.temDono = false;
    mundo.erroDoServidor = { message: 'fora do ar' };
    expect(await deletarDocumento('op-1', 'doc-1')).toEqual({ ok: true });
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('ficou no Storage'),
      CAMINHO,
      'fora do ar',
    );
  });

  it.each<[string, Partial<typeof mundo>, RegExp]>([
    ['a RLS não deixou apagar a linha', { rlsDeixa: false }, /Sem permissão/],
    ['o banco falhou ao apagar a linha', { erroAoApagar: { message: 'caiu' } }, /caiu/],
    [
      'o documento é de outra operação',
      { doc: { operacao_id: 'op-2', storage_path: 'op-2/rg_1.pdf', uploaded_by: 'eu' } },
      /não pertence/,
    ],
    ['a pessoa não vê o documento', { doc: null }, /não encontrado/],
    ['a sessão expirou', { logado: false }, /Sessão expirada/],
  ])('%s: nada sai do Storage', async (_nome, muda, erro) => {
    // Sem dono: é o caso em que o servidor apagaria.
    Object.assign(mundo, { temDono: false }, muda);
    expect(await deletarDocumento('op-1', 'doc-1')).toEqual({
      ok: false,
      error: expect.stringMatching(erro),
    });
    expect(mundo.passos).toEqual([]);
  });
});
