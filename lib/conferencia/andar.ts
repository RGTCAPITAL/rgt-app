import { randomUUID } from 'node:crypto';
import { after } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { avisarConferenciaPronta } from '@/lib/avisos/gravar';
import { buscarPorCnj } from '@/lib/djen/client';
import { consolidarProcesso } from '@/lib/djen/consolidar';
import { classificarDevedor } from '@/lib/djen/devedor-publico';
import { DjenError, type Publicacao } from '@/lib/djen/types';
import { createServiceClient } from '@/lib/supabase/service';
import { somarSituacoes } from './carregar';
import { lerPublicacoes, resumoDaVenda } from './ler';
import type { Leitura } from './tipos';

/**
 * O trabalhador de "Conferir planilha": consulta o Diário um precatório por vez
 * e guarda o que ele diz. Só servidor, com a chave de serviço.
 *
 * As regras que mandam aqui:
 *   1. só um servidor consulta por vez (conferencia_vez): o Diário aceita umas
 *      18 consultas por minuto no total, não por servidor;
 *   2. cada resultado é gravado na hora: se o servidor cair, o próximo continua;
 *   3. Diário fora do ar não é culpa do precatório: para, descansa e não gasta
 *      as tentativas de ninguém. A falha só conta se ele responder a outro número.
 */

/** Até quando começa consulta nova. Com CONSULTA_MS cabe nos 300 s da rota. */
const PRAZO_MS = 190_000;
/** O cliente do Diário tenta de novo sozinho; passou disso, não espera mais. */
const CONSULTA_MS = 90_000;
const VEZ_MS = 4 * 60_000;
const DESCANSO_MS = 5 * 60_000;
const POR_LOTE = 10;
const MAX_TENTATIVAS = 5;
const ERROS_SEGUIDOS = 3;
/** Consulta que falhou depois disto já conta como Diário lento. */
const FALHA_LENTA_MS = 45_000;
/** Quantas publicações o Diário devolve por consulta. */
const TETO_PUBLICACOES = 100;

/**
 * Alertas que falam de venda (lib/djen/red-flags.ts): quem decide a venda é a
 * situação. O X7 e o 3 parecem outra coisa, mas saem do texto padrão da venda e
 * dos honorários do advogado.
 */
const ALERTAS_DE_VENDA = new Set(['1', '1a', '1b', '1c', '2', '3', '3a', 'X7']);

const ESFERA: Partial<Record<string, string>> = {
  federal: 'Federal',
  estadual: 'Estadual',
  municipal: 'Municipal',
};

type Item = { id: string; conferencia_id: string; numero: string; tentativas: number };
type Consultar = (numero: string) => Promise<Publicacao[]>;

class Demorou extends Error {}

const mensagem = (e: unknown) =>
  e instanceof DjenError ? e.codigo : e instanceof Error ? e.message : String(e);

/** Com 100 publicações pode haver mais, e a venda pode estar nas que não vieram. */
function comTeto(l: Leitura, vieram: number): Leitura {
  if (vieram < TETO_PUBLICACOES || (l.situacao !== 'livre' && l.situacao !== 'so_advogado'))
    return l;
  return {
    ...l,
    situacao: 'conferir',
    motivo:
      'Tem publicação demais: a plataforma só leu as 100 mais novas. Veja se há venda nas antigas.',
  };
}

/** O que vai para a função conferencia_gravar (as chaves são as da migration 074). */
export function paraGravar(todas: readonly Publicacao[]) {
  // Publicação cancelada não diz nada, como no resto da plataforma.
  const publicacoes = todas.filter((p) => !p.cancelamento);
  const l = comTeto(lerPublicacoes(publicacoes), todas.length);
  const { advogado, redFlags } = consolidarProcesso(publicacoes);
  // O Postgres recusa o caractere nulo, e o texto vem de fora.
  return semNulos({
    situacao: l.situacao,
    motivo: l.motivo,
    credor: l.credor,
    devedor: l.devedor,
    esfera: l.devedor ? (ESFERA[classificarDevedor(l.devedor).classe] ?? null) : null,
    vendas: l.vendas,
    pct_credor: l.pctCredor,
    pct_outros: l.pctOutros,
    avisos: l.avisos,
    publicacoes: l.publicacoes,
    ultima_publicacao: l.ultimaPublicacao,
    trecho: l.trecho,
    trecho_em: l.trechoEm,
    advogado_nome: advogado?.nome ?? null,
    advogado_oab: advogado?.oab ?? null,
    alertas: redFlags.filter((c) => !ALERTAS_DE_VENDA.has(c)),
    resumo: resumoDaVenda(l),
  });
}

const semNulos = <T>(v: T): T =>
  JSON.parse(
    JSON.stringify(v, (_, x) => (typeof x === 'string' ? x.replaceAll('\0', '') : x)),
  ) as T;

// A vez ---------------------------------------------------------------------------------

/** Pega ou renova a vez. false = outro servidor está consultando (ou é descanso). */
async function pegarVez(sb: SupabaseClient, eu: string, agoraMs: number): Promise<boolean> {
  const { data, error } = await sb
    .from('conferencia_vez')
    .update({ dono: eu, ate: new Date(agoraMs + VEZ_MS).toISOString() })
    .eq('id', 1)
    .or(`ate.lt."${new Date(agoraMs).toISOString()}",dono.eq.${eu}`)
    .select('id');
  if (error) throw new Error(`pegar a vez: ${error.message}`);
  return data.length > 0;
}

async function soltarVez(sb: SupabaseClient, eu: string, ateMs: number) {
  const { error } = await sb
    .from('conferencia_vez')
    .update({ dono: null, ate: new Date(ateMs).toISOString() })
    .eq('dono', eu);
  // Sem soltar, ela vence sozinha em 4 minutos.
  if (error) console.error('[conferencia] não soltou a vez:', error.message);
}

// Um precatório ---------------------------------------------------------------------------

async function comLimite<T>(tarefa: Promise<T>, ms: number): Promise<T> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, falha) => {
    relogio = setTimeout(() => falha(new Demorou('o Diário demorou demais')), ms);
  });
  try {
    return await Promise.race([tarefa, limite]);
  } finally {
    clearTimeout(relogio);
  }
}

/** Bloqueio (403) ou pedido demais (429): o problema é o Diário, não o número. */
const recusouTodos = (e: unknown) =>
  e instanceof DjenError && (e.codigo === 'RATE_LIMIT' || /\bHTTP (403|429)\b/.test(e.message));

async function contarTentativa(sb: SupabaseClient, item: Item) {
  const tentativas = item.tentativas + 1;
  const { error } = await sb
    .from('conferencia_itens')
    .update({ tentativas, ...(tentativas >= MAX_TENTATIVAS && { status: 'erro' }) })
    .eq('conferencia_id', item.conferencia_id)
    .eq('numero', item.numero)
    .eq('status', 'pendente');
  if (error) throw new Error(`contar a tentativa: ${error.message}`);
}

/**
 * O Diário não respondeu a este: 'recusou' (a todos), 'demorou' ou 'falhou'.
 * Respondeu: 'ok', ou 'nao_guardou' quando o problema foi nosso.
 */
async function conferirUm(
  sb: SupabaseClient,
  item: Item,
  consultar: Consultar,
): Promise<'ok' | 'nao_guardou' | 'falhou' | 'demorou' | 'recusou'> {
  let publicacoes: Publicacao[];
  try {
    publicacoes = await comLimite(consultar(item.numero), CONSULTA_MS);
  } catch (e) {
    console.error('[conferencia] o Diário não respondeu:', item.id, mensagem(e));
    if (recusouTodos(e)) return 'recusou';
    return e instanceof Demorou ? 'demorou' : 'falhou';
  }
  try {
    const { error } = await sb.rpc('conferencia_gravar', {
      p_numero: item.numero,
      p: paraGravar(publicacoes),
    });
    if (error) throw new Error(`gravar: ${error.message}`);
    return 'ok';
  } catch (e) {
    console.error('[conferencia] não guardou:', item.id, mensagem(e));
    await contarTentativa(sb, item);
    return 'nao_guardou';
  }
}

/**
 * Quando ninguém responde: o Diário caiu ou são estes números? Pergunta por um
 * que já respondeu antes. Sem nenhum para comparar, vale a primeira hipótese.
 */
async function diarioDePe(sb: SupabaseClient, consultar: Consultar): Promise<boolean> {
  const { data, error } = await sb
    .from('precatorio_vendas')
    .select('numero')
    .order('conferida_em', { ascending: false })
    .limit(1);
  const conhecido = (data as { numero: string }[] | null)?.[0]?.numero;
  if (error || !conhecido) return false;
  return comLimite(consultar(conhecido), CONSULTA_MS).then(
    () => true,
    () => false,
  );
}

// A volta -----------------------------------------------------------------------------------

/** O precatório parcelado tem uma linha por ano: consulta uma vez só. */
async function proximos(sb: SupabaseClient): Promise<Item[]> {
  const { data, error } = await sb.rpc('conferencia_proximos', { p_quantos: POR_LOTE });
  if (error) throw new Error(`próximos: ${error.message}`);
  return [...new Map(((data ?? []) as Item[]).map((i) => [i.numero, i])).values()];
}

/** Fecha as que terminaram e avisa quem subiu. O banco devolve cada uma só uma vez. */
async function fecharProntas(sb: SupabaseClient) {
  const { data, error } = await sb.rpc('conferencia_fechar_prontas');
  if (error) throw new Error(`fechar: ${error.message}`);
  const prontas = (data ?? []) as { id: string; nome: string; criado_por: string | null }[];
  if (prontas.length === 0) return;
  const somas = await somarSituacoes(
    sb,
    prontas.map((c) => c.id),
  ).catch((e) => {
    console.error('[conferencia]', mensagem(e));
    return new Map<string, never>();
  });
  for (const c of prontas) {
    if (!c.criado_por) continue;
    const contagem = Object.fromEntries(
      Object.entries(somas.get(c.id) ?? {}).map(([situacao, f]) => [situacao, f.qtd]),
    );
    await avisarConferenciaPronta(
      { id: c.id, nome: c.nome, destinatario: c.criado_por, contagem },
      sb,
    );
  }
}

/** Consulta os que faltam até o prazo. Se outro servidor está com a vez, sai. */
export async function andar(p: {
  sb: SupabaseClient;
  consultar: Consultar;
  prazoMs: number;
  agora?: () => number;
}): Promise<void> {
  const { sb, consultar, agora = Date.now } = p;
  const ate = agora() + p.prazoMs;
  const eu = randomUUID();
  if (!(await pegarVez(sb, eu, agora()))) return;

  let seguidos = 0;
  let fora = false;
  /** Falharam desde a última resposta do Diário: ainda não se sabe de quem é a culpa. */
  const emDuvida = new Map<string, Item>();
  const contarEmDuvida = async () => {
    for (const item of emDuvida.values()) await contarTentativa(sb, item);
    emDuvida.clear();
  };
  try {
    await fecharProntas(sb);
    while (!fora && agora() < ate) {
      // A cada lote pergunta de novo: a lista pequena que chegou agora passa na frente.
      const lote = await proximos(sb);
      if (lote.length === 0) break;
      for (const item of lote) {
        if (agora() >= ate) break;
        if (!(await pegarVez(sb, eu, agora()))) return;
        const inicio = agora();
        const r = await conferirUm(sb, item, consultar);
        // Três falhas lentas não cabem no prazo: a primeira já pede a pergunta de controle.
        const lenta = r === 'falhou' && agora() - inicio > FALHA_LENTA_MS;
        if (r === 'ok' || r === 'nao_guardou') await contarEmDuvida();
        else if (r === 'recusou') emDuvida.clear();
        else emDuvida.set(item.numero, item);
        seguidos = r === 'ok' ? 0 : seguidos + 1;
        fora = r === 'recusou' || r === 'demorou' || lenta || seguidos >= ERROS_SEGUIDOS;
        if (fora) break;
      }
      if (fora && emDuvida.size > 0 && agora() < ate && (await diarioDePe(sb, consultar))) {
        await contarEmDuvida();
        seguidos = 0;
        fora = false;
      }
      await fecharProntas(sb);
    }
  } finally {
    await soltarVez(sb, eu, fora ? agora() + DESCANSO_MS : 0);
  }
}

/** Tem conferência andando e ninguém consultando? Duas leituras leves, juntas. */
async function temTrabalho(sb: SupabaseClient): Promise<boolean> {
  const [vez, andando] = await Promise.all([
    sb.from('conferencia_vez').select('id').lt('ate', new Date().toISOString()),
    sb.from('conferencias').select('id').eq('status', 'andando').limit(1),
  ]);
  const erro = vez.error ?? andando.error;
  if (erro) throw new Error(erro.message);
  return vez.data!.length > 0 && andando.data!.length > 0;
}

/**
 * O Diário não atendeu e a conferência está descansando: até quando. Só nesse
 * descanso a vez fica sem dono e com hora marcada. Null = tudo andando.
 */
export async function diarioParadoAte(): Promise<string | null> {
  const { data } = await createServiceClient()
    .from('conferencia_vez')
    .select('ate')
    .is('dono', null)
    .gt('ate', new Date().toISOString())
    .maybeSingle<{ ate: string }>();
  return data?.ate ?? null;
}

/** Continua as conferências depois de responder. Quem chama precisa de maxDuration 300. */
export function andarDepois(): void {
  after(async () => {
    try {
      const sb = createServiceClient();
      if (!(await temTrabalho(sb))) return;
      await andar({ sb, consultar: (n) => buscarPorCnj(n, { esperas429: 1 }), prazoMs: PRAZO_MS });
    } catch (e) {
      console.error('[conferencia] parou:', mensagem(e));
    }
  });
}
