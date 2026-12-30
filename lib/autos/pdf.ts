import { PDFDocument } from 'pdf-lib';
import { extractText, getDocumentProxy, inspectPages } from 'unpdf';
import { ehDigitalizada, limparPagina, type Pagina } from './paginas';

/** Abre, lê e recorta os PDFs dos autos. Só servidor. */

export class PdfError extends Error {}

/** O texto de cada página e se ela é digitalizada. */
export async function lerPaginas(bytes: Uint8Array, arquivo: number): Promise<Pagina[]> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    // A biblioteca toma posse dos bytes: vai uma cópia, o original ainda é recortado.
    // Não usar slice(): num Buffer do Node ele não copia, e o original ficaria vazio.
    pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
  } catch (e) {
    throw new PdfError(
      e instanceof Error && e.name === 'PasswordException'
        ? `O arquivo ${arquivo} tem senha. Salve uma cópia sem senha e envie de novo.`
        : `O arquivo ${arquivo} não abriu. Confira se é um PDF e envie de novo.`,
    );
  }
  try {
    const { text } = await extractText(pdf);
    const { pages } = await inspectPages(pdf);
    return text.map((cru, i) => {
      const texto = limparPagina(cru);
      return { arquivo, pagina: i + 1, texto, imagem: ehDigitalizada(texto, pages[i]) };
    });
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/** O texto corrido do PDF. null = é digitalizado: o que houver de texto é leitura automática. */
export async function textoDoPdf(bytes: Uint8Array): Promise<string | null> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
  try {
    const { text } = await extractText(pdf);
    const { pages } = await inspectPages(pdf);
    return text.every((t, i) => ehDigitalizada(t, pages[i])) ? null : text.join('\n');
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/** Um PDF só com essas páginas (a partir de 1). null = não deu para recortar. */
export async function recortar(bytes: Uint8Array, paginas: number[]): Promise<Uint8Array | null> {
  try {
    const origem = await PDFDocument.load(bytes, { updateMetadata: false });
    const novo = await PDFDocument.create();
    const copias = await novo.copyPages(
      origem,
      paginas.map((p) => p - 1),
    );
    copias.forEach((p) => novo.addPage(p));
    return await novo.save();
  } catch (e) {
    console.error('[autos] não recortou:', e instanceof Error ? e.message : e);
    return null;
  }
}
