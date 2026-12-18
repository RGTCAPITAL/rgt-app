import type { SupabaseClient } from '@supabase/supabase-js';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { rodarLeitura } from './guardar';

type Campos = Record<string, unknown>;

async function pdf(): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  d.addPage().drawText('HOMOLOGO os calculos no valor de R$ 1.000,00.');
  return d.save();
}

/** Banco de mentira: uma leitura, com o gasto do dia e os arquivos dados. */
function banco(o: { linha?: Campos; outrosHoje?: number; arquivo?: Uint8Array | null }) {
  const linha: Campos = {
    id: 'a',
    numero_processo: '08001234520164058000',
    arquivos: [{ nome: 'autos.pdf', caminho: 'a/1.pdf', bytes: 1 }],
    custo_usd: '0.00000',
    status: 'lendo',
    ...o.linha,
  };
  const sb = {
    from: () => ({
      select: (campos: string) =>
        campos === 'custo_usd'
          ? {
              gte: () => ({
                returns: async () => ({
                  data: [{ custo_usd: linha.custo_usd }, { custo_usd: o.outrosHoje ?? 0 }],
                  error: null,
                }),
              }),
            }
          : { eq: () => ({ single: async () => ({ data: { ...linha }, error: null }) }) },
      update: (c: Campos) => ({
        eq: async () => {
          Object.assign(linha, c);
          return { error: null };
        },
      }),
    }),
    storage: {
      from: () => ({
        download: async () =>
          o.arquivo
            ? { data: new Blob([o.arquivo as BlobPart]), error: null }
            : { data: null, error: new Error('não existe') },
      }),
    },
  } as unknown as SupabaseClient;
  return { sb, linha };
}

const resultado = { parecer: 'p' } as never;

beforeEach(() => vi.stubEnv('AUTOS_LIMITE_USD_DIA', '10'));
afterEach(() => vi.unstubAllEnvs());

it('leu: grava o resultado e soma o gasto com o da tentativa anterior', async () => {
  const { sb, linha } = banco({ arquivo: await pdf(), linha: { custo_usd: '0.50000' } });
  const ler = vi.fn(async () => ({ ok: true as const, custoUsd: 0.25, resultado }));
  await rodarLeitura(sb, 'a', ler);
  expect(linha).toMatchObject({ status: 'pronto', resultado, paginas: 1, custo_usd: 0.75 });
});

it('falhou: grava o motivo e só o que foi gasto, não a reserva', async () => {
  const { sb, linha } = banco({ arquivo: await pdf() });
  await rodarLeitura(sb, 'a', async () => ({ ok: false, custoUsd: 0.1, erro: 'caiu' }));
  expect(linha).toMatchObject({ status: 'erro', erro: 'caiu', custo_usd: 0.1 });
});

it('passou do dia: não chama a IA, devolve a reserva e não fala de gasto', async () => {
  const { sb, linha } = banco({ arquivo: await pdf(), outrosHoje: 10 });
  const ler = vi.fn();
  await rodarLeitura(sb, 'a', ler);
  expect(ler).not.toHaveBeenCalled();
  expect(linha).toMatchObject({ status: 'erro', custo_usd: 0 });
  expect(linha.erro).not.toMatch(/gasto|limite|custo|US\$/i);
});

it('arquivo que não chegou ou que não é PDF: erro claro, sem chamar a IA', async () => {
  const ler = vi.fn();
  const sumiu = banco({ arquivo: null });
  await rodarLeitura(sumiu.sb, 'a', ler);
  expect(sumiu.linha).toMatchObject({ status: 'erro', erro: expect.stringContaining('autos.pdf') });
  const ruim = banco({ arquivo: new TextEncoder().encode('isto não é um pdf') });
  await rodarLeitura(ruim.sb, 'a', ler);
  expect(ruim.linha).toMatchObject({ status: 'erro', erro: expect.stringContaining('não abriu') });
  expect(ler).not.toHaveBeenCalled();
});
