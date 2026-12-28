'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { exigirPerfil } from '@/lib/auth/roles';
import { andarDepois } from '@/lib/conferencia/andar';
import {
  ehDeAlagoas,
  LINHAS_POR_ENVIO,
  MAX_LINHAS,
  VAI_PRO_BANCO,
  type LinhaPlanilha,
  type Situacao,
} from '@/lib/conferencia/tipos';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';

/**
 * Os cliques de "Conferir planilha". Só admin e gestão. As tabelas não aceitam
 * escrita do login da pessoa: quem grava é o servidor, depois de conferir quem é.
 */

type Resposta<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const PAGINA = '/admin/prospeccao/conferir';
const UMA_HORA_MS = 60 * 60_000;

const Id = z.uuid();
// O Postgres recusa o caractere nulo, e planilha velha às vezes traz.
const texto = (max: number) =>
  z
    .string()
    .max(max)
    .transform((s) => s.replaceAll('\0', ''));

const Nova = z.object({
  nome: texto(200)
    .transform((s) => s.trim())
    .pipe(z.string().min(1)),
  colunas: z.array(texto(200)).min(1).max(100),
});

const Linha = z.object({
  numero: z.string().regex(/^\d{20}$/),
  origem: texto(100).nullable(),
  valor: z.number().min(0).lt(1e12).nullable(),
  orcamento: z.number().int().min(1900).max(2200).nullable(),
  natureza: texto(200).nullable(),
  original: z.array(z.union([texto(32_767), z.number(), z.null()])).max(100),
});

const Pedaco = z
  .object({
    id: Id,
    inicio: z.number().int().min(0),
    linhas: z.array(Linha).min(1).max(LINHAS_POR_ENVIO),
  })
  .refine((p) => p.inicio + p.linhas.length <= MAX_LINHAS);

const Situacoes = z.array(z.enum(VAI_PRO_BANCO as [Situacao, ...Situacao[]])).min(1);

const NAO_ACHEI = 'Não achei esta conferência. Atualize a página.';

/** O motivo do banco vai para o log; a pessoa lê uma frase que ajuda. */
function falhou(onde: string, erro: { message: string }, frase: string) {
  console.error(`[conferencia] ${onde}:`, erro.message);
  return { ok: false as const, error: frase };
}

export async function criarConferencia(p: {
  nome: string;
  colunas: string[];
}): Promise<Resposta<{ id: string }>> {
  const pessoa = await exigirPerfil(['admin', 'gestao']);
  if (!pessoa.ok) return pessoa;
  const nova = Nova.safeParse(p);
  if (!nova.success)
    return { ok: false, error: 'Dê um nome à lista (até 200 letras) e confira as colunas.' };

  const sb = createServiceClient();
  // Sobra de envio que a pessoa largou no meio. Se falhar, não atrapalha o novo.
  const { error: erroSobra } = await sb
    .from('conferencias')
    .delete()
    .eq('status', 'montando')
    .eq('criado_por', pessoa.userId)
    .lt('created_at', new Date(Date.now() - UMA_HORA_MS).toISOString());
  if (erroSobra) console.error('[conferencia] não limpou a sobra:', erroSobra.message);

  const { data, error } = await sb
    .from('conferencias')
    .insert({ ...nova.data, criado_por: pessoa.userId })
    .select('id')
    .single<{ id: string }>();
  if (error) return falhou('não criou', error, 'Não consegui começar. Tente de novo.');
  return { ok: true, id: data.id };
}

export async function enviarLinhas(p: {
  id: string;
  inicio: number;
  linhas: LinhaPlanilha[];
}): Promise<Resposta> {
  const pessoa = await exigirPerfil(['admin', 'gestao']);
  if (!pessoa.ok) return pessoa;
  const pedaco = Pedaco.safeParse(p);
  if (!pedaco.success)
    return {
      ok: false,
      error: `Tem linha que não consegui ler. O limite é de ${MAX_LINHAS.toLocaleString('pt-BR')} linhas por planilha.`,
    };
  const { id, inicio, linhas } = pedaco.data;

  const sb = createServiceClient();
  const { data: minha, error: erroMinha } = await sb
    .from('conferencias')
    .select('id')
    .eq('id', id)
    .eq('status', 'montando')
    .eq('criado_por', pessoa.userId)
    .maybeSingle();
  if (erroMinha)
    return falhou('não conferiu o envio', erroMinha, 'O envio parou no meio. Tente de novo.');
  if (!minha) return { ok: false, error: 'Este envio já terminou. Suba a planilha de novo.' };

  // Repetir o mesmo pedaço não duplica: a posição da linha é única na conferência.
  const { error } = await sb.from('conferencia_itens').upsert(
    linhas.map((l, i) => {
      const deFora = !ehDeAlagoas(l.numero);
      return {
        ...l,
        conferencia_id: id,
        ordem: inicio + i,
        status: deFora ? 'feito' : 'pendente',
        situacao: deFora ? 'outro_tribunal' : null,
      };
    }),
    { onConflict: 'conferencia_id,ordem', ignoreDuplicates: true },
  );
  if (error) return falhou('não guardou as linhas', error, 'O envio parou no meio. Tente de novo.');
  return { ok: true };
}

/** A planilha inteira subiu: começa a consultar. Clicar duas vezes não muda nada. */
export async function iniciarConferencia(id: string): Promise<Resposta> {
  const pessoa = await exigirPerfil(['admin', 'gestao']);
  if (!pessoa.ok) return pessoa;
  if (!Id.safeParse(id).success) return { ok: false, error: NAO_ACHEI };

  const sb = createServiceClient();
  const { data: conferencia, error: erroLer } = await sb
    .from('conferencias')
    .select('status, linhas:conferencia_itens(count)')
    .eq('id', id)
    .eq('criado_por', pessoa.userId)
    .maybeSingle<{ status: string; linhas: { count: number }[] }>();
  if (erroLer) return falhou('não leu', erroLer, 'Não consegui começar. Tente de novo.');
  if (!conferencia) return { ok: false, error: NAO_ACHEI };
  if (conferencia.status === 'montando') {
    if (!conferencia.linhas[0]?.count)
      return { ok: false, error: 'Nenhuma linha chegou. Suba a planilha de novo.' };
    const { error } = await sb
      .from('conferencias')
      .update({ status: 'andando' })
      .eq('id', id)
      .eq('status', 'montando');
    if (error) return falhou('não começou', error, 'Não consegui começar. Tente de novo.');
  }
  andarDepois();
  revalidatePath(PAGINA);
  return { ok: true };
}

/** Os que não deu para consultar voltam para a fila. */
export async function tentarDeNovo(id: string): Promise<Resposta> {
  const pessoa = await exigirPerfil(['admin', 'gestao']);
  if (!pessoa.ok) return pessoa;
  if (!Id.safeParse(id).success) return { ok: false, error: NAO_ACHEI };

  const sb = createServiceClient();
  const frase = 'Não consegui recomeçar. Tente de novo.';
  const { error: erroItens } = await sb
    .from('conferencia_itens')
    .update({ status: 'pendente', tentativas: 0 })
    .eq('conferencia_id', id)
    .eq('status', 'erro');
  if (erroItens) return falhou('não voltou os itens', erroItens, frase);
  // Pelos que esperam, e não pelos que acabaram de voltar: assim o segundo
  // clique conserta se o primeiro parou aqui no meio.
  const { data: esperando, error: erroLer } = await sb
    .from('conferencia_itens')
    .select('id')
    .eq('conferencia_id', id)
    .eq('status', 'pendente')
    .limit(1);
  if (erroLer) return falhou('não leu os itens', erroLer, frase);
  if (esperando.length > 0) {
    const { error } = await sb
      .from('conferencias')
      .update({ status: 'andando', concluida_em: null })
      .eq('id', id)
      .eq('status', 'pronta');
    if (error) return falhou('não recomeçou', error, frase);
    andarDepois();
  }
  revalidatePath(`${PAGINA}/${id}`);
  return { ok: true };
}

/** Apaga a conferência e as linhas dela. O que já foi para o Banco continua lá. */
export async function apagarConferencia(id: string): Promise<Resposta> {
  const pessoa = await exigirPerfil(['admin', 'gestao']);
  if (!pessoa.ok) return pessoa;
  if (!Id.safeParse(id).success) return { ok: false, error: NAO_ACHEI };

  const { error } = await createServiceClient().from('conferencias').delete().eq('id', id);
  if (error) return falhou('não apagou', error, 'Não consegui apagar. Tente de novo.');
  revalidatePath(PAGINA);
  return { ok: true };
}

export async function mandarParaBanco(
  id: string,
  situacoes: Situacao[],
): Promise<
  Resposta<{
    novos: number;
    jaEstavam: number;
    semNome: number;
    mudaram: number;
    lote: string;
  }>
> {
  const pessoa = await exigirPerfil(['admin', 'gestao']);
  if (!pessoa.ok) return pessoa;
  if (!Id.safeParse(id).success) return { ok: false, error: NAO_ACHEI };
  const quais = Situacoes.safeParse(situacoes);
  if (!quais.success)
    return { ok: false, error: 'Só vai para o Banco o que o credor ainda não vendeu.' };

  // Com o login da pessoa: a função do banco confere o perfil outra vez.
  const { data, error } = await (
    await createClient()
  ).rpc('conferencia_mandar_banco', { p_conferencia: id, p_situacoes: quais.data });
  if (error)
    return falhou(
      'não mandou para o Banco',
      error,
      error.code === 'P0002' ? NAO_ACHEI : 'Não consegui mandar para o Banco. Tente de novo.',
    );
  const r = data as {
    novos: number;
    ja_estavam: number;
    sem_nome: number;
    mudaram: number;
    lote: string;
  };
  revalidatePath('/admin/prospeccao');
  revalidatePath(`${PAGINA}/${id}`);
  return {
    ok: true,
    novos: r.novos,
    jaEstavam: r.ja_estavam,
    semNome: r.sem_nome,
    mudaram: r.mudaram,
    lote: r.lote,
  };
}
