import type { SupabaseClient } from '@supabase/supabase-js';
import { mascararCnj } from '@/lib/djen/mappers';
import { limparTexto } from './freios';
import { numeroDoAmbiente } from './limites';

/**
 * Consulta PAGA ao cadastro do tribunal (Judit, R$ 1,50 no pré-pago), usada
 * pela IA de triagem quando o Diário não responde. Só servidor.
 *
 * A regra que manda aqui é nunca pagar duas vezes pelo mesmo processo. O pedido
 * (POST) cobra; ler a resposta (GET) é grátis. Então:
 *   1. a linha em dd_judit_consultas nasce ANTES do pedido e reserva o processo;
 *   2. o número do pedido é guardado assim que volta;
 *   3. se a resposta não chegou a tempo, a próxima leitura só busca de novo;
 *   4. se não sabemos se o pedido foi aceito (caiu a rede), não repete sozinho.
 */

const URL_PEDIDOS = 'https://requests.production.judit.io';
const CUSTO_REAIS = 1.5;
/** A resposta vem em ~13 s, mas o pedido só fecha minutos depois. */
const ESPERA_MAX_MS = 100_000;
/** Depois da primeira resposta, quanto esperar por outra do mesmo processo. */
const ESPERA_EXTRA_MS = 15_000;
const INTERVALO_MS = 4_000;
const MAX_ANDAMENTOS = 45;

type Parte = { name?: string; person_type?: string; side?: string; main_document?: string };
type ProcessoTribunal = {
  code?: string;
  instance?: number;
  amount?: number | null;
  phase?: string;
  status?: string;
  classifications?: { name?: string }[];
  parties?: Parte[];
  steps?: { step_date?: string; content?: string }[];
};
export type Resposta = { response_type?: string; response_data?: ProcessoTribunal };

/** O que fica em dd_judit_consultas.payload_bruto. */
type Guardado = {
  fonte: 'triagem';
  request_id?: string;
  /** O fornecedor recusou o pedido: não cobrou, dá pra pedir de novo. */
  recusado?: boolean;
  /** Recusou porque o saldo da conta acabou. */
  sem_saldo?: boolean;
  page_data?: Resposta[];
};

export const SEM_DADOS =
  'Os dados do tribunal não estão disponíveis agora. Decida com o que já leu.';

function chave(): string | undefined {
  return process.env.JUDIT_API_KEY || process.env.JUDIT_API_KEY_TESTE;
}

/** Tem chave da Judit neste ambiente? Sem ela, toda consulta volta sem dados. */
export const juditConfigurada = (): boolean => Boolean(chave());

/**
 * Tempo mínimo pra começar uma consulta paga: o pedido (até 30 s) e uns 20 s
 * de espera (a resposta costuma vir em 13). Se a resposta não chegar até o
 * prazo de quem pediu, o pedido fica guardado e a próxima leitura busca de graça.
 */
export const TEMPO_MIN_CONSULTA_MS = 50_000;

/** Teto de consultas pagas por dia, somando todo mundo. 0 desliga. */
export function limiteDoDia(): number {
  return numeroDoAmbiente('TRIAGEM_LIMITE_CONSULTAS_DIA', 5);
}

/** O texto que a IA lê. CPF e CNPJ não vão: só se vieram ou não. */
export function textoDoTribunal(respostas: Resposta[]): string {
  const linhas: string[] = [];
  for (const r of respostas) {
    const d = r.response_data;
    if (r.response_type !== 'lawsuit' || !d) continue;
    linhas.push(
      `Processo ${d.code}, grau ${d.instance}, classe ${(d.classifications ?? []).map((c) => c.name).join(', ')}, fase ${d.phase}, situação ${d.status}, valor cadastrado ${d.amount ?? 'não veio'}`,
    );
    for (const p of d.parties ?? [])
      linhas.push(
        `- ${p.name} | ${p.person_type} | lado ${p.side} | CPF/CNPJ ${p.main_document ? 'encontrado e guardado pelo sistema' : 'não veio'}`,
      );
    const passos = [...(d.steps ?? [])].sort((a, b) =>
      String(b.step_date).localeCompare(String(a.step_date)),
    );
    linhas.push(`Andamentos, do mais novo para o mais velho (${passos.length} no total):`);
    for (const s of passos.slice(0, MAX_ANDAMENTOS))
      linhas.push(`${String(s.step_date).slice(0, 10)} ${limparTexto(s.content).slice(0, 600)}`);
  }
  return linhas.length > 0 ? linhas.join('\n') : 'O tribunal não devolveu dados desse processo.';
}

/** Consultas pagas da triagem desde `inicioDoDia` (o pedido recusado não conta). */
export async function consultasDoDia(sb: SupabaseClient, inicioDoDia: string): Promise<number> {
  const { count, error } = await sb
    .from('dd_judit_consultas')
    .select('id', { count: 'exact', head: true })
    .eq('payload_bruto->>fonte', 'triagem')
    .is('payload_bruto->recusado', null)
    .gte('created_at', inicioDoDia);
  if (error) throw new Error(`consultas do dia: ${error.message}`);
  return count ?? 0;
}

/** Depois de "sem saldo", quanto tempo ninguém pede nada (a recusa não cobra). */
const ESPERA_SEM_SALDO_MS = 10 * 60_000;

/**
 * O saldo da Judit acabou há pouco? Na noite de 20/12/2026 o sistema insistiu
 * 177 vezes sem avisar. Passado o prazo, um pedido testa se já recarregaram.
 */
export async function juditSemSaldo(sb: SupabaseClient, agora = Date.now()): Promise<boolean> {
  const { count, error } = await sb
    .from('dd_judit_consultas')
    .select('id', { count: 'exact', head: true })
    .eq('payload_bruto->>sem_saldo', 'true')
    .gte('created_at', new Date(agora - ESPERA_SEM_SALDO_MS).toISOString());
  if (error) throw new Error(`saldo da Judit: ${error.message}`);
  return (count ?? 0) > 0;
}

async function chamar(caminho: string, init?: RequestInit): Promise<Response> {
  return fetch(`${URL_PEDIDOS}${caminho}`, {
    ...init,
    headers: { 'api-key': chave()!, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(30_000),
  });
}

/** Grátis. Devolve null se ainda não chegou nada. */
async function buscarResposta(requestId: string, ate: number): Promise<Resposta[] | null> {
  const inicio = Date.now();
  let primeira = 0;
  let ultima: Resposta[] = [];
  while (Date.now() - inicio < ESPERA_MAX_MS && Date.now() + INTERVALO_MS < ate) {
    try {
      const st = await chamar(`/requests/${requestId}`);
      const pronto = st.ok && (await st.json()).status === 'completed';
      const r = await chamar(`/responses?request_id=${requestId}&page=1&page_size=100`);
      if (r.ok) {
        const dados = ((await r.json()).page_data ?? []) as Resposta[];
        if (dados.length > ultima.length) primeira = Date.now();
        ultima = dados;
        if (pronto) return ultima;
        if (ultima.length > 0 && Date.now() - primeira > ESPERA_EXTRA_MS) return ultima;
      }
    } catch {
      // Falha de leitura não custa nada: tenta de novo até acabar o tempo.
    }
    await new Promise((ok) => setTimeout(ok, INTERVALO_MS));
  }
  return ultima.length > 0 ? ultima : null;
}

/**
 * O que já existe da consulta de um processo:
 *   - 'pronta':    resposta guardada, ler é de graça;
 *   - 'esperando': pedido pago, resposta ainda não veio (buscar é de graça);
 *   - 'travada':   pedido sem número (a rede caiu no meio) ou sem resposta há
 *                  mais de uma semana: não sai sozinho, fica pra uma pessoa.
 * Sem linha (ou só pedidos recusados, que não cobram): consultar vai pagar.
 */
export type EstadoConsulta = 'pronta' | 'esperando' | 'travada';

const ESPERA_TRAVADA_MS = 7 * 24 * 60 * 60_000;

export function estadoDaConsulta(
  payload: Guardado,
  criadoEm: string,
  agora: number,
): EstadoConsulta {
  if (payload.page_data) return 'pronta';
  if (!payload.request_id) return 'travada';
  return agora - Date.parse(criadoEm) > ESPERA_TRAVADA_MS ? 'travada' : 'esperando';
}

/** O estado da consulta guardada de cada processo (20 dígitos) que já tem uma. */
export async function consultasGuardadas(
  sb: SupabaseClient,
  cnjs: string[],
  agora: number,
): Promise<Map<string, EstadoConsulta>> {
  const estados = new Map<string, EstadoConsulta>();
  for (let i = 0; i < cnjs.length; i += 100) {
    const { data, error } = await sb
      .from('dd_judit_consultas')
      .select('numero_processo, payload_bruto, created_at')
      .in('numero_processo', cnjs.slice(i, i + 100))
      .eq('payload_bruto->>fonte', 'triagem')
      .is('payload_bruto->recusado', null)
      .order('created_at')
      .returns<{ numero_processo: string; payload_bruto: Guardado; created_at: string }[]>();
    if (error) throw new Error(`consultas do tribunal: ${error.message}`);
    // A primeira de cada processo é a que vale (a mesma que consultarTribunal lê).
    for (const c of data ?? [])
      if (!estados.has(c.numero_processo))
        estados.set(c.numero_processo, estadoDaConsulta(c.payload_bruto, c.created_at, agora));
  }
  return estados;
}

/**
 * Dados do tribunal de um processo (20 dígitos), em texto pra IA. Usa o que já
 * foi pago; só pede de novo se nunca pediu. Nunca lança.
 */
export async function consultarTribunal(
  sb: SupabaseClient,
  cnj: string,
  /** Quem pediu; null = leitura automática. */
  userId: string | null,
  inicioDoDia: string,
  /** Teto de consultas pagas hoje pra quem chama (a leitura automática usa menos). */
  limite: number = limiteDoDia(),
  /** Hora (ms) em que quem pediu precisa da resposta; depois disso, não espera. */
  ate: number = Infinity,
): Promise<string> {
  if (!chave()) return SEM_DADOS;
  const teto = Math.min(limite, limiteDoDia());
  try {
    const ler = () =>
      sb
        .from('dd_judit_consultas')
        .select('id, payload_bruto')
        .eq('numero_processo', cnj)
        .eq('payload_bruto->>fonte', 'triagem')
        .is('payload_bruto->recusado', null)
        .order('created_at')
        .order('id')
        .limit(1)
        .maybeSingle<{ id: string; payload_bruto: Guardado }>();

    const { data: antes, error: erroLer } = await ler();
    if (erroLer) throw erroLer;
    let id = antes?.id;
    let requestId = antes?.payload_bruto.request_id;
    if (antes?.payload_bruto.page_data) return textoDoTribunal(antes.payload_bruto.page_data);
    // Reservado, mas sem número de pedido: alguém está pedindo agora, ou a rede
    // caiu no meio. Pode ter sido cobrado, então não repete.
    if (antes && !requestId) return SEM_DADOS;

    const salvar = async (
      payload: Guardado,
      status: 'ok' | 'not_found' | 'error',
      erro?: string,
    ) => {
      const { error } = await sb
        .from('dd_judit_consultas')
        .update({
          payload_bruto: payload,
          status,
          erro_msg: erro ?? null,
          credito_gasto: payload.recusado ? 0 : CUSTO_REAIS,
        })
        .eq('id', id!);
      if (error) console.error('[tribunal] não gravou:', error, payload.request_id);
    };

    if (!requestId) {
      // Sem tempo pra esperar a resposta, não paga.
      if (Date.now() + TEMPO_MIN_CONSULTA_MS > ate) return SEM_DADOS;
      if (await juditSemSaldo(sb)) return SEM_DADOS;
      const { count, error: erroConta } = await sb
        .from('dd_judit_consultas')
        .select('id', { count: 'exact', head: true })
        .eq('payload_bruto->>fonte', 'triagem')
        .is('payload_bruto->recusado', null)
        .gte('created_at', inicioDoDia);
      if (erroConta) throw erroConta;
      if ((count ?? 0) >= teto) return SEM_DADOS;

      const { data: nova, error: erroReserva } = await sb
        .from('dd_judit_consultas')
        .insert({
          operacao_id: null,
          numero_processo: cnj,
          tipo_consulta: 'processo',
          payload_bruto: { fonte: 'triagem' } satisfies Guardado,
          status: 'error',
          erro_msg: 'pedido em andamento',
          credito_gasto: CUSTO_REAIS,
          criado_por: userId,
        })
        .select('id, created_at')
        .single<{ id: string; created_at: string }>();
      if (erroReserva) throw erroReserva;
      // Dois cliques ao mesmo tempo reservam duas linhas: só a primeira paga.
      const { data: dona } = await ler();
      if (dona?.id !== nova.id) {
        await sb.from('dd_judit_consultas').delete().eq('id', nova.id);
        return SEM_DADOS;
      }
      // Três leituras de processos diferentes podem passar juntas pela conta
      // acima. Recontando com a própria reserva: só passa quem cabe no teto.
      const { count: ateAqui, error: erroReconta } = await sb
        .from('dd_judit_consultas')
        .select('id', { count: 'exact', head: true })
        .eq('payload_bruto->>fonte', 'triagem')
        .is('payload_bruto->recusado', null)
        .gte('created_at', inicioDoDia)
        .or(
          `created_at.lt."${nova.created_at}",and(created_at.eq."${nova.created_at}",id.lte.${nova.id})`,
        );
      if (erroReconta || (ateAqui ?? Infinity) > teto) {
        await sb.from('dd_judit_consultas').delete().eq('id', nova.id);
        return SEM_DADOS;
      }
      id = nova.id;

      // Um pedido só, sem repetição automática: cada POST aceito é cobrado.
      const r = await chamar('/requests', {
        method: 'POST',
        body: JSON.stringify({
          search: { search_type: 'lawsuit_cnj', search_key: mascararCnj(cnj) },
          with_attachments: false,
        }),
      });
      const corpo = (await r.json().catch(() => null)) as { request_id?: string } | null;
      if (!r.ok) {
        const semSaldo = JSON.stringify(corpo ?? '').includes('INSUFFICIENT_CREDITS');
        await salvar(
          {
            fonte: 'triagem',
            recusado: r.status < 500 || undefined,
            sem_saldo: semSaldo || undefined,
          },
          'error',
          semSaldo ? 'sem saldo na Judit' : `HTTP ${r.status}`,
        );
        if (semSaldo) console.error('[tribunal] a Judit está SEM SALDO: recarregar a conta.');
        return SEM_DADOS;
      }
      requestId = corpo?.request_id;
      if (!requestId) return SEM_DADOS;
      await salvar({ fonte: 'triagem', request_id: requestId }, 'error', 'esperando a resposta');
    }

    const respostas = await buscarResposta(requestId, ate);
    if (!respostas) return SEM_DADOS;
    const achou = respostas.some((x) => x.response_type === 'lawsuit');
    await salvar(
      { fonte: 'triagem', request_id: requestId, page_data: respostas },
      achou ? 'ok' : 'not_found',
    );
    return textoDoTribunal(respostas);
  } catch (e) {
    console.error('[tribunal] falhou:', e);
    return SEM_DADOS;
  }
}
