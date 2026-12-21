/**
 * Regras do envio de arquivos da operação. Puro: a tela confere antes de subir
 * e o servidor confere de novo depois, com os bytes que chegaram no Storage.
 *
 * O arquivo vai do navegador direto para o Storage (URL assinada). Passar pelo
 * servidor da página não dá: a action aceita 1 MB e a Vercel corta em ~4,5 MB.
 */

/** Bucket privado dos documentos das operações (migration 008). */
export const BUCKET_DOCUMENTOS = 'operacao-docs';

/** 20 MB, o mesmo limite do bucket. */
export const MAX_BYTES_DOCUMENTO = 20 * 1024 * 1024;

/** Quanto do começo do arquivo basta para saber o tipo. */
export const BYTES_PARA_CONFERIR = 1024;

export const ERRO_TIPO = 'Esse arquivo não é PDF, JPG nem PNG.';
export const ERRO_ENVIO = 'O envio não terminou. Confira a internet e tente de novo.';

export type MimeAceito = 'application/pdf' | 'image/jpeg' | 'image/png';

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47];

const comecaCom = (b: Uint8Array, assinatura: number[], de = 0) =>
  b.length >= de + assinatura.length && assinatura.every((x, i) => b[de + i] === x);

/**
 * O tipo verdadeiro, pelos primeiros bytes (o nome e o `file.type` do navegador
 * mentem fácil). JPEG e PNG começam no byte 0. No PDF o `%PDF-` pode vir um
 * pouco depois (alguns sistemas põem lixo antes); os leitores aceitam até o
 * byte 1024 e aqui também.
 */
export function tipoPelosBytes(b: Uint8Array): MimeAceito | null {
  if (comecaCom(b, JPEG)) return 'image/jpeg';
  if (comecaCom(b, PNG)) return 'image/png';
  const fim = Math.min(b.length, BYTES_PARA_CONFERIR) - PDF.length;
  for (let i = 0; i <= fim; i++) if (comecaCom(b, PDF, i)) return 'application/pdf';
  return null;
}

/** "23,4": arredonda para cima, para 20,04 MB não aparecer como "20". */
function emMb(bytes: number): string {
  return String(Math.ceil((bytes / 1024 / 1024) * 10) / 10).replace('.', ',');
}

/** null quando o tamanho serve. */
export function erroDeTamanho(bytes: number, limite = MAX_BYTES_DOCUMENTO): string | null {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'O arquivo está vazio.';
  if (bytes > limite) return `O arquivo tem ${emMb(bytes)} MB; o limite é ${emMb(limite)} MB.`;
  return null;
}

/** Extensão do nome, só letras e números; o resto vira "bin". */
export function extensaoDoNome(nome: string): string {
  const i = nome.lastIndexOf('.');
  const ext = i >= 0 ? nome.slice(i + 1).toLowerCase() : '';
  return /^[a-z0-9]{1,8}$/.test(ext) ? ext : 'bin';
}

/** `{operacao_id}/{tipo}_{timestamp}.{ext}`, a convenção do bucket. */
export function caminhoDocumento(
  operacaoId: string,
  tipo: string,
  nome: string,
  agora = Date.now(),
): string {
  return `${operacaoId}/${tipo}_${agora}.${extensaoDoNome(nome)}`;
}

/** O caminho foi gerado para esta operação e este tipo? */
export function caminhoEhDoDocumento(caminho: string, operacaoId: string, tipo: string): boolean {
  const prefixo = `${operacaoId}/${tipo}_`;
  return caminho.startsWith(prefixo) && /^\d+\.[a-z0-9]{1,8}$/.test(caminho.slice(prefixo.length));
}

/**
 * Ofício da "Nova operação": fica no bucket só enquanto a IA lê. Nenhum
 * usuário enxerga essa pasta pela RLS (o primeiro trecho não é uma operação);
 * só o servidor, com a chave de serviço.
 */
export function caminhoRascunho(userId: string, id: string): string {
  return `rascunhos/${userId}/${id}.pdf`;
}

export function rascunhoEhDoUsuario(caminho: string, userId: string): boolean {
  const prefixo = `rascunhos/${userId}/`;
  return (
    caminho.startsWith(prefixo) &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/.test(
      caminho.slice(prefixo.length),
    )
  );
}

/** Lê só o começo do arquivo e larga o resto do download. */
export async function lerInicio(
  stream: ReadableStream<Uint8Array>,
  quantos = BYTES_PARA_CONFERIR,
): Promise<Uint8Array> {
  const leitor = stream.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < quantos) {
      const { done, value } = await leitor.read();
      if (done) break;
      partes.push(value);
      total += value.byteLength;
    }
  } finally {
    await leitor.cancel().catch(() => undefined);
  }
  const inicio = new Uint8Array(Math.min(total, quantos));
  let pos = 0;
  for (const p of partes) {
    if (pos >= inicio.length) break;
    const pedaco = p.subarray(0, inicio.length - pos);
    inicio.set(pedaco, pos);
    pos += pedaco.length;
  }
  return inicio;
}
