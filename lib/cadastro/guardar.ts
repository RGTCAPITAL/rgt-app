import type { SupabaseClient } from '@supabase/supabase-js';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { BUCKET_DOCUMENTOS } from '@/lib/documentos/arquivo';
import { iaConfigurada } from '@/lib/ia/client';
import { lerTudo } from '@/lib/regras/executar';
import { createServiceClient } from '@/lib/supabase/service';
import { inicioDoDia, numeroDoAmbiente } from '@/lib/triagem/limites';
import { custoMaximo, lerDocumento, MODELO_CADASTRO, SEM_RESPOSTA } from './ler-documento';
import { ArquivoError, prepararArquivo, type ArquivoPreparado } from './preparar-arquivo';
import {
  contar,
  NAO_COMECOU,
  situacaoDoArquivo,
  VOLTA_AMANHA,
  type Documento,
  type LinhaLeitura,
  type Linhas,
  type SituacaoIA,
} from './situacao';

/**
 * O caminho de uma leitura no banco (tabela documento_leituras): lendo, pronto
 * ou erro. Só servidor, com a chave de serviço, depois de conferir o perfil e se
 * a pessoa enxerga a operação.
 */

const TABELA = 'documento_leituras';
const NAO_CHEGOU = 'Este arquivo não chegou inteiro. Envie de novo.';

/** Trava de gasto, só por trás: nenhuma tela fala dela. Sem a variável, tudo desligado. */
const limiteUsdDia = () => numeroDoAmbiente('CADASTRO_LIMITE_USD_DIA', 0);
export const cadastroLigado = () => limiteUsdDia() > 0 && iaConfigurada();

/** Só o código: a mensagem do banco pode repetir o que se tentou gravar. */
const erroDoBanco = (oQue: string, e: { code?: string }) =>
  new Error(`${oQue}: erro ${e.code || 'sem código'}`);

async function gastoDeHoje(sb: SupabaseClient): Promise<number> {
  const linhas = await lerTudo<{ custo_usd: number | string }>('gasto do cadastro', (de, ate) =>
    sb
      .from(TABELA)
      .select('documento_id, custo_usd')
      .gte('lido_em', inicioDoDia(hojeEmSaoPaulo()))
      .order('documento_id')
      .range(de, ate),
  );
  return linhas.reduce((a, l) => a + Number(l.custo_usd), 0);
}

/** Nem o menor arquivo cabe no que resta do dia? Lança se não der para saber o gasto. */
export const limiteAtingido = async (sb: SupabaseClient): Promise<boolean> =>
  (await gastoDeHoje(sb)) + custoMaximo({ tokens: 0 }) > limiteUsdDia();

export async function lerLinhas(
  sb: SupabaseClient,
  documentos: readonly Documento[],
): Promise<Linhas> {
  if (documentos.length === 0) return new Map();
  const { data, error } = await sb
    .from(TABELA)
    .select('documento_id, status, resultado, escaneado, erro, custo_usd, tentativas, lido_em')
    .in(
      'documento_id',
      documentos.map((d) => d.id),
    )
    .returns<LinhaLeitura[]>();
  if (error) throw erroDoBanco('ler as leituras', error);
  return new Map(data.map((l) => [l.documento_id, l]));
}

export async function situacaoDaIA(
  sb: SupabaseClient,
  documentos: readonly Documento[],
  linhas: Linhas,
): Promise<SituacaoIA> {
  const n = contar(documentos, linhas);
  return { ...n, limite: n.novos > 0 && (await limiteAtingido(sb)) ? VOLTA_AMANHA : null };
}

/** Não deu para saber: a faixa não aparece, mas a tela continua sendo a de quem usa a IA. */
const NAO_SEI: SituacaoIA = { temArquivo: false, novos: 0, lendo: 0, prontos: 0, limite: null };

/**
 * Para a página. null = a IA está desligada. Uma falha do banco não pode parecer
 * isso: a tela jogaria fora o que a pessoa está digitando.
 */
export async function situacaoNaTela(documentos: readonly Documento[]): Promise<SituacaoIA | null> {
  if (!cadastroLigado()) return null;
  try {
    const sb = createServiceClient();
    return await situacaoDaIA(sb, documentos, await lerLinhas(sb, documentos));
  } catch (e) {
    console.error('[cadastro] a faixa não apareceu:', e instanceof Error ? e.message : 'erro');
    return NAO_SEI;
  }
}

/** A vez de ler um arquivo: só quem tem a vez lê e grava. */
export type Vez = {
  documentoId: string;
  caminho: string;
  tentativa: number;
  /** O que as tentativas anteriores gastaram. */
  custoAntes: number;
};

/**
 * Marca "lendo". De dois cliques juntos, um só pega: o arquivo nunca lido tem uma
 * linha só (a chave é o documento), e o que falhou só muda se ainda estiver como
 * este clique viu.
 *
 * @returns null = não é para ler (já foi lido, falhou duas vezes) ou outro pegou.
 */
export async function pegarParaLer(
  sb: SupabaseClient,
  doc: Documento,
  atual: LinhaLeitura | undefined,
  userId: string,
): Promise<Vez | null> {
  if (situacaoDoArquivo(atual) !== 'novo') return null;
  const tentativa = (atual?.tentativas ?? 0) + 1;
  const campos = {
    status: 'lendo',
    erro: null,
    tentativas: tentativa,
    lido_por: userId,
    lido_em: new Date().toISOString(),
  };
  const { data, error } = atual
    ? await sb
        .from(TABELA)
        .update(campos)
        .eq('documento_id', doc.id)
        .eq('status', atual.status)
        .eq('tentativas', atual.tentativas)
        .eq('lido_em', atual.lido_em)
        .select('documento_id')
    : await sb
        .from(TABELA)
        .upsert(
          { documento_id: doc.id, ...campos },
          { onConflict: 'documento_id', ignoreDuplicates: true },
        )
        .select('documento_id');
  if (error) throw erroDoBanco('começar a ler', error);
  if (!data.length) return null;
  return {
    documentoId: doc.id,
    caminho: doc.storage_path,
    tentativa,
    custoAntes: Number(atual?.custo_usd ?? 0),
  };
}

/** Só grava quem ainda tem a vez. false = a vez passou, ou apagaram o arquivo. */
async function mudar(sb: SupabaseClient, v: Vez, campos: Record<string, unknown>) {
  const { data, error } = await sb
    .from(TABELA)
    .update(campos)
    .eq('documento_id', v.documentoId)
    .eq('status', 'lendo')
    .eq('tentativas', v.tentativa)
    .select('documento_id');
  if (error) throw erroDoBanco('gravar a leitura', error);
  return data.length > 0;
}

/** O fim da leitura já foi pago: insiste antes de desistir. */
async function gravar(sb: SupabaseClient, v: Vez, campos: Record<string, unknown>) {
  for (const espera of [1_000, 4_000, 0]) {
    try {
      await mudar(sb, v, campos);
      return true;
    } catch (e) {
      registrar(v, e);
      if (espera) await new Promise((ok) => setTimeout(ok, espera));
    }
  }
  return false;
}

/** No registro do sistema vai só o código do arquivo e o motivo, sem nada do que foi lido. */
const registrar = (v: Vez, e: unknown) =>
  console.error('[cadastro]', v.documentoId, e instanceof Error ? e.message : 'erro');

const falhou = (sb: SupabaseClient, v: Vez, erro: string, custoUsd = 0) =>
  gravar(sb, v, { status: 'erro', erro, custo_usd: v.custoAntes + custoUsd });

/** Não chegou a ler: devolve a reserva e não conta como tentativa. */
const devolver = (sb: SupabaseClient, v: Vez, erro: string) =>
  gravar(sb, v, {
    status: 'erro',
    erro,
    custo_usd: v.custoAntes,
    tentativas: v.tentativa - 1,
  });

/**
 * Baixa, prepara e reserva um arquivo por vez, e lê os que passaram ao mesmo
 * tempo. Roda depois da resposta, com a tela já liberada. Nunca lança.
 */
export async function rodarLeituras(
  sb: SupabaseClient,
  vezes: readonly Vez[],
  ler: typeof lerDocumento = lerDocumento,
): Promise<void> {
  const leituras: Promise<void>[] = [];
  for (const v of vezes) {
    const arquivo = await preparar(sb, v);
    if (arquivo && (await reservar(sb, v, arquivo))) leituras.push(lerEGravar(sb, v, arquivo, ler));
  }
  await Promise.all(leituras);
}

/** null = o arquivo não existe. Lança se foi o Storage ou a rede que caiu. */
async function baixar(sb: SupabaseClient, v: Vez): Promise<Uint8Array | null> {
  const { data, error } = await sb.storage.from(BUCKET_DOCUMENTOS).download(v.caminho);
  // O Storage devolve um Blob.
  if (data) return new Uint8Array(await data.arrayBuffer());
  if (error?.statusCode === '404') return null;
  throw new Error(`baixar o arquivo: erro ${error?.statusCode || 'sem código'}`);
}

async function preparar(sb: SupabaseClient, v: Vez): Promise<ArquivoPreparado | null> {
  let bytes: Uint8Array | null;
  try {
    bytes = await baixar(sb, v);
  } catch (e) {
    registrar(v, e);
    await devolver(sb, v, NAO_COMECOU);
    return null;
  }
  let motivo = NAO_CHEGOU;
  try {
    if (bytes) return await prepararArquivo(bytes);
  } catch (e) {
    if (e instanceof ArquivoError) motivo = e.message;
  }
  await falhou(sb, v, motivo);
  return null;
}

/** Guarda o pior custo antes de conferir o limite: dois cliques juntos se enxergam. */
async function reservar(sb: SupabaseClient, v: Vez, arquivo: ArquivoPreparado): Promise<boolean> {
  try {
    const minha = await mudar(sb, v, {
      custo_usd: v.custoAntes + custoMaximo(arquivo),
      escaneado: arquivo.escaneado,
      lido_em: new Date().toISOString(),
    });
    if (!minha) return false;
    if ((await gastoDeHoje(sb)) <= limiteUsdDia()) return true;
    await devolver(sb, v, VOLTA_AMANHA);
  } catch (e) {
    // Sem saber o gasto do dia, ninguém gasta.
    registrar(v, e);
    await devolver(sb, v, NAO_COMECOU);
  }
  return false;
}

async function lerEGravar(
  sb: SupabaseClient,
  v: Vez,
  arquivo: ArquivoPreparado,
  ler: typeof lerDocumento,
): Promise<void> {
  const r = await ler(v.documentoId, arquivo);
  const guardou =
    r.ok &&
    (await gravar(sb, v, {
      status: 'pronto',
      erro: null,
      resultado: r.resultado,
      modelo: MODELO_CADASTRO,
      custo_usd: v.custoAntes + r.custoUsd,
    }));
  if (guardou) return;
  // IA fora do ar ou sem saldo, sem cobrar: a culpa não é do arquivo. Contando como
  // tentativa, dois cliques numa queda condenariam uma foto boa.
  if (!r.ok && r.erro === SEM_RESPOSTA && r.custoUsd === 0) {
    await devolver(sb, v, SEM_RESPOSTA);
    return;
  }
  // O banco recusou a leitura: sem isto ela ficaria "lendo" e seria paga de novo.
  await falhou(sb, v, r.ok ? NAO_COMECOU : r.erro, r.custoUsd);
}
