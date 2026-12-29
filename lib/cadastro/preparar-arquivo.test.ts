import { PDFDocument, StandardFonts } from 'pdf-lib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { ArquivoError, ERRO_FOTO, ERRO_PDF, prepararArquivo } from './preparar-arquivo';

const cor = (width: number, height: number, background = '#336699') =>
  sharp({ create: { width, height, channels: 4, background } });

/** Um PDF com `folhas` folhas e `linhas` linhas de texto em cada uma. */
async function pdf(folhas: number, linhas: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonte = await doc.embedFont(StandardFonts.Helvetica);
  for (let f = 1; f <= folhas; f++) {
    const folha = doc.addPage([595, 842]);
    for (let l = 0; l < linhas; l++)
      folha.drawText(`Folha ${f}, linha ${l}: texto inventado para o teste do cadastro`, {
        x: 40,
        y: 800 - l * 16,
        size: 11,
        font: fonte,
      });
  }
  return doc.save();
}

const bytesDe = (a: Awaited<ReturnType<typeof prepararArquivo>>): Buffer => {
  if (a.bloco.source.type !== 'base64') throw new Error('era para ir dentro do pedido');
  return Buffer.from(a.bloco.source.data, 'base64');
};

describe('foto', () => {
  it('foto grande é reduzida para o maior lado que a IA enxerga', async () => {
    const a = await prepararArquivo(await cor(4000, 3000).jpeg().toBuffer());
    expect(await sharp(bytesDe(a)).metadata()).toMatchObject({
      format: 'jpeg',
      width: 2576,
      height: 1932,
    });
    expect(a.tokens).toBe(4784);
    expect(a.escaneado).toBe(false);
  });

  it('foto pequena não é esticada', async () => {
    const a = await prepararArquivo(await cor(560, 280).png().toBuffer());
    expect(await sharp(bytesDe(a)).metadata()).toMatchObject({ width: 560, height: 280 });
    expect(a.tokens).toBe(20 * 10);
  });

  it('foto deitada pelo celular vai em pé', async () => {
    const deitada = await cor(800, 400).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const meta = await sharp(bytesDe(await prepararArquivo(deitada))).metadata();
    expect(meta).toMatchObject({ width: 400, height: 800 });
    expect(meta.orientation).toBeUndefined();
  });

  it('fundo transparente fica branco, não preto', async () => {
    const a = await prepararArquivo(await cor(100, 100, '#00000000').png().toBuffer());
    const { data } = await sharp(bytesDe(a)).raw().toBuffer({ resolveWithObject: true });
    expect(Math.min(...data)).toBeGreaterThan(250);
  });

  it('foto estragada dá um erro que a pessoa entende', async () => {
    const inteira = await cor(400, 400).jpeg().toBuffer();
    for (const ruim of [inteira.subarray(0, 60), new Uint8Array([1, 2, 3]), new Uint8Array()]) {
      const erro = await prepararArquivo(ruim).catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(ArquivoError);
      expect((erro as Error).message).toBe(ERRO_FOTO);
    }
  });
});

describe('PDF', () => {
  it('PDF com texto vai inteiro, do jeito que chegou', async () => {
    const original = await pdf(2, 12);
    const copia = Buffer.from(original);
    const a = await prepararArquivo(original);
    expect(a.bloco.type).toBe('document');
    expect(bytesDe(a).equals(copia)).toBe(true);
    expect(a.escaneado).toBe(false);
    expect(a.tokens).toBe(2 * (1568 + 3000));
  });

  it('PDF que chega como Buffer do Node não vai vazio', async () => {
    // Com memória só dele, como o readFile devolve: o leitor de PDF toma posse dela.
    const original = Buffer.from(new Uint8Array(await pdf(1, 12)).buffer);
    const copia = Buffer.from(original);
    expect(bytesDe(await prepararArquivo(original)).equals(copia)).toBe(true);
  });

  it('folha quase sem texto é figura: os números vão pedir "Confira"', async () => {
    expect((await prepararArquivo(await pdf(1, 1))).escaneado).toBe(true);
  });

  it('PDF comprido leva só as 6 primeiras folhas', async () => {
    const seis = await prepararArquivo(await pdf(6, 12));
    expect((await PDFDocument.load(bytesDe(seis))).getPageCount()).toBe(6);
    const oito = await prepararArquivo(await pdf(8, 12));
    expect((await PDFDocument.load(bytesDe(oito))).getPageCount()).toBe(6);
    expect(oito.tokens).toBe(seis.tokens);
  });

  it('PDF estragado pede foto ou print', async () => {
    const ruim = new TextEncoder().encode('%PDF-1.7 isto não é um PDF de verdade');
    const erro = await prepararArquivo(ruim).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ArquivoError);
    expect((erro as Error).message).toBe(ERRO_PDF);
  });
});
