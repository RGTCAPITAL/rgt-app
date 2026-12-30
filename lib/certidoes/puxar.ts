import type { SupabaseClient } from '@supabase/supabase-js';
import { avisarCertidoesProntas } from '@/lib/avisos/gravar';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { BUCKET_DOCUMENTOS, caminhoDocumento } from '@/lib/documentos/arquivo';
import { fecharTarefasDeDocumentos } from '@/lib/documentos/completos';
import { inicioDoDia, numeroDoAmbiente } from '@/lib/triagem/limites';
import { pedirContinuacao } from './continuar';
import * as directdata from './directdata';
import { interpretar, type Leitura } from './interpretar';
import { lerPapel } from './ler-papel';
import { juntarPapel, NAO_LIDO, type Papel } from './papel';
import { certidoesDaOperacao } from './carregar';
import { contarResultados, novidadesDepoisDe } from './situacao';
import {
  DOCUMENTOS_DA_CONSULTA,
  EM_ANDAMENTO,
  PDF_NAO_ABRIU,
  SEM_CADASTRO,
  faltaOutra,
  mesmoLugar,
  nomeComLugar,
  type Consulta,
  type StatusConsulta,
  type Uf,
} from './tipos';

/**
 * O caminho de uma certidão no banco (tabela certidao_consultas). Só servidor,
 * com a chave de serviço, depois de conferir a pessoa.
 *
 * As regras que mandam aqui:
 *   1. a linha nasce ANTES do pedido, e o banco só aceita uma em andamento por
 *      certidão da operação: dois cliques não pagam duas vezes;
 *   2. buscar a resposta é de graça, então quem estiver com a tela aberta pode
 *      continuar de onde o servidor parou;
 *   3. guardar o PDF pode ser repetido sem criar arquivo em dobro;
 *   4. o que a plataforma não entendeu nunca vira "limpa";
 *   5. pedido pago que não chegou a tempo é procurado de novo, uma vez, antes de
 *      pagar outro.
 */

type Api = Pick<typeof directdata, 'pedir' | 'buscar' | 'baixarPdf'>;

/** Passou disso sem sair do lugar: o servidor caiu no meio. */
const PARADA_MS = 3 * 60_000;
/** O TRF5 leva uns 3 minutos. Passou disso, para de esperar e avisa. */
const DESISTE_MS = 20 * 60_000;
/** O "Tentar de novo" ainda procura a resposta do pedido que já foi pago. */
const REABRE_MS = 24 * 60 * 60_000;
const INTERVALO_MS = 6_000;
/**
 * Até quando o servidor começa uma volta nova, contado do clique. A página
 * deixa 300 s, e a última volta ainda pode levar 35 s de busca e 45 s de PDF.
 */
const ACOMPANHA_MS = 200_000;

/** Trava de segurança, só por trás: nenhuma tela fala de gasto. */
export const limiteCertidoesDia = () => numeroDoAmbiente('CERTIDAO_LIMITE_DIA', 60);

type Linha = {
  id: string;
  operacao_id: string;
  lote: string;
  consulta: Consulta;
  uf: Uf;
  uid: string | null;
  status: StatusConsulta;
  criado_por: string | null;
  created_at: string;
  verificada_em: string | null;
  reaberta_em: string | null;
  operacao: { cedente_nome: string; cedente_cpf: string | null } | null;
};
const COLUNAS =
  'id, operacao_id, lote, consulta, uf, uid, status, criado_por, created_at, verificada_em, reaberta_em, operacao:operacoes(cedente_nome, cedente_cpf)';

const agoraIso = () => new Date().toISOString();
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Grava uma linha por certidão, antes de pedir. A que já está em andamento fica de fora. */
export async function reservar(
  sb: SupabaseClient,
  p: { operacaoId: string; lote: string; consultas: readonly Consulta[]; uf: Uf; userId: string },
): Promise<{ ok: true; quantas: number } | { ok: false; error: string }> {
  const soltar = async () => {
    const { error } = await sb
      .from('certidao_consultas')
      .delete()
      .eq('lote', p.lote)
      .eq('status', 'reservada');
    if (error) console.error('[certidoes] a reserva ficou presa:', error.message, p.lote);
    return !error;
  };

  const feitas = await Promise.all(
    p.consultas.map(async (consulta) => {
      const antiga = await reabrir(sb, { ...p, consulta });
      if (antiga) return { error: antiga.error, reaberta: true };
      const { error } = await sb.from('certidao_consultas').insert({
        operacao_id: p.operacaoId,
        lote: p.lote,
        consulta,
        uf: p.uf,
        status: 'reservada',
        criado_por: p.userId,
      });
      return { error, reaberta: false };
    }),
  );
  const reabertas = feitas.filter((f) => f.reaberta && !f.error).length;
  const novas = feitas.filter((f) => !f.reaberta && !f.error).length;
  /**
   * Nada novo sai, mas a que voltou a esperar não custa: segue. Se a reserva não
   * soltou, o lote para aqui: seguir pagaria as que acabaram de ser recusadas.
   */
  const recusar = async (error: string) => {
    const soltou = await soltar();
    return soltou && reabertas
      ? { ok: true as const, quantas: reabertas }
      : { ok: false as const, error };
  };
  // 23505 = outra pessoa (ou o outro clique) já está puxando esta.
  const erros = feitas.flatMap((f) => (f.error && f.error.code !== '23505' ? [f.error] : []));
  if (erros.length) {
    console.error('[certidoes] não reservou:', erros[0].message);
    return recusar('Não deu para começar. Tente de novo.');
  }
  if (novas + reabertas === 0)
    return { ok: false, error: 'Estas certidões já estão sendo puxadas.' };
  if (novas === 0) return { ok: true, quantas: reabertas };

  // Conta já com a própria reserva: dois cliques juntos se enxergam.
  const { count, error } = await sb
    .from('certidao_consultas')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', inicioDoDia(hojeEmSaoPaulo()))
    .or(`custo_brl.gt.0,status.in.(${EM_ANDAMENTO.join(',')})`);
  if (error) {
    console.error('[certidoes] não contou as de hoje:', error.message);
    return recusar('Não deu para começar. Tente de novo.');
  }
  if ((count ?? Infinity) > limiteCertidoesDia()) {
    console.error('[certidoes] teto do dia:', count);
    return recusar('O limite de certidões de hoje acabou. Tente amanhã.');
  }
  return { ok: true, quantas: novas + reabertas };
}

/**
 * O último pedido desta certidão foi pago e não chegou a tempo: volta a esperar
 * por ele, de graça, em vez de pagar outro. Uma vez só; se não vier, o próximo
 * clique pede de novo. null = não há o que reabrir.
 */
async function reabrir(
  sb: SupabaseClient,
  p: { operacaoId: string; lote: string; consulta: Consulta; uf: Uf; userId: string },
): Promise<{ error: { code?: string; message: string } | null } | null> {
  const { data: feitas, error } = await sb
    .from('certidao_consultas')
    .select('id, uf, status, uid, custo_brl, reaberta_em, created_at')
    .eq('operacao_id', p.operacaoId)
    .eq('consulta', p.consulta)
    .order('created_at', { ascending: false })
    .limit(20)
    .returns<
      {
        id: string;
        uf: Uf;
        status: StatusConsulta;
        uid: string | null;
        custo_brl: number;
        reaberta_em: string | null;
        created_at: string;
      }[]
    >();
  if (error) return { error };
  const ultima = feitas.find((c) => mesmoLugar(p.consulta, c.uf, p.uf));
  if (
    ultima?.status !== 'falhou' ||
    !ultima.uid ||
    Number(ultima.custo_brl) === 0 ||
    ultima.reaberta_em ||
    Date.now() - Date.parse(ultima.created_at) > REABRE_MS
  )
    return null;
  const { data, error: erro } = await sb
    .from('certidao_consultas')
    .update({
      status: 'esperando',
      lote: p.lote,
      criado_por: p.userId,
      created_at: agoraIso(),
      reaberta_em: agoraIso(),
      erro: null,
      verificada_em: null,
      concluida_em: null,
      avisado_em: null,
    })
    .eq('id', ultima.id)
    .eq('status', 'falhou')
    .select('id');
  if (erro) return { error: erro };
  return data.length ? { error: null } : null;
}

/** Termina uma linha, só se ela ainda estiver em andamento. */
async function terminar(sb: SupabaseClient, l: { id: string }, campos: Record<string, unknown>) {
  const { error } = await sb
    .from('certidao_consultas')
    .update({ ...campos, concluida_em: agoraIso() })
    .eq('id', l.id)
    .in('status', [...EM_ANDAMENTO]);
  if (error) throw new Error(`gravar a certidão: ${error.message}`);
}

/**
 * Dá como falha, só se ninguém mexeu desde que foi lida: outro pode estar
 * guardando o PDF, ou a pessoa pode ter pedido de novo (aí o lote é outro).
 */
async function falhar(sb: SupabaseClient, l: Linha, campos: Record<string, unknown>) {
  let q = sb
    .from('certidao_consultas')
    .update({ status: 'falhou', concluida_em: agoraIso(), ...campos })
    .eq('id', l.id)
    .eq('lote', l.lote)
    .eq('status', l.status);
  if (l.status === 'guardando' && l.verificada_em) q = q.eq('verificada_em', l.verificada_em);
  const { error } = await q;
  if (error) throw new Error(`gravar a certidão: ${error.message}`);
}

/** Pede as reservadas do lote (é aqui que cobra) e acompanha. Nunca lança. */
export async function rodarLote(
  sb: SupabaseClient,
  lote: string,
  credor: directdata.DadosDoCredor,
  api: Api = directdata,
  tempos: Tempos = {},
): Promise<void> {
  // Os 5 minutos do servidor contam do clique, com o tempo de pedir dentro.
  const inicio = Date.now();
  try {
    const { data, error } = await sb
      .from('certidao_consultas')
      .select('id, consulta')
      .eq('lote', lote)
      .eq('status', 'reservada')
      .returns<{ id: string; consulta: Consulta }[]>();
    if (error) throw new Error(error.message);
    await Promise.all(
      data.map(async ({ id, consulta }) => {
        const r = await api.pedir(consulta, credor);
        if (r.tipo === 'aceito') await guardarNumero(sb, id, r.uid);
        else
          await terminar(
            sb,
            { id },
            {
              status: 'falhou',
              erro: r.erro,
              custo_brl: r.tipo === 'incerto' ? directdata.CUSTO_CERTIDAO_BRL : 0,
            },
          );
      }),
    );
  } catch (e) {
    console.error('[certidoes] não pediu:', lote, e instanceof Error ? e.message : e);
  }
  await acompanharLote(sb, lote, 0, api, tempos, inicio);
}

type Tempos = { acompanhaMs?: number; intervaloMs?: number };

/**
 * Espera as respostas do lote. O servidor só pode ficar 5 minutos por vez; se
 * algum órgão demorar mais, ele chama a si mesmo para continuar (`volta`), e o
 * aviso do sino sai mesmo com a tela fechada. Nunca lança.
 */
export async function acompanharLote(
  sb: SupabaseClient,
  lote: string,
  volta: number,
  api: Api = directdata,
  { acompanhaMs = ACOMPANHA_MS, intervaloMs = INTERVALO_MS }: Tempos = {},
  inicio = Date.now(),
): Promise<void> {
  const ate = inicio + acompanhaMs;
  // Um tropeço do banco não encerra a espera: conta como "ainda falta".
  const olhar = async () => {
    try {
      return await recolher(sb, { lote }, api);
    } catch (e) {
      console.error('[certidoes] a volta falhou:', lote, e instanceof Error ? e.message : e);
      return 1;
    }
  };
  let abertas = await olhar();
  while (abertas > 0 && Date.now() + intervaloMs < ate) {
    await espera(intervaloMs);
    abertas = await olhar();
  }
  if (abertas > 0) await pedirContinuacao(lote, volta + 1);
}

/**
 * Sem o número do pedido a resposta já paga se perde: insiste por mais de um
 * minuto, antes de a linha ser dada como parada (PARADA_MS).
 */
async function guardarNumero(sb: SupabaseClient, id: string, uid: string) {
  for (const pausa of [500, 2_000, 5_000, 10_000, 20_000, 30_000, 0]) {
    const { error } = await sb
      .from('certidao_consultas')
      .update({ uid, status: 'esperando', custo_brl: directdata.CUSTO_CERTIDAO_BRL })
      .eq('id', id)
      .eq('status', 'reservada');
    if (!error) return;
    console.error('[certidoes] não guardou o número do pedido:', error.message, id);
    if (pausa) await espera(pausa);
  }
  console.error('[certidoes] pedido sem dono, buscar à mão:', id, uid);
}

/**
 * Busca as respostas que faltam (de graça) e guarda os PDFs. Devolve quanto
 * ainda falta: as que seguem em andamento e os cliques que não deu para fechar.
 * `folgaMs`: pula a que outro já olhou há pouco.
 */
export async function recolher(
  sb: SupabaseClient,
  de: { lote: string } | { operacaoId: string },
  api: Api = directdata,
  folgaMs = 0,
): Promise<number> {
  // As que já chegaram entram também, até o aviso do clique delas sair.
  const consulta = sb.from('certidao_consultas').select(COLUNAS).is('avisado_em', null);
  const { data, error } = await (
    'lote' in de ? consulta.eq('lote', de.lote) : consulta.eq('operacao_id', de.operacaoId)
  ).returns<Linha[]>();
  if (error) throw new Error(`certidões em andamento: ${error.message}`);

  const andando = data.filter((l) => EM_ANDAMENTO.includes(l.status));
  const abertas = await Promise.all(
    andando.map(async (l) => {
      try {
        return await recolherUma(sb, l, api, folgaMs);
      } catch (e) {
        console.error('[certidoes]', l.consulta, l.id, e instanceof Error ? e.message : e);
        return true;
      }
    }),
  );
  const lotes = new Set(data.map((l) => l.lote));
  const fechados = await Promise.all([...lotes].map((lote) => fecharLote(sb, lote)));
  return abertas.filter(Boolean).length + fechados.filter((ok) => !ok).length;
}

/** true = continua em andamento. */
async function recolherUma(
  sb: SupabaseClient,
  l: Linha,
  api: Api,
  folgaMs: number,
): Promise<boolean> {
  const agora = Date.now();
  const criada = Date.parse(l.created_at);
  const vista = l.verificada_em ? Date.parse(l.verificada_em) : criada;

  if (l.status === 'reservada' || !l.uid) {
    if (agora - criada < PARADA_MS) return true;
    await falhar(sb, l, {
      erro: 'O pedido parou no meio. Tente de novo.',
      // Não dá para saber se chegou a sair: conta como cobrado.
      custo_brl: directdata.CUSTO_CERTIDAO_BRL,
    });
    return false;
  }
  if (l.status === 'guardando' && agora - vista < PARADA_MS) return true;
  if (l.verificada_em && agora - vista < folgaMs) return true;
  await sb
    .from('certidao_consultas')
    .update({ verificada_em: agoraIso() })
    .eq('id', l.id)
    .eq('status', 'esperando');

  const r = await api.buscar(l.uid);
  const passouDoPrazo = agora - criada > DESISTE_MS;
  if (r.tipo === 'esperando' || r.tipo === 'sem_resposta') {
    if (!passouDoPrazo) return true;
    await falhar(sb, l, { erro: 'O órgão não respondeu. Tente de novo.' });
    return false;
  }
  if (r.tipo === 'nao_achou') {
    await falhar(sb, l, {
      erro:
        l.consulta === 'tributos_estaduais'
          ? SEM_CADASTRO
          : 'O órgão não encontrou este CPF. Confira os dados do credor.',
      custo_brl: directdata.CUSTO_CERTIDAO_BRL,
      // Sem isto o próximo clique reabriria esta resposta, com o CPF errado.
      uid: null,
    });
    return false;
  }
  if (r.tipo === 'falhou') {
    // Falha técnica não é cobrada.
    await falhar(sb, l, { erro: r.erro, custo_brl: 0 });
    return false;
  }

  // Só um guarda: quem mudar para "guardando" primeiro.
  const antes = l.status;
  let pegar = sb
    .from('certidao_consultas')
    .update({ status: 'guardando', verificada_em: agoraIso() })
    .eq('id', l.id)
    .eq('lote', l.lote)
    .eq('status', antes);
  if (antes === 'guardando' && l.verificada_em) pegar = pegar.eq('verificada_em', l.verificada_em);
  const { data: minha, error } = await pegar.select('id');
  if (error) throw new Error(error.message);
  if (minha.length === 0) return true;

  const leitura = interpretar(l.consulta, r.corpo, l.operacao?.cedente_nome ?? '');
  if (!leitura) {
    await terminar(sb, l, {
      status: 'falhou',
      erro: 'A resposta veio em um formato que a plataforma não conhece.',
      // Procurar a mesma resposta não adianta: a próxima tentativa pede outra.
      reaberta_em: agoraIso(),
    });
    return false;
  }
  // Quem tem pendência muitas vezes fica sem papel, e isso já é a resposta.
  const pendencia = leitura.resultado === 'pendencia';
  const guardado = await guardarPdf(sb, l, leitura, api);
  if (!guardado.ok) {
    console.error('[certidoes] sem o PDF:', l.id, guardado.erro);
    if (!guardado.definitivo && !passouDoPrazo) {
      const { error: e } = await sb
        .from('certidao_consultas')
        .update({ status: 'esperando' })
        .eq('id', l.id)
        .eq('status', 'guardando');
      if (e) throw new Error(e.message);
      return true;
    }
    // A pendência vale mesmo sem o PDF. O resto espera a próxima tentativa.
    if (!guardado.definitivo && !pendencia) {
      await terminar(sb, l, { status: 'falhou', erro: 'O PDF não veio. Tente de novo.' });
      return false;
    }
  }
  const semPdf = !guardado.ok || (!leitura.url && !pendencia);
  const lida = juntarPapel(leitura, guardado.ok ? guardado.papel : NAO_LIDO);
  const limpaSemPdf = semPdf && lida.resultado === 'limpa';
  const aviso = pendencia
    ? `${PDF_NAO_ABRIU}.`
    : `${PDF_NAO_ABRIU}: baixe no site do órgão e anexe.`;
  await terminar(sb, l, {
    status: 'pronta',
    resultado: limpaSemPdf ? 'conferir' : lida.resultado,
    resumo: semPdf ? `${lida.resumo} ${aviso}` : lida.resumo,
    // Marca a que só ficou sem o PDF: o arquivo anexado à mão resolve (situacao.ts).
    erro: limpaSemPdf ? `${PDF_NAO_ABRIU}.` : null,
    documento_ids: guardado.ok ? guardado.ids : [],
    detalhes: leitura.detalhes,
    processos_total: leitura.processosTotal,
    codigo: leitura.codigo,
    emitida_em: leitura.emitidaEm,
    valida_ate: lida.validaAte,
  });
  return false;
}

/** "certidao-civel-federal-trf5-2026-12-24.pdf" */
export function nomeDoArquivo(consulta: Consulta, uf: Uf, diaIso: string): string {
  const nome = nomeComLugar(consulta, uf)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `certidao-${nome}-${diaIso}.pdf`;
}

/**
 * Baixa o original do órgão e anexa em cada linha da tela que ele preenche. O
 * caminho sai da própria consulta: repetir grava por cima, não duplica.
 */
async function guardarPdf(
  sb: SupabaseClient,
  l: Linha,
  leitura: Leitura,
  api: Api,
): Promise<
  { ok: true; ids: string[]; papel: Papel } | { ok: false; definitivo: boolean; erro: string }
> {
  if (!leitura.url) return { ok: true, ids: [], papel: NAO_LIDO };
  const pdf = await api.baixarPdf(leitura.url);
  if (!pdf.ok) return pdf;

  const nome = nomeDoArquivo(l.consulta, l.uf, leitura.emitidaEm ?? l.created_at.slice(0, 10));
  const arquivos = DOCUMENTOS_DA_CONSULTA[l.consulta].map((tipo) => ({
    tipo,
    caminho: caminhoDocumento(l.operacao_id, tipo, nome, Date.parse(l.created_at)),
  }));
  for (const a of arquivos) {
    const { error } = await sb.storage.from(BUCKET_DOCUMENTOS).upload(a.caminho, pdf.bytes, {
      contentType: 'application/pdf',
      upsert: true,
    });
    if (error) return { ok: false, definitivo: false, erro: `Storage: ${error.message}` };
  }
  const { data, error } = await sb
    .from('documentos')
    .upsert(
      arquivos.map((a) => ({
        operacao_id: l.operacao_id,
        tipo: a.tipo,
        nome_original: nome,
        storage_path: a.caminho,
        mime_type: 'application/pdf',
        tamanho_bytes: pdf.bytes.byteLength,
        uploaded_by: l.criado_por,
      })),
      { onConflict: 'storage_path' },
    )
    .select('id')
    .returns<{ id: string }[]>();
  if (error) return { ok: false, definitivo: false, erro: `documentos: ${error.message}` };
  const papel = await lerPapel(pdf.bytes, {
    tipo: arquivos[0].tipo,
    cpf: l.operacao?.cedente_cpf ?? null,
    nome: l.operacao?.cedente_nome ?? '',
    faltaConhecida: faltaOutra(l.consulta, l.uf) !== null,
  });
  return { ok: true, ids: data.map((d) => d.id), papel };
}

/**
 * Terminou a última do clique: um aviso só no sino, e a tarefa fecha se ficou
 * completa. false = o banco falhou, tem que tentar de novo.
 */
async function fecharLote(sb: SupabaseClient, lote: string): Promise<boolean> {
  try {
    const { count, error } = await sb
      .from('certidao_consultas')
      .select('id', { count: 'exact', head: true })
      .eq('lote', lote)
      .in('status', [...EM_ANDAMENTO]);
    if (error) throw new Error(error.message);
    if (count !== 0) return true;
    // Quem marcar primeiro avisa; o outro recebe zero linhas.
    const { data, error: erroMarca } = await sb
      .from('certidao_consultas')
      .update({ avisado_em: agoraIso() })
      .eq('lote', lote)
      .is('avisado_em', null)
      .select(
        'operacao_id, criado_por, consulta, uf, status, resultado, erro, operacao:operacoes(cedente_nome, etapa_atual)',
      )
      .returns<LinhaFechada[]>();
    if (erroMarca) throw new Error(erroMarca.message);
    if (data.length === 0) return true;
    try {
      await avisarLote(sb, lote, data);
    } catch (e) {
      // O aviso não saiu: desmarca, e a próxima volta (ou a tela aberta) tenta.
      await desmarcarAviso(sb, lote);
      throw e;
    }
    return true;
  } catch (e) {
    console.error('[certidoes] não fechou o lote:', lote, e instanceof Error ? e.message : e);
    return false;
  }
}

/** Se nem isso o banco aceita, ele está fora: insiste por uns 20 segundos. */
async function desmarcarAviso(sb: SupabaseClient, lote: string) {
  for (const pausa of [2_000, 6_000, 12_000, 0]) {
    const { error } = await sb
      .from('certidao_consultas')
      .update({ avisado_em: null })
      .eq('lote', lote);
    if (!error) return;
    console.error('[certidoes] o aviso ficou marcado sem sair:', error.message, lote);
    if (pausa) await espera(pausa);
  }
}

type LinhaFechada = {
  operacao_id: string;
  criado_por: string | null;
  consulta: Consulta;
  uf: Uf;
  status: string;
  resultado: string | null;
  erro: string | null;
  operacao: { cedente_nome: string; etapa_atual: string } | null;
};

/** Lança se o aviso não foi gravado. */
async function avisarLote(sb: SupabaseClient, lote: string, linhas: LinhaFechada[]) {
  const [{ operacao_id: operacaoId, criado_por: quemPuxou, operacao }] = linhas;
  await fecharTarefasDeDocumentos(sb, operacaoId, quemPuxou);
  const n = contarResultados(linhas);
  const avisar = new Set(quemPuxou ? [quemPuxou] : []);
  // Pendência que nasce depois da compra aprovada: quem aprovou fica sabendo.
  const depoisDaCompra = ['cartorio', 'pagamento'].includes(operacao?.etapa_atual ?? '');
  if (depoisDaCompra && n.pendencias + n.conferir > 0)
    for (const id of await quemDecidiuACompra(sb, operacaoId)) avisar.add(id);
  const saiu = await avisarCertidoesProntas(
    { operacaoId, lote, credor: operacao?.cedente_nome ?? '', destinatarios: [...avisar], ...n },
    sb,
  );
  if (!saiu) throw new Error('o aviso não foi gravado');
}

/** Quem aprovou, se a pendência é nova para ele. Sem compra aprovada ("Mudar etapa"), os admins. */
async function quemDecidiuACompra(sb: SupabaseClient, operacaoId: string): Promise<string[]> {
  const { data: ultimo, error } = await sb
    .from('pareceres')
    .select('autor_id, created_at, decisao')
    .eq('operacao_id', operacaoId)
    .eq('tipo', 'investimento')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{ autor_id: string; created_at: string; decisao: string }>();
  if (error) throw new Error(`parecer da compra: ${error.message}`);
  // Operação reaberta depois de um "não": o último parecer não é uma aprovação.
  const compra = ultimo?.decisao === 'aprovado' ? ultimo : null;
  const certidoes = await certidoesDaOperacao(sb, operacaoId);
  if (!certidoes.ok) throw new Error('não leu as certidões da operação');
  if (novidadesDepoisDe(certidoes.certidoes, compra?.created_at ?? null).length === 0) return [];
  if (compra) return [compra.autor_id];
  const { data: admins, error: erroAdmins } = await sb
    .from('usuarios')
    .select('id, perfil:perfis!inner(slug)')
    .eq('ativo', true)
    .eq('perfil.slug', 'admin')
    .returns<{ id: string }[]>();
  if (erroAdmins) throw new Error(`admins: ${erroAdmins.message}`);
  return admins.map((a) => a.id);
}
