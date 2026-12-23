import { createClient } from '@/lib/supabase/client';
import {
  BUCKET_DOCUMENTOS,
  BYTES_PARA_CONFERIR,
  ERRO_ENVIO,
  ERRO_TIPO,
  erroDeTamanho,
  tipoPelosBytes,
  type MimeAceito,
} from '@/lib/documentos/arquivo';
import { prepararEnvioDocumento, registrarDocumento } from './documentos-actions';

/**
 * Tamanho e tipo de verdade (pelos bytes), sem subir nada. "Enviar vários" usa
 * para avisar antes do envio.
 */
export async function conferirArquivo(
  file: File,
): Promise<{ ok: true; mime: MimeAceito } | { ok: false; error: string }> {
  const erroTamanho = erroDeTamanho(file.size);
  if (erroTamanho) return { ok: false, error: erroTamanho };
  try {
    const inicio = new Uint8Array(await file.slice(0, BYTES_PARA_CONFERIR).arrayBuffer());
    const mime = tipoPelosBytes(inicio);
    return mime ? { ok: true, mime } : { ok: false, error: ERRO_TIPO };
  } catch (e) {
    console.error('[documentos] não leu o arquivo:', e);
    return { ok: false, error: 'Não deu para abrir este arquivo. Escolha de novo.' };
  }
}

export type ResultadoEnvio = { ok: true; id: string } | { ok: false; error: string };

/**
 * Sobe um documento da operação direto do navegador para o Storage (URL
 * assinada) e registra. Só para telas (client component). Nunca lança: erro
 * volta como `{ ok: false }` com a frase para a pessoa.
 *
 * Tamanho e tipo são conferidos aqui antes de subir (para não gastar o envio
 * de um arquivo errado) e de novo no servidor, com os bytes que chegaram.
 */
export async function enviarDocumento(
  file: File,
  operacaoId: string,
  tipo: string,
): Promise<ResultadoEnvio> {
  const conferido = await conferirArquivo(file);
  if (!conferido.ok) return conferido;
  try {
    const prep = await prepararEnvioDocumento({
      operacaoId,
      tipo,
      nome: file.name,
      bytes: file.size,
    });
    if (!prep.ok) return prep;

    const { error } = await createClient()
      .storage.from(BUCKET_DOCUMENTOS)
      .uploadToSignedUrl(prep.caminho, prep.token, file, { contentType: conferido.mime });
    if (error) {
      console.error('[documentos] envio:', error.message);
      return { ok: false, error: ERRO_ENVIO };
    }

    return await registrarDocumento({
      operacaoId,
      tipo,
      nome: file.name,
      bytes: file.size,
      caminho: prep.caminho,
    });
  } catch (e) {
    console.error('[documentos] envio:', e);
    return { ok: false, error: ERRO_ENVIO };
  }
}
