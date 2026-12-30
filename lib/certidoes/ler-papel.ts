import { textoDoPdf } from '@/lib/autos/pdf';
import { conferirPapel, NAO_LIDO, type Papel } from './papel';

/**
 * Abre o PDF e passa as regras de `papel.ts`. Só servidor. Nunca lança: se o
 * arquivo não abre, ele só fica sem conferência, como sempre foi.
 */
export async function lerPapel(
  bytes: Uint8Array,
  sobre: Omit<Parameters<typeof conferirPapel>[0], 'texto'>,
): Promise<Papel> {
  try {
    const texto = await textoDoPdf(bytes);
    return texto === null ? NAO_LIDO : conferirPapel({ ...sobre, texto });
  } catch (e) {
    console.error('[certidoes] não leu o papel:', e instanceof Error ? e.message : e);
    return NAO_LIDO;
  }
}
