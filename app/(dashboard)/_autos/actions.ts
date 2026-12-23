'use server';

import { randomUUID } from 'node:crypto';
import { after } from 'next/server';
import { z } from 'zod';
import { exigirPerfil, type Role } from '@/lib/auth/roles';
import { AUTOS_DE_OUTRO, podeNosAutos } from '@/lib/autos/acesso';
import {
  BUCKET_AUTOS,
  LENDO_VALE_MS,
  pegarParaLer,
  rodarLeitura,
  type ArquivoAutos,
} from '@/lib/autos/guardar';
import type { AutosDaTela, ResultadoAutos, StatusAutos } from '@/lib/autos/schema';
import { MAX_ARQUIVOS, MAX_BYTES_ARQUIVO } from '@/lib/autos/envio';
import { normalizarCnj } from '@/lib/djen/mappers';
import { iaConfigurada } from '@/lib/ia/client';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';

/**
 * Os autos que o advogado coloca na plataforma (pedido do Renato, 18/12/2026).
 * Ele baixa com o acesso dele e envia o PDF; a IA nunca entra no tribunal. Tudo
 * fica ligado ao número do processo: o que foi lido no Banco aparece na
 * operação. A IA escreve o rascunho; quem decide é o advogado, na operação.
 */

/** Broker, comercial e parceiro não veem os autos. O jurídico, só os dele (ver `semAcesso`). */
const PODE_VER = ['admin', 'gestao', 'juridico'] as const;
/** Decidir aqui, fora da operação: só o admin. O jurídico dá o parecer dentro da operação. */
const PODE_APROVAR = ['admin'] as const;

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/**
 * Por que esta pessoa não mexe nos autos deste processo (null = pode). As ações
 * abaixo usam a chave do servidor, então a RLS não segura: para o jurídico, a
 * conferência é aqui, com o login dele.
 */
async function semAcesso(
  auth: { role: Role; userId: string },
  numero: string,
): Promise<string | null> {
  let minhas: string[] = [];
  if (auth.role === 'juridico') {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('operacoes')
      .select('numero_processo')
      .eq('juridico_id', auth.userId)
      .returns<{ numero_processo: string }[]>();
    if (error) {
      console.error('[autos] não conferiu o advogado:', error.message);
      return 'Não deu para conferir este processo. Tente de novo.';
    }
    minhas = data.map((o) => o.numero_processo);
  }
  return podeNosAutos(auth.role, numero, minhas) ? null : AUTOS_DE_OUTRO;
}

const envioSchema = z.object({
  numero: z.string().transform(normalizarCnj).pipe(z.string().length(20)),
  arquivos: z
    .array(
      z.object({
        nome: z.string().trim().min(1).max(200),
        bytes: z.number().int().positive().max(MAX_BYTES_ARQUIVO),
      }),
    )
    .min(1)
    .max(MAX_ARQUIVOS),
});

export async function prepararEnvio(
  entrada: z.input<typeof envioSchema>,
): Promise<Result<{ id: string; envios: { caminho: string; token: string }[] }>> {
  const auth = await exigirPerfil(PODE_VER);
  if (!auth.ok) return auth;
  if (!iaConfigurada()) return { ok: false, error: 'A chave da IA não está configurada.' };
  const lida = envioSchema.safeParse(entrada);
  if (!lida.success)
    return {
      ok: false,
      error: lida.error.issues.some((i) => i.path[0] === 'numero')
        ? 'O número deste processo está incompleto. Corrija antes de enviar os autos.'
        : 'Confira os arquivos: só PDF, dentro do tamanho permitido.',
    };
  const negado = await semAcesso(auth, lida.data.numero);
  if (negado) return { ok: false, error: negado };

  const sb = createServiceClient();
  const id = randomUUID();
  const arquivos: ArquivoAutos[] = lida.data.arquivos.map((a, i) => ({
    nome: a.nome,
    bytes: a.bytes,
    caminho: `${id}/${i + 1}.pdf`,
  }));
  const { error } = await sb.from('autos_leituras').insert({
    id,
    numero_processo: lida.data.numero,
    arquivos,
    status: 'enviando',
    enviado_por: auth.userId,
  });
  if (error) {
    console.error('[autos] não criou:', error.message);
    return { ok: false, error: 'Não deu para começar o envio. Tente de novo.' };
  }
  const envios: { caminho: string; token: string }[] = [];
  for (const a of arquivos) {
    const r = await sb.storage.from(BUCKET_AUTOS).createSignedUploadUrl(a.caminho);
    if (r.error) {
      console.error('[autos] não assinou o envio:', r.error.message);
      await sb.from('autos_leituras').delete().eq('id', id);
      return { ok: false, error: 'Não deu para começar o envio. Tente de novo.' };
    }
    envios.push({ caminho: a.caminho, token: r.data.token });
  }
  return { ok: true, id, envios };
}

/** O envio caiu no meio: não deixa arquivo solto. */
export async function desistirDoEnvio(id: string): Promise<void> {
  const auth = await exigirPerfil(PODE_VER);
  if (!auth.ok) return;
  const sb = createServiceClient();
  const { data } = await sb
    .from('autos_leituras')
    .delete()
    .eq('id', id)
    .eq('status', 'enviando')
    .eq('enviado_por', auth.userId)
    .select('arquivos')
    .maybeSingle<{ arquivos: ArquivoAutos[] }>();
  if (data) await sb.storage.from(BUCKET_AUTOS).remove(data.arquivos.map((a) => a.caminho));
}

/** Começa a ler e libera a tela: a leitura continua no servidor. */
export async function comecarLeitura(id: string): Promise<Result> {
  const auth = await exigirPerfil(PODE_VER);
  if (!auth.ok) return auth;
  const sb = createServiceClient();
  const { data: linha, error } = await sb
    .from('autos_leituras')
    .select('numero_processo')
    .eq('id', id)
    .maybeSingle<{ numero_processo: string }>();
  if (error || !linha) {
    if (error) console.error('[autos] não achou a leitura:', error.message);
    return { ok: false, error: 'Não deu para começar a leitura. Tente de novo.' };
  }
  const negado = await semAcesso(auth, linha.numero_processo);
  if (negado) return { ok: false, error: negado };
  try {
    if (!(await pegarParaLer(sb, id)))
      return { ok: false, error: 'Estes autos já estão em leitura.' };
  } catch (e) {
    console.error('[autos]', e);
    return { ok: false, error: 'Não deu para começar a leitura. Tente de novo.' };
  }
  after(() => rodarLeitura(sb, id));
  return { ok: true };
}

type Linha = {
  id: string;
  status: StatusAutos;
  erro: string | null;
  arquivos: ArquivoAutos[];
  paginas: number | null;
  resultado: ResultadoAutos | null;
  created_at: string;
  lida_em: string | null;
  parecer_decisao: 'aprovado' | 'reprovado' | null;
  parecer_texto: string | null;
  revisado_em: string | null;
  autor: { nome: string } | null;
  revisor: { nome: string } | null;
};

/** A leitura mais nova deste processo. Quem não pode ver recebe `pode: false`. */
export async function autosDoProcesso(
  numero: string,
): Promise<{ pode: false } | { pode: true; podeAprovar: boolean; autos: AutosDaTela | null }> {
  const auth = await exigirPerfil(PODE_VER);
  if (!auth.ok) return { pode: false };
  if (await semAcesso(auth, numero)) return { pode: false };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('autos_leituras')
    .select(
      'id, status, erro, arquivos, paginas, resultado, created_at, lida_em, parecer_decisao, parecer_texto, revisado_em, autor:usuarios!enviado_por(nome), revisor:usuarios!revisado_por(nome)',
    )
    .eq('numero_processo', normalizarCnj(numero))
    .neq('status', 'enviando')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<Linha>();
  if (error) {
    console.error('[autos] não leu:', error.message);
    return { pode: false };
  }
  const podeAprovar = (PODE_APROVAR as readonly string[]).includes(auth.role);
  if (!data) return { pode: true, podeAprovar, autos: null };
  const parou =
    data.status === 'lendo' && Date.now() - Date.parse(data.lida_em ?? '') > LENDO_VALE_MS;
  return {
    pode: true,
    podeAprovar,
    autos: {
      id: data.id,
      status: parou ? 'erro' : (data.status as AutosDaTela['status']),
      erro: parou ? 'A leitura parou no meio. Tente de novo.' : data.erro,
      arquivos: data.arquivos.map((a) => a.nome),
      paginas: data.paginas,
      enviadoPor: data.autor?.nome ?? null,
      quando: data.created_at,
      resultado: data.resultado,
      revisao:
        data.parecer_decisao && data.parecer_texto && data.revisado_em
          ? {
              decisao: data.parecer_decisao,
              texto: data.parecer_texto,
              por: data.revisor?.nome ?? null,
              quando: data.revisado_em,
            }
          : null,
    },
  };
}

/** Abre um dos PDFs. O endereço vale 2 minutos. */
export async function abrirAutos(id: string, indice: number): Promise<Result<{ url: string }>> {
  const auth = await exigirPerfil(PODE_VER);
  if (!auth.ok) return auth;
  const sb = createServiceClient();
  const { data } = await sb
    .from('autos_leituras')
    .select('numero_processo, arquivos')
    .eq('id', id)
    .maybeSingle<{ numero_processo: string; arquivos: ArquivoAutos[] }>();
  if (!data) return { ok: false, error: 'Arquivo não encontrado.' };
  const negado = await semAcesso(auth, data.numero_processo);
  if (negado) return { ok: false, error: negado };
  const a = data.arquivos[indice];
  if (!a) return { ok: false, error: 'Arquivo não encontrado.' };
  const r = await sb.storage.from(BUCKET_AUTOS).createSignedUrl(a.caminho, 120);
  if (r.error) return { ok: false, error: 'Não deu para abrir o arquivo. Tente de novo.' };
  return { ok: true, url: r.data.signedUrl };
}

/**
 * O admin corrigiu e decidiu, ainda no Banco, antes de existir operação.
 * Parecer dado não muda: para rever, envia os autos de novo.
 */
export async function revisarParecer(
  id: string,
  decisao: 'aprovado' | 'reprovado',
  texto: string,
): Promise<Result> {
  const auth = await exigirPerfil(PODE_APROVAR);
  if (!auth.ok) return auth;
  const t = texto.trim();
  if (!t) return { ok: false, error: 'Escreva o parecer.' };
  if (t.length > 50_000) return { ok: false, error: 'O parecer ficou longo demais.' };
  if (decisao !== 'aprovado' && decisao !== 'reprovado')
    return { ok: false, error: 'Decisão inválida.' };
  const { data, error } = await createServiceClient()
    .from('autos_leituras')
    .update({
      parecer_decisao: decisao,
      parecer_texto: t,
      revisado_por: auth.userId,
      revisado_em: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('status', 'pronto')
    .is('revisado_em', null)
    .select('id');
  if (error) {
    console.error('[autos] não gravou o parecer:', error.message);
    return { ok: false, error: 'Não deu para guardar o parecer. Tente de novo.' };
  }
  if (data.length === 0) return { ok: false, error: 'Este parecer já foi dado.' };
  return { ok: true };
}
