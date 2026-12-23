'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';
import { TIPOS_DOCUMENTO, type TipoDocumento } from '@/lib/documentos-checklist';
import { carregarContextoFluxo } from '@/lib/fluxo/carregar';
import { ehTarefaDeDocumentos, tarefasProntasParaFechar } from '@/lib/tarefas/pendencias';
import {
  BUCKET_DOCUMENTOS as BUCKET,
  BYTES_PARA_CONFERIR,
  ERRO_TIPO,
  MAX_BYTES_DOCUMENTO,
  caminhoDocumento,
  caminhoEhDoDocumento,
  erroDeTamanho,
  lerInicio,
  tipoPelosBytes,
} from '@/lib/documentos/arquivo';

type Result<T = void> = { ok: true; data?: T } | { ok: false; error: string };
type Falha = { ok: false; error: string };

const isTipoValido = (v: string): v is TipoDocumento => TIPOS_DOCUMENTO.some((t) => t.value === v);

/**
 * Envio de documento em três passos, para o arquivo não passar pela action
 * (limite de 1 MB; na Vercel, ~4,5 MB):
 *   1. `prepararEnvioDocumento` confere e devolve uma URL assinada;
 *   2. o navegador sobe direto para o Storage (`enviarDocumento`, na tela);
 *   3. `registrarDocumento` confere os bytes que chegaram e grava a linha.
 */
const envioSchema = z.object({
  // guid e não uuid: aceita id de teste fora do padrão RFC.
  operacaoId: z.guid(),
  tipo: z.string().refine(isTipoValido),
  nome: z.string().trim().min(1).max(255),
  bytes: z.number(),
});

/** A pessoa vê a operação? (RLS do próprio usuário.) */
async function sessaoNaOperacao(
  operacaoId: string,
): Promise<
  { ok: true; supabase: Awaited<ReturnType<typeof createClient>>; userId: string } | Falha
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };
  const { data: op, error } = await supabase
    .from('operacoes')
    .select('id')
    .eq('id', operacaoId)
    .maybeSingle();
  if (error) {
    console.error('[documentos] não leu a operação:', error.message);
    return { ok: false, error: 'Não deu para conferir a operação. Tente de novo.' };
  }
  if (!op) return { ok: false, error: 'Operação não encontrada.' };
  return { ok: true, supabase, userId: user.id };
}

export async function prepararEnvioDocumento(
  entrada: z.input<typeof envioSchema>,
): Promise<{ ok: true; caminho: string; token: string } | Falha> {
  const lida = envioSchema.safeParse(entrada);
  if (!lida.success) return { ok: false, error: 'Dados inválidos.' };
  const { operacaoId, tipo, nome, bytes } = lida.data;
  const erroTamanho = erroDeTamanho(bytes);
  if (erroTamanho) return { ok: false, error: erroTamanho };

  const sessao = await sessaoNaOperacao(operacaoId);
  if (!sessao.ok) return sessao;

  const caminho = caminhoDocumento(operacaoId, tipo, nome);
  // Com o client do usuário: o Storage confere a política de INSERT do bucket
  // (só quem vê a operação) e grava a pessoa como dona do arquivo.
  const { data, error } = await sessao.supabase.storage.from(BUCKET).createSignedUploadUrl(caminho);
  if (error) {
    console.error('[documentos] não assinou o envio:', error.message);
    return { ok: false, error: 'Não deu para começar o envio. Tente de novo.' };
  }
  return { ok: true, caminho, token: data.token };
}

/**
 * Achado 15 de 22/12: "Pedir os documentos ao credor" e "Certidões e Serasa"
 * ficavam em Pendências com o checklist já completo, até alguém andar a
 * etapa. Depois de cada documento registrado, fecha as que ficaram prontas.
 *
 * Não exportada: o arquivo é 'use server' e cada export vira uma action.
 * Nunca derruba o envio: o documento já foi gravado, falha só vai pro log.
 * A RLS só deixa fechar quem criou a tarefa, a quem ela foi endereçada, ou
 * admin e gestão; o que ela barrar fica aberto, e a lista de Pendências
 * mostra "pronta para fechar" com o botão "Marcar feita".
 */
async function fecharTarefasDeDocumentos(
  supabase: Awaited<ReturnType<typeof createClient>>,
  operacaoId: string,
  userId: string,
): Promise<void> {
  try {
    const { data: abertas, error: erroLeitura } = await supabase
      .from('tarefas')
      .select('id, titulo')
      .eq('operacao_id', operacaoId)
      .in('status', ['pendente', 'em_andamento'])
      .returns<{ id: string; titulo: string }[]>();
    if (erroLeitura) throw erroLeitura;
    const deDocumentos = (abertas ?? []).filter((t) => ehTarefaDeDocumentos(t.titulo));
    // Sem tarefa de documentos aberta, nem confere o checklist.
    if (deDocumentos.length === 0) return;

    const fluxo = await carregarContextoFluxo(supabase, operacaoId);
    if (!fluxo.ok) return;
    const ids = tarefasProntasParaFechar(deDocumentos, {
      cedenteCompleto: fluxo.ctx.cedenteCompleto,
      certidoesCompletas: fluxo.ctx.certidoesCompletas,
    });
    if (ids.length === 0) return;

    const { error } = await supabase
      .from('tarefas')
      .update({
        status: 'concluida',
        concluida_em: new Date().toISOString(),
        concluida_por_id: userId,
      })
      .in('id', ids);
    if (error) throw error;
  } catch (e) {
    console.error(
      '[documentos] não fechou a tarefa de documentos',
      operacaoId,
      e instanceof Error ? e.message : e,
    );
  }
}

/** Arquivo recusado: tira do Storage. Primeiro como a pessoa (é dela); se não der, pelo servidor. */
async function apagarRecusado(
  supabase: Awaited<ReturnType<typeof createClient>>,
  caminho: string,
): Promise<void> {
  const { data } = await supabase.storage.from(BUCKET).remove([caminho]);
  if (data && data.length > 0) return;
  try {
    const { error } = await createServiceClient().storage.from(BUCKET).remove([caminho]);
    if (error)
      console.error('[documentos] arquivo recusado ficou no Storage:', caminho, error.message);
  } catch (e) {
    console.error('[documentos] arquivo recusado ficou no Storage:', caminho, e);
  }
}

export async function registrarDocumento(
  entrada: z.input<typeof envioSchema> & { caminho: string },
): Promise<{ ok: true; id: string } | Falha> {
  const lida = envioSchema.extend({ caminho: z.string() }).safeParse(entrada);
  if (!lida.success) return { ok: false, error: 'Dados inválidos.' };
  const { operacaoId, tipo, nome, caminho } = lida.data;
  if (!caminhoEhDoDocumento(caminho, operacaoId, tipo))
    return { ok: false, error: 'Dados inválidos.' };

  const sessao = await sessaoNaOperacao(operacaoId);
  if (!sessao.ok) return sessao;
  const { supabase, userId } = sessao;

  // Caminho que já é de um documento não se mexe (nem se apaga).
  const { data: jaExiste } = await supabase
    .from('documentos')
    .select('id')
    .eq('storage_path', caminho)
    .maybeSingle();
  if (jaExiste) return { ok: false, error: 'Este arquivo já foi registrado.' };

  // Só o começo do arquivo, pedido por faixa (Range): basta para saber o tipo
  // de verdade. Baixar e cortar o fluxo no meio travava a action de 35 s a
  // 4 min para arquivos de 3 MB ou mais (reteste de 21/12).
  let inicio: Uint8Array;
  let tamanhoNoStorage: number | null = null;
  try {
    const { data: assinada, error: erroUrl } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(caminho, 60);
    if (erroUrl || !assinada) throw erroUrl ?? new Error('sem URL');
    const resp = await fetch(assinada.signedUrl, {
      headers: { Range: `bytes=0-${BYTES_PARA_CONFERIR - 1}` },
      cache: 'no-store',
    });
    if (!resp.ok) throw new Error(`Storage respondeu ${resp.status}`);
    if (resp.status === 206) {
      inicio = new Uint8Array(await resp.arrayBuffer()).subarray(0, BYTES_PARA_CONFERIR);
      // "bytes 0-1023/3146711": o total é o tamanho do arquivo.
      const total = Number(resp.headers.get('content-range')?.split('/')[1]);
      if (Number.isFinite(total) && total > 0) tamanhoNoStorage = total;
    } else {
      // Storage que ignora a faixa: lê só o começo do fluxo.
      if (!resp.body) throw new Error('sem conteúdo');
      inicio = await lerInicio(resp.body, BYTES_PARA_CONFERIR);
    }
  } catch (e) {
    console.error('[documentos] não leu o arquivo enviado:', e instanceof Error ? e.message : e);
    return { ok: false, error: 'O arquivo não chegou inteiro. Envie de novo.' };
  }
  const mime = tipoPelosBytes(inicio);
  if (!mime) {
    await apagarRecusado(supabase, caminho);
    return { ok: false, error: ERRO_TIPO };
  }

  // O tamanho de verdade é o do Storage; o que a tela disse fica de reserva.
  if (tamanhoNoStorage === null) {
    const { data: info } = await supabase.storage
      .from(BUCKET)
      .info(caminho)
      .catch(() => ({ data: null }));
    tamanhoNoStorage = info?.size ?? null;
  }
  const tamanho = tamanhoNoStorage ?? lida.data.bytes;
  if (tamanho > MAX_BYTES_DOCUMENTO) {
    await apagarRecusado(supabase, caminho);
    return { ok: false, error: erroDeTamanho(tamanho) ?? 'Arquivo grande demais.' };
  }

  const { data: inserted, error: dbErr } = await supabase
    .from('documentos')
    .insert({
      operacao_id: operacaoId,
      tipo,
      nome_original: nome,
      storage_path: caminho,
      mime_type: mime,
      tamanho_bytes: tamanho,
      uploaded_by: userId,
    })
    .select('id')
    .single();

  if (dbErr) {
    // Dois registros do mesmo arquivo ao mesmo tempo: o outro já gravou, não apaga.
    if (dbErr.code === '23505') return { ok: false, error: 'Este arquivo já foi registrado.' };
    console.error('[documentos] não gravou o documento:', dbErr.message);
    await apagarRecusado(supabase, caminho);
    return { ok: false, error: 'Não deu para registrar o documento. Tente de novo.' };
  }

  await fecharTarefasDeDocumentos(supabase, operacaoId, userId);

  revalidatePath(`/operacoes/${operacaoId}`);
  revalidatePath('/tarefas');
  return { ok: true, id: inserted.id };
}

export async function deletarDocumento(operacaoId: string, documentoId: string): Promise<Result> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  const { data: doc, error: fetchErr } = await supabase
    .from('documentos')
    .select('operacao_id, storage_path, uploaded_by')
    .eq('id', documentoId)
    .maybeSingle<{ operacao_id: string; storage_path: string; uploaded_by: string | null }>();

  if (fetchErr) return { ok: false, error: 'Erro ao localizar documento.' };
  if (!doc) return { ok: false, error: 'Documento não encontrado.' };

  // Cross-check: garante que o operacaoId passado bate com o dono real do doc.
  // Sem isso, cliente malicioso passa operacaoId errado e revalidatePath vai pra página errada.
  if (doc.operacao_id !== operacaoId) {
    return { ok: false, error: 'Documento não pertence a esta operação.' };
  }

  // Deleta com .select().maybeSingle() pra distinguir "não existe" de "RLS bloqueou":
  // - erro real → { error }
  // - RLS bloqueou → { data: null, error: null }  ← precisamos detectar
  // - sucesso → { data: { id } }
  const { data: deleted, error: delDbErr } = await supabase
    .from('documentos')
    .delete()
    .eq('id', documentoId)
    .select('id')
    .maybeSingle();

  if (delDbErr) return { ok: false, error: delDbErr.message };
  if (!deleted)
    return {
      ok: false,
      error: 'Sem permissão pra apagar este documento (só o uploader ou admin).',
    };

  const { error: delStorageErr } = await supabase.storage.from(BUCKET).remove([doc.storage_path]);
  if (delStorageErr) {
    // Metadata já foi deletada — arquivo órfão no storage. Admin pode limpar depois.
    console.error('Metadata deletada mas arquivo ficou órfão:', delStorageErr.message);
  }

  revalidatePath(`/operacoes/${operacaoId}`);
  return { ok: true };
}

export async function getSignedUrl(storagePath: string): Promise<Result<{ url: string }>> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(storagePath, 60);

  if (error || !data) return { ok: false, error: error?.message ?? 'Falha ao gerar URL.' };
  return { ok: true, data: { url: data.signedUrl } };
}
