import type Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';
import { lerPaginas, recortar } from '@/lib/autos/pdf';
import { tipoPelosBytes } from '@/lib/documentos/arquivo';
import { tokensDe } from '@/lib/triagem/limites';

/** Deixa o arquivo do credor pronto para a IA. Só servidor, de graça: não chama a IA. */

/** O arquivo não serve. A mensagem vai para a tela. */
export class ArquivoError extends Error {}

export const ERRO_PDF = 'Não consegui abrir este PDF. Envie uma foto ou um print.';
export const ERRO_FOTO = 'Não consegui abrir esta foto. Envie outra foto ou um print.';

/** Maior lado que a IA enxerga sem reduzir, e o máximo de tokens de uma imagem. */
const LADO_MAX = 2_576;
const TOKENS_FOTO_MAX = 4_784;

/** Documento pessoal tem poucas folhas: o resto do PDF costuma ser outra coisa. */
const FOLHAS_MAX = 6;
/** Cada folha de PDF vai como imagem pequena mais o texto dela (até uns 3.000). */
const TOKENS_IMAGEM_DA_FOLHA = 1_568;
const TOKENS_TEXTO_DA_FOLHA = 3_000;

/**
 * Menos letras que isso: o documento é uma figura, mesmo que não cubra a folha.
 * É o caso do RG escaneado no meio da página e da CNH digital, que traz só um
 * rodapé de texto.
 */
const LETRAS_DE_PDF_COM_TEXTO = 500;

export type ArquivoPreparado = {
  bloco: Anthropic.ImageBlockParam | Anthropic.DocumentBlockParam;
  /** PDF que é figura: a IA enxerga com menos detalhe, e os números levam "Confira". */
  escaneado: boolean;
  /** O máximo de tokens que o arquivo gasta, para reservar o custo. */
  tokens: number;
};

export async function prepararArquivo(bytes: Uint8Array): Promise<ArquivoPreparado> {
  return tipoPelosBytes(bytes) === 'application/pdf' ? prepararPdf(bytes) : prepararFoto(bytes);
}

async function prepararFoto(bytes: Uint8Array): Promise<ArquivoPreparado> {
  try {
    const { data, info } = await sharp(bytes)
      .autoOrient()
      .resize({ width: LADO_MAX, height: LADO_MAX, fit: 'inside', withoutEnlargement: true })
      // Print com fundo transparente ficaria preto em JPEG.
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 88 })
      .toBuffer({ resolveWithObject: true });
    return {
      bloco: {
        type: 'image',
        source: { type: 'base64', media_type: 'image/jpeg', data: data.toString('base64') },
      },
      escaneado: false,
      tokens: Math.min(Math.ceil(info.width / 28) * Math.ceil(info.height / 28), TOKENS_FOTO_MAX),
    };
  } catch {
    throw new ArquivoError(ERRO_FOTO);
  }
}

async function prepararPdf(bytes: Uint8Array): Promise<ArquivoPreparado> {
  const paginas = await lerPaginas(bytes, 1).catch(() => {
    throw new ArquivoError(ERRO_PDF);
  });
  const vao = paginas.slice(0, FOLHAS_MAX);
  const pdf =
    paginas.length > FOLHAS_MAX
      ? await recortar(
          bytes,
          vao.map((p) => p.pagina),
        )
      : bytes;
  if (vao.length === 0 || !pdf?.length) throw new ArquivoError(ERRO_PDF);
  return {
    bloco: {
      type: 'document',
      source: {
        type: 'base64',
        media_type: 'application/pdf',
        data: Buffer.from(pdf).toString('base64'),
      },
    },
    escaneado: vao.some((p) => p.imagem || p.texto.length < LETRAS_DE_PDF_COM_TEXTO),
    tokens: vao.reduce(
      (soma, p) =>
        soma + TOKENS_IMAGEM_DA_FOLHA + Math.max(TOKENS_TEXTO_DA_FOLHA, tokensDe(p.texto.length)),
      0,
    ),
  };
}
