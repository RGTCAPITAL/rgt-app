import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createServiceClient } from '@/lib/supabase/service';
import {
  BUCKET_DOCUMENTOS,
  BYTES_PARA_CONFERIR,
  caminhoDocumento,
  rascunhoEhDoUsuario,
  tipoPelosBytes,
} from './arquivo';

/**
 * O ofício que a pessoa manda para a IA ler, na "Nova operação". Ele espera na
 * pasta de rascunhos e vira documento quando a operação nasce, para ninguém
 * subir o mesmo PDF duas vezes. Se a pessoa desistir, sai em até dois dias.
 *
 * Só para o servidor. Sem 'use server' de propósito: nada daqui pode virar
 * endpoint que o navegador chama.
 */

type Servico = ReturnType<typeof createServiceClient>;

/** Quanto o rascunho espera pela operação. */
export const RASCUNHO_VALE_MS = 24 * 60 * 60_000;

const oficioSchema = z.object({
  caminho: z.string(),
  nome: z.string().trim().min(1).max(255),
});

/**
 * Move o PDF para a operação recém-criada e grava a linha em Documentos.
 *
 * Nunca lança: a operação já existe, e falha aqui não pode parecer que ela não
 * foi criada. Devolve false quando o ofício não foi junto, para a tela avisar.
 */
export async function guardarOficioNaOperacao({
  supabase,
  userId,
  operacaoId,
  oficio,
}: {
  /** Client da pessoa: a linha entra com a permissão dela. */
  supabase: SupabaseClient;
  userId: string;
  operacaoId: string;
  oficio: unknown;
}): Promise<boolean> {
  try {
    const lido = oficioSchema.safeParse(oficio);
    if (!lido.success || !rascunhoEhDoUsuario(lido.data.caminho, userId)) return false;

    const bucket = createServiceClient().storage.from(BUCKET_DOCUMENTOS);
    const { data: pdf, error: erroBaixar } = await bucket.download(
      lido.data.caminho,
      {},
      { cache: 'no-store' },
    );
    if (erroBaixar || !pdf) throw erroBaixar ?? new Error('sem conteúdo');
    const inicio = new Uint8Array(await pdf.slice(0, BYTES_PARA_CONFERIR).arrayBuffer());
    if (tipoPelosBytes(inicio) !== 'application/pdf') return false;

    const destino = caminhoDocumento(operacaoId, 'oficio_requisitorio', 'oficio.pdf');
    const { error: erroMover } = await bucket.move(lido.data.caminho, destino);
    if (erroMover) throw erroMover;

    const { error: erroGravar } = await supabase.from('documentos').insert({
      operacao_id: operacaoId,
      tipo: 'oficio_requisitorio',
      nome_original: lido.data.nome,
      storage_path: destino,
      mime_type: 'application/pdf',
      tamanho_bytes: pdf.size,
      uploaded_by: userId,
    });
    if (erroGravar) {
      await bucket.remove([destino]);
      throw erroGravar;
    }
    return true;
  } catch (e) {
    console.error(
      '[oficio] não foi para a operação',
      operacaoId,
      (e as { message?: string } | null)?.message ?? e,
    );
    return false;
  }
}

/** Tira da pasta de uma pessoa o que passou do prazo. Devolve quantos saíram. */
export async function limparRascunhosDe(
  sb: Servico,
  userId: string,
  agora = Date.now(),
): Promise<number> {
  const bucket = sb.storage.from(BUCKET_DOCUMENTOS);
  const pasta = `rascunhos/${userId}`;
  const { data, error } = await bucket.list(pasta, { limit: 1000 });
  if (error) throw error;
  const velhos = data
    .filter((f) => f.created_at && Date.parse(f.created_at) < agora - RASCUNHO_VALE_MS)
    .map((f) => `${pasta}/${f.name}`);
  if (velhos.length === 0) return 0;
  const { error: erroApagar } = await bucket.remove(velhos);
  if (erroApagar) throw erroApagar;
  return velhos.length;
}

/** Limpeza diária: o ofício de quem desistiu e não voltou. */
export async function limparOficiosEsquecidos(agora = Date.now()): Promise<number> {
  const sb = createServiceClient();
  const { data, error } = await sb.storage
    .from(BUCKET_DOCUMENTOS)
    .list('rascunhos', { limit: 1000 });
  if (error) throw error;
  let total = 0;
  // Pasta vem sem id; arquivo solto ali não existe (o caminho tem sempre a pessoa).
  for (const p of data.filter((f) => !f.id)) total += await limparRascunhosDe(sb, p.name, agora);
  return total;
}
