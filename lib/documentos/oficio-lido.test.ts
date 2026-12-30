import { beforeEach, describe, expect, it, vi } from 'vitest';

/** O ofício que a IA leu vira documento da operação. Storage e banco simulados, dados inventados. */

const EU = 'eu';
const OP = 'op-1';
const CAMINHO = 'rascunhos/eu/00000000-0000-4000-8000-000000000001.pdf';
const AGORA = Date.parse('2026-12-30T12:00:00Z');
const PDF = new TextEncoder().encode('%PDF-1.7 inventado');

const mundo = vi.hoisted(() => ({
  arquivos: {} as Record<string, { bytes: Uint8Array; criado: string }>,
  linhas: [] as Record<string, unknown>[],
  erroAoGravar: null as { message: string } | null,
  erroAoMover: null as { message: string } | null,
}));

vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    storage: {
      from: () => ({
        download: async (c: string) =>
          mundo.arquivos[c]
            ? { data: new Blob([mundo.arquivos[c].bytes as BlobPart]), error: null }
            : { data: null, error: { message: 'Object not found' } },
        move: async (de: string, para: string) => {
          if (mundo.erroAoMover) return { data: null, error: mundo.erroAoMover };
          mundo.arquivos[para] = mundo.arquivos[de];
          delete mundo.arquivos[de];
          return { data: { message: 'ok' }, error: null };
        },
        remove: async (cs: string[]) => {
          for (const c of cs) delete mundo.arquivos[c];
          return { data: [], error: null };
        },
        list: async (pasta: string) => {
          const dentro = Object.keys(mundo.arquivos).filter((c) => c.startsWith(`${pasta}/`));
          const nomes = new Set(dentro.map((c) => c.slice(pasta.length + 1).split('/')[0]));
          return {
            data: [...nomes].map((name) => {
              const a = mundo.arquivos[`${pasta}/${name}`];
              return { name, id: a ? name : null, created_at: a?.criado ?? null };
            }),
            error: null,
          };
        },
      }),
    },
  }),
}));

import { guardarOficioNaOperacao, limparOficiosEsquecidos } from './oficio-lido';

const pessoa = {
  from: () => ({
    insert: async (linha: Record<string, unknown>) => {
      if (!mundo.erroAoGravar) mundo.linhas.push(linha);
      return { error: mundo.erroAoGravar };
    },
  }),
} as never;

const guardar = (oficio: unknown, userId = EU) =>
  guardarOficioNaOperacao({ supabase: pessoa, userId, operacaoId: OP, oficio });

beforeEach(() => {
  Object.assign(mundo, {
    arquivos: { [CAMINHO]: { bytes: PDF, criado: '2026-12-30T11:00:00Z' } },
    linhas: [],
    erroAoGravar: null,
    erroAoMover: null,
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('guardarOficioNaOperacao', () => {
  it('o PDF sai do rascunho e vira o ofício da operação', async () => {
    expect(await guardar({ caminho: CAMINHO, nome: 'Ofício Maria.pdf' })).toBe(true);
    expect(mundo.linhas).toHaveLength(1);
    expect(mundo.linhas[0]).toMatchObject({
      operacao_id: OP,
      tipo: 'oficio_requisitorio',
      nome_original: 'Ofício Maria.pdf',
      mime_type: 'application/pdf',
      tamanho_bytes: PDF.length,
      uploaded_by: EU,
    });
    const destino = mundo.linhas[0].storage_path as string;
    expect(destino).toMatch(/^op-1\/oficio_requisitorio_\d+\.pdf$/);
    expect(Object.keys(mundo.arquivos)).toEqual([destino]);
  });

  it('arquivo de outra pessoa não entra, e fica onde estava', async () => {
    expect(await guardar({ caminho: CAMINHO, nome: 'a.pdf' }, 'outra')).toBe(false);
    expect(mundo.linhas).toEqual([]);
    expect(Object.keys(mundo.arquivos)).toEqual([CAMINHO]);
  });

  it('caminho de um documento de operação não entra', async () => {
    expect(await guardar({ caminho: 'op-2/oficio_requisitorio_1.pdf', nome: 'a.pdf' })).toBe(false);
  });

  it('arquivo que já saiu (rascunho velho): avisa que não foi, sem derrubar', async () => {
    mundo.arquivos = {};
    expect(await guardar({ caminho: CAMINHO, nome: 'a.pdf' })).toBe(false);
    expect(mundo.linhas).toEqual([]);
  });

  it('o que não é PDF não entra', async () => {
    mundo.arquivos[CAMINHO].bytes = new TextEncoder().encode('<html>');
    expect(await guardar({ caminho: CAMINHO, nome: 'a.pdf' })).toBe(false);
    expect(mundo.linhas).toEqual([]);
  });

  it('não moveu: não grava linha de documento sem arquivo', async () => {
    mundo.erroAoMover = { message: 'x' };
    expect(await guardar({ caminho: CAMINHO, nome: 'a.pdf' })).toBe(false);
    expect(mundo.linhas).toEqual([]);
  });

  it('não gravou a linha: não deixa arquivo solto na pasta da operação', async () => {
    mundo.erroAoGravar = { message: 'x' };
    expect(await guardar({ caminho: CAMINHO, nome: 'a.pdf' })).toBe(false);
    expect(mundo.arquivos).toEqual({});
  });

  it.each([null, {}, { caminho: 1, nome: 'a' }, { caminho: CAMINHO, nome: ' ' }])(
    'entrada estragada (%j) não entra',
    async (ruim) => {
      expect(await guardar(ruim)).toBe(false);
      expect(mundo.linhas).toEqual([]);
    },
  );
});

describe('limparOficiosEsquecidos', () => {
  it('apaga só o que passou de um dia, de todo mundo, e não toca em operação', async () => {
    mundo.arquivos = {
      'rascunhos/eu/a.pdf': { bytes: PDF, criado: '2026-12-29T11:59:00Z' },
      'rascunhos/eu/b.pdf': { bytes: PDF, criado: '2026-12-29T12:01:00Z' },
      'rascunhos/outra/c.pdf': { bytes: PDF, criado: '2026-12-01T00:00:00Z' },
      'op-1/oficio_requisitorio_1.pdf': { bytes: PDF, criado: '2026-01-01T00:00:00Z' },
    };
    expect(await limparOficiosEsquecidos(AGORA)).toBe(2);
    expect(Object.keys(mundo.arquivos).sort()).toEqual([
      'op-1/oficio_requisitorio_1.pdf',
      'rascunhos/eu/b.pdf',
    ]);
  });
});
