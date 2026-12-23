import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTOS_DE_OUTRO } from '@/lib/autos/acesso';

/**
 * As ações dos autos usam a chave do servidor: se alguma esquecer a conferência
 * do advogado, a RLS não segura. Banco simulado, números inventados (ano 2099).
 */
const MEU = '0000001-11.2099.4.05.0001';
const DE_OUTRO = '0000002-22.2099.4.05.0001';
const digitos = (n: string) => n.replace(/\D/g, '');

const mundo = vi.hoisted(() => ({
  role: 'juridico',
  filtros: [] as [string, unknown][],
  mexeu: [] as string[],
  numeroDaLeitura: '',
}));

vi.mock('next/server', () => ({ after: () => undefined }));
vi.mock('@/lib/ia/client', () => ({ iaConfigurada: () => true }));
vi.mock('@/lib/auth/roles', () => ({
  exigirPerfil: async (permitidos: readonly string[]) =>
    permitidos.includes(mundo.role)
      ? { ok: true, userId: 'eu', role: mundo.role }
      : { ok: false, error: 'Sem permissão para esta ação.' },
}));
vi.mock('@/lib/autos/guardar', () => ({
  BUCKET_AUTOS: 'autos',
  LENDO_VALE_MS: 1,
  pegarParaLer: async () => {
    mundo.mexeu.push('ler');
    return true;
  },
  rodarLeitura: async () => undefined,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (tabela: string) => {
      if (tabela === 'operacoes') {
        const q = {
          select: () => q,
          eq: (coluna: string, valor: unknown) => {
            mundo.filtros.push([coluna, valor]);
            return q;
          },
          returns: async () => ({ data: [{ numero_processo: MEU }], error: null }),
        };
        return q;
      }
      mundo.mexeu.push(`lista ${tabela}`);
      const q = {
        select: () => q,
        eq: () => q,
        neq: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return q;
    },
  }),
}));
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        insert: async () => {
          mundo.mexeu.push('criar');
          return { error: null };
        },
        maybeSingle: async () => ({
          data: {
            numero_processo: mundo.numeroDaLeitura,
            arquivos: [{ nome: 'autos.pdf', caminho: 'x/1.pdf', bytes: 1 }],
          },
          error: null,
        }),
      };
      return q;
    },
    storage: {
      from: () => ({
        createSignedUploadUrl: async () => ({ data: { token: 't' }, error: null }),
        createSignedUrl: async () => {
          mundo.mexeu.push('abrir');
          return { data: { signedUrl: 'https://exemplo.test/x' }, error: null };
        },
      }),
    },
  }),
}));

import {
  abrirAutos,
  autosDoProcesso,
  comecarLeitura,
  prepararEnvio,
  revisarParecer,
} from './actions';

const enviar = (numero: string) =>
  prepararEnvio({ numero, arquivos: [{ nome: 'autos.pdf', bytes: 10 }] });

beforeEach(() => {
  mundo.role = 'juridico';
  mundo.filtros = [];
  mundo.mexeu = [];
  mundo.numeroDaLeitura = digitos(DE_OUTRO);
});

describe('jurídico e os autos de processo de outro advogado', () => {
  const recusa = { ok: false, error: AUTOS_DE_OUTRO };

  it('não envia, não manda ler, não abre e não carrega', async () => {
    expect(await enviar(DE_OUTRO)).toEqual(recusa);
    expect(await comecarLeitura('leitura')).toEqual(recusa);
    expect(await abrirAutos('leitura', 0)).toEqual(recusa);
    expect(await autosDoProcesso(DE_OUTRO)).toEqual({ pode: false });
    expect(mundo.mexeu).toEqual([]);
    expect(mundo.filtros).toEqual(Array(4).fill(['juridico_id', 'eu']));
  });
});

describe('quem pode continua podendo', () => {
  it.each([
    ['juridico', MEU],
    ['gestao', DE_OUTRO],
    ['admin', DE_OUTRO],
  ])('%s envia, manda ler, abre e carrega', async (role, numero) => {
    mundo.role = role;
    mundo.numeroDaLeitura = digitos(numero);
    expect((await enviar(numero)).ok).toBe(true);
    expect((await comecarLeitura('leitura')).ok).toBe(true);
    expect((await abrirAutos('leitura', 0)).ok).toBe(true);
    expect(await autosDoProcesso(numero)).toEqual({
      pode: true,
      podeAprovar: role === 'admin',
      autos: null,
    });
    expect(mundo.mexeu).toEqual(['criar', 'ler', 'abrir', 'lista autos_leituras']);
  });
});

describe('revisarParecer', () => {
  it.each(['juridico', 'gestao'])('%s não decide fora da operação', async (role) => {
    mundo.role = role;
    expect((await revisarParecer('leitura', 'aprovado', 'Pode comprar.')).ok).toBe(false);
  });
});
