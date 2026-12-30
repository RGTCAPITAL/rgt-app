import { beforeEach, describe, expect, it, vi } from 'vitest';

/** O que acontece com o PDF depois que a IA lê (ou não consegue ler). Tudo simulado. */

const CAMINHO = 'rascunhos/eu/00000000-0000-4000-8000-000000000001.pdf';
const mundo = vi.hoisted(() => ({
  role: 'comercial',
  arquivos: new Map<string, string>(),
  depois: [] as (() => unknown)[],
  extrair: (async () => ({})) as () => Promise<unknown>,
  revisao: { documentoReconhecido: true, campos: [{}], avisos: [] } as Record<string, unknown>,
}));

vi.mock('next/server', () => ({ after: (f: () => unknown) => void mundo.depois.push(f) }));
vi.mock('@/lib/auth/roles', () => ({
  exigirPerfil: async () => ({ ok: true, userId: 'eu', role: mundo.role }),
}));
vi.mock('@/lib/ia/client', () => {
  class IAError extends Error {
    constructor(
      m: string,
      readonly status?: number,
    ) {
      super(m);
    }
  }
  return { IAError, TAMANHO_MAX_BYTES: 10 * 1024 * 1024, iaConfigurada: () => true };
});
vi.mock('@/lib/ia/extrair-oficio', () => ({ extrairOficio: () => mundo.extrair() }));
vi.mock('@/lib/ia/resolver', () => ({ montarRevisao: () => mundo.revisao }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ returns: async () => ({ data: [] }) }) }) }),
  }),
}));
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    storage: {
      from: () => ({
        download: async (c: string) => ({ data: new Blob([mundo.arquivos.get(c)!]), error: null }),
        remove: async (cs: string[]) => {
          for (const c of cs) mundo.arquivos.delete(c);
          return { data: [], error: null };
        },
      }),
    },
  }),
}));

import { IAError } from '@/lib/ia/client';
import { descartarOficio, extrairDoOficio } from './ia-actions';

async function ler(caminho = CAMINHO) {
  const r = await extrairDoOficio({ caminho });
  for (const f of mundo.depois.splice(0)) await f();
  return r;
}

beforeEach(() => {
  mundo.role = 'comercial';
  mundo.arquivos = new Map([[CAMINHO, '%PDF-1.7 inventado']]);
  mundo.depois = [];
  mundo.extrair = async () => ({ extracao: {}, tokensEntrada: 1, tokensSaida: 1 });
  mundo.revisao = { documentoReconhecido: true, campos: [{}], avisos: [] };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('extrairDoOficio: o que fica guardado', () => {
  it('leu: o PDF continua guardado para a operação', async () => {
    expect(await ler()).toMatchObject({ ok: true, guardado: CAMINHO });
    expect(mundo.arquivos.has(CAMINHO)).toBe(true);
  });

  it.each([400, 429, 500, 529, undefined])('a IA falhou (%s): o PDF fica', async (status) => {
    mundo.extrair = async () => {
      throw new IAError('Erro na API', status);
    };
    expect(await ler()).toMatchObject({ ok: false, guardado: CAMINHO });
    expect(mundo.arquivos.has(CAMINHO)).toBe(true);
  });

  it('é ofício, mas sem nenhum campo aproveitável: o PDF fica', async () => {
    mundo.revisao = { documentoReconhecido: true, campos: [], avisos: [] };
    expect(await ler()).toMatchObject({ ok: false, guardado: CAMINHO });
  });

  it('não é um ofício: não guarda', async () => {
    mundo.revisao = { documentoReconhecido: false, campos: [], avisos: [] };
    const r = await ler();
    expect(r.ok).toBe(false);
    expect(r.guardado).toBeUndefined();
    expect(mundo.arquivos.has(CAMINHO)).toBe(false);
  });

  it('não é PDF: não guarda', async () => {
    mundo.arquivos.set(CAMINHO, '<html>');
    expect((await ler()).guardado).toBeUndefined();
    expect(mundo.arquivos.has(CAMINHO)).toBe(false);
  });

  it('parceiro externo: segue como sempre, o PDF sai depois de lido', async () => {
    mundo.role = 'broker';
    const r = await ler();
    expect(r.ok).toBe(true);
    expect(r.guardado).toBeUndefined();
    expect(mundo.arquivos.has(CAMINHO)).toBe(false);
  });
});

describe('descartarOficio', () => {
  it('apaga o da própria pessoa', async () => {
    await descartarOficio({ caminho: CAMINHO });
    expect(mundo.arquivos.size).toBe(0);
  });

  it.each([
    'rascunhos/outra/00000000-0000-4000-8000-000000000001.pdf',
    'op-1/oficio_requisitorio_1.pdf',
  ])('não apaga %s', async (caminho) => {
    mundo.arquivos.set(caminho, '%PDF-');
    await descartarOficio({ caminho });
    expect(mundo.arquivos.has(caminho)).toBe(true);
  });
});
