'use server';

import { randomUUID } from 'node:crypto';
import { after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';
import { exigirPerfil } from '@/lib/auth/roles';
import { IAError, TAMANHO_MAX_BYTES, iaConfigurada } from '@/lib/ia/client';
import { extrairOficio } from '@/lib/ia/extrair-oficio';
import { montarRevisao, type EnteOpcao, type RevisaoOficio } from '@/lib/ia/resolver';
import {
  BUCKET_DOCUMENTOS,
  caminhoRascunho,
  erroDeTamanho,
  rascunhoEhDoUsuario,
  tipoPelosBytes,
} from '@/lib/documentos/arquivo';
import { limparRascunhosDe } from '@/lib/documentos/oficio-lido';

/** `guardado`: o PDF ficou esperando a operação nascer (lib/documentos/oficio-lido.ts). */
export type ExtrairResult = { guardado?: string } & (
  | { ok: true; revisao: RevisaoOficio; custoTokens: { entrada: number; saida: number } }
  | { ok: false; error: string }
);

/** Mesmos perfis de antes. A leitura custa dinheiro: confere ANTES de gastar. */
const PODE_LER = ['admin', 'gestao', 'juridico', 'broker', 'comercial'] as const;
const SEM_IA = 'Leitura automática do ofício indisponível no momento. Preencha à mão.';
const FALHOU = 'Falha ao ler o documento. Tente de novo.';

type Servico = ReturnType<typeof createServiceClient>;

function erroTamanhoOficio(bytes: number): string | null {
  const erro = erroDeTamanho(bytes, TAMANHO_MAX_BYTES);
  return erro && bytes > TAMANHO_MAX_BYTES ? `${erro} Envie só as páginas do ofício.` : erro;
}

/**
 * Passo 1 da leitura: devolve a URL assinada para o navegador subir o PDF
 * direto no Storage. Pela action o arquivo não passa (1 MB; na Vercel, ~4,5 MB).
 */
export async function prepararLeituraOficio(entrada: {
  bytes: number;
}): Promise<{ ok: true; caminho: string; token: string } | { ok: false; error: string }> {
  const gate = await exigirPerfil(PODE_LER);
  if (!gate.ok) return { ok: false, error: gate.error };
  if (!iaConfigurada()) return { ok: false, error: SEM_IA };
  const erroTamanho = erroTamanhoOficio(Number(entrada?.bytes));
  if (erroTamanho) return { ok: false, error: erroTamanho };

  const caminho = caminhoRascunho(gate.userId, randomUUID());
  try {
    const sb = createServiceClient();
    const { data, error } = await sb.storage.from(BUCKET_DOCUMENTOS).createSignedUploadUrl(caminho);
    if (error) throw error;
    after(() => limparRascunhosDe(sb, gate.userId).catch(() => undefined));
    return { ok: true, caminho, token: data.token };
  } catch (e) {
    console.error('[oficio] não assinou o envio:', e);
    return { ok: false, error: 'Não deu para começar o envio. Tente de novo.' };
  }
}

/**
 * Passo 2: lê o ofício que já está no Storage e devolve os campos pra revisão
 * humana. O PDF fica guardado para a operação, mesmo se a IA falhar; sai logo
 * depois se não for um ofício. O do parceiro externo sai sempre, como antes.
 *
 * Não grava nada. O retorno alimenta o painel de revisão do formulário; a
 * operação só nasce pelo `criarOperacao` de sempre, com os mesmos schemas.
 * Isso é proposital: a IA sugere, o Zod continua sendo a autoridade.
 */
export async function extrairDoOficio(entrada: { caminho: string }): Promise<ExtrairResult> {
  // Chamada custa dinheiro por documento — mesma regra da Judit: checar perfil
  // ANTES de gastar, porque RLS só barraria na hora de gravar.
  const gate = await exigirPerfil(PODE_LER);
  if (!gate.ok) return { ok: false, error: gate.error };

  // Só o rascunho da própria pessoa: o servidor lê com a chave de serviço.
  const caminho = String(entrada?.caminho ?? '');
  if (!rascunhoEhDoUsuario(caminho, gate.userId)) {
    return { ok: false, error: 'Nenhum arquivo enviado.' };
  }

  let sb: Servico;
  try {
    sb = createServiceClient();
  } catch (e) {
    console.error('[oficio]', e);
    return { ok: false, error: FALHOU };
  }
  let guardar = false;
  after(async () => {
    if (guardar) return;
    const { error } = await sb.storage.from(BUCKET_DOCUMENTOS).remove([caminho]);
    if (error) console.error('[oficio] rascunho ficou no Storage:', caminho, error.message);
  });

  if (!iaConfigurada()) return { ok: false, error: SEM_IA };

  let buffer: Buffer;
  try {
    const { data: blob, error: erroDownload } = await sb.storage
      .from(BUCKET_DOCUMENTOS)
      .download(caminho, {}, { cache: 'no-store' });
    if (erroDownload || !blob) throw erroDownload ?? new Error('sem conteúdo');
    buffer = Buffer.from(await blob.arrayBuffer());
  } catch (e) {
    console.error('[oficio] não baixou o rascunho:', e instanceof Error ? e.message : e);
    return { ok: false, error: 'O arquivo não chegou inteiro. Envie de novo.' };
  }
  const erroTamanho = erroTamanhoOficio(buffer.byteLength);
  if (erroTamanho) return { ok: false, error: erroTamanho };
  // O tipo de verdade vem dos bytes, não do nome nem do navegador.
  if (tipoPelosBytes(buffer) !== 'application/pdf') {
    return { ok: false, error: 'Esse arquivo não é PDF. Envie o ofício em PDF.' };
  }
  guardar = gate.role !== 'broker';
  const guardado = guardar ? caminho : undefined;

  // A lista de entes vem do banco (com RLS do usuário) porque o resolver precisa
  // casar o nome lido no PDF com um id real — e a esfera do ente é o que define
  // a esfera da operação.
  const supabase = await createClient();
  const { data: entes } = await supabase
    .from('entes_devedores')
    .select('id, nome, esfera')
    .eq('ativo', true)
    .returns<EnteOpcao[]>();

  try {
    const { extracao, tokensEntrada, tokensSaida } = await extrairOficio(buffer, 'application/pdf');

    const revisao = montarRevisao(extracao, entes ?? []);

    if (!revisao.documentoReconhecido) {
      guardar = false;
      return {
        ok: false,
        error:
          'Este arquivo não parece ser um ofício requisitório. Confira se subiu o documento certo.',
      };
    }
    if (revisao.campos.length === 0) {
      return {
        ok: false,
        guardado,
        error: 'A IA não conseguiu extrair nenhum campo utilizável deste documento.',
      };
    }

    return {
      ok: true,
      guardado,
      revisao,
      custoTokens: { entrada: tokensEntrada, saida: tokensSaida },
    };
  } catch (e) {
    if (e instanceof IAError) {
      console.error('[oficio] IA:', e.status ?? '', e.message);
      // Chave recusada: para a pessoa é "indisponível", sem detalhe de configuração.
      if (e.status === 401 || e.status === 403) return { ok: false, guardado, error: SEM_IA };
      if (e.status === 429) return { ok: false, guardado, error: e.message };
      // Erro cru da API não é frase para a tela.
      if (e.status !== undefined || e.message.startsWith('Erro na API')) {
        return { ok: false, guardado, error: FALHOU };
      }
      return { ok: false, guardado, error: e.message };
    }
    console.error('Falha ao extrair ofício:', e);
    return { ok: false, guardado, error: FALHOU };
  }
}

/** A pessoa tirou o ofício da ficha (ou trocou de arquivo): apaga na hora. */
export async function descartarOficio(entrada: { caminho: string }): Promise<void> {
  const gate = await exigirPerfil(PODE_LER);
  const caminho = String(entrada?.caminho ?? '');
  if (!gate.ok || !rascunhoEhDoUsuario(caminho, gate.userId)) return;
  try {
    const { error } = await createServiceClient().storage.from(BUCKET_DOCUMENTOS).remove([caminho]);
    if (error) throw error;
  } catch (e) {
    // A limpeza diária pega depois.
    console.error('[oficio] não apagou o rascunho:', e instanceof Error ? e.message : e);
  }
}
