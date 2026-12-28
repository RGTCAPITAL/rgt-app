import type { SupabaseClient } from '@supabase/supabase-js';
import { interpretarBusca } from '@/lib/prospeccao/filtros-banco';
import { lerEmLotes } from '@/lib/regras/executar';
import type {
  Aviso,
  Fatia,
  ItemConferencia,
  ResumoConferencia,
  Situacao,
  StatusConferencia,
  StatusItem,
  Venda,
} from './tipos';

/**
 * Leituras de "Conferir planilha". O cliente é o da pessoa: a RLS só mostra
 * para admin e gestão.
 */

/** Antes da migration 074 a tabela não existe: a plataforma segue como era. */
const SEM_TABELA = new Set(['PGRST205', '42P01']);

const RE_UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** false = o banco ainda não tem a tabela (ou não respondeu): o botão some. */
export async function conferenciaDisponivel(sb: SupabaseClient): Promise<boolean> {
  const { error } = await sb.from('conferencias').select('id').limit(1);
  if (error && !SEM_TABELA.has(error.code))
    console.error('[conferencia] não deu para ver se existe:', error.message);
  return !error;
}

// Conferências ----------------------------------------------------------------------

const COLUNAS_CONFERENCIA =
  'id, nome, status, created_at, concluida_em, autor:usuarios!conferencias_criado_por_fkey(nome)';

type LinhaConferencia = {
  id: string;
  nome: string;
  status: StatusConferencia;
  created_at: string;
  concluida_em: string | null;
  autor: { nome: string | null } | null;
};

type PorSituacao = ResumoConferencia['porSituacao'];

/** Quantas linhas e quanto dinheiro em cada situação. A conta é do banco: aqui viriam só 1.000 linhas. */
export async function somarSituacoes(
  sb: SupabaseClient,
  ids: string[],
): Promise<Map<string, PorSituacao>> {
  const { data, error } = await sb.rpc('conferencia_resumo', { p_ids: ids });
  if (error) throw new Error(`resumo da conferência: ${error.message}`);
  const linhas = (data ?? []) as {
    conferencia_id: string;
    situacao: keyof PorSituacao;
    qtd: number;
    soma: number;
    qtd_mandar: number;
    soma_mandar: number;
  }[];
  const m = new Map<string, PorSituacao>();
  for (const l of linhas) {
    const p = m.get(l.conferencia_id) ?? {};
    p[l.situacao] = {
      qtd: Number(l.qtd),
      soma: Number(l.soma),
      mandar: { qtd: Number(l.qtd_mandar), soma: Number(l.soma_mandar) },
    };
    m.set(l.conferencia_id, p);
  }
  return m;
}

function paraResumo(l: LinhaConferencia, porSituacao: PorSituacao): ResumoConferencia {
  const total = Object.values(porSituacao).reduce<Fatia>(
    (t, f) => ({ qtd: t.qtd + f.qtd, soma: Math.round((t.soma + f.soma) * 100) / 100 }),
    { qtd: 0, soma: 0 },
  );
  return {
    id: l.id,
    nome: l.nome,
    status: l.status,
    criadaEm: l.created_at,
    concluidaEm: l.concluida_em,
    criadaPor: l.autor?.nome ?? null,
    total,
    porSituacao,
  };
}

/** As 30 mais novas. A que ainda está subindo fica de fora. */
export async function listarConferencias(sb: SupabaseClient): Promise<ResumoConferencia[]> {
  const { data, error } = await sb
    .from('conferencias')
    .select(COLUNAS_CONFERENCIA)
    .neq('status', 'montando')
    .order('created_at', { ascending: false })
    .limit(30)
    .returns<LinhaConferencia[]>();
  if (error) throw new Error(`conferências: ${error.message}`);
  if (data.length === 0) return [];
  const somas = await somarSituacoes(
    sb,
    data.map((l) => l.id),
  );
  return data.map((l) => paraResumo(l, somas.get(l.id) ?? {}));
}

export async function carregarConferencia(
  sb: SupabaseClient,
  id: string,
): Promise<ResumoConferencia | null> {
  if (!RE_UUID.test(id)) return null;
  const { data, error } = await sb
    .from('conferencias')
    .select(COLUNAS_CONFERENCIA)
    .eq('id', id)
    .maybeSingle<LinhaConferencia>();
  if (error) {
    if (SEM_TABELA.has(error.code)) return null;
    throw new Error(`conferência: ${error.message}`);
  }
  if (!data) return null;
  return paraResumo(data, (await somarSituacoes(sb, [id])).get(id) ?? {});
}

// Itens -------------------------------------------------------------------------------

export const COLUNAS_ITEM =
  'id, ordem, numero, origem, valor, orcamento, natureza, status, situacao, motivo, credor, devedor, vendas, pct_credor, pct_outros, avisos, publicacoes, ultima_publicacao, trecho, trecho_em, consultado_em, prospeccao_id';

export type LinhaItem = {
  id: string;
  ordem: number;
  numero: string;
  origem: string | null;
  valor: number | null;
  orcamento: number | null;
  natureza: string | null;
  status: StatusItem;
  situacao: Situacao | null;
  motivo: string | null;
  credor: string | null;
  devedor: string | null;
  vendas: Venda[] | null;
  pct_credor: number | null;
  pct_outros: number | null;
  avisos: Aviso[] | null;
  publicacoes: number | null;
  ultima_publicacao: string | null;
  trecho: string | null;
  trecho_em: string | null;
  consultado_em: string | null;
  prospeccao_id: string | null;
};

const numero = (v: number | null) => (v === null ? null : Number(v));

export function paraItem(l: LinhaItem): ItemConferencia {
  return {
    id: l.id,
    ordem: l.ordem,
    numero: l.numero,
    origem: l.origem,
    valor: numero(l.valor),
    orcamento: l.orcamento,
    natureza: l.natureza,
    status: l.status,
    situacao: l.situacao,
    motivo: l.motivo,
    credor: l.credor,
    devedor: l.devedor,
    vendas: l.vendas ?? [],
    pctCredor: numero(l.pct_credor),
    pctOutros: numero(l.pct_outros),
    avisos: l.avisos ?? [],
    publicacoes: l.publicacoes,
    ultimaPublicacao: l.ultima_publicacao,
    trecho: l.trecho,
    trechoEm: l.trecho_em,
    consultadoEm: l.consultado_em,
    prospeccaoId: l.prospeccao_id,
  };
}

/** Uma página de itens, maior valor primeiro, com o total do filtro. */
export async function carregarItens(
  sb: SupabaseClient,
  id: string,
  f: {
    situacao?: Situacao | 'pendente' | 'erro';
    q?: string;
    pagina: number;
    porPagina: number;
  },
): Promise<{ itens: ItemConferencia[]; total: number }> {
  if (!RE_UUID.test(id)) return { itens: [], total: 0 };

  const recorte = () => {
    let q = sb
      .from('conferencia_itens')
      .select(COLUNAS_ITEM, { count: 'exact' })
      .eq('conferencia_id', id);
    if (f.situacao)
      q = q.eq(
        f.situacao === 'pendente' || f.situacao === 'erro' ? 'status' : 'situacao',
        f.situacao,
      );
    // interpretarBusca só deixa passar letra e dígito: nada quebra o filtro.
    const busca = interpretarBusca(f.q ?? '');
    if (busca?.tipo === 'numero')
      q = q.or(`numero.like.*${busca.digitos}*,origem.like.*${busca.digitos}*`);
    if (busca?.tipo === 'texto') q = q.ilike('credor', `%${busca.partes.join('%')}%`);
    return q.order('valor', { ascending: false, nullsFirst: false }).order('ordem');
  };

  const porPagina = Math.min(Math.max(1, Math.trunc(f.porPagina)), 1000);
  const de = (Math.max(1, Math.trunc(f.pagina)) - 1) * porPagina;
  const lista = await recorte()
    .range(de, de + porPagina - 1)
    .returns<LinhaItem[]>();
  // Página depois da última: vem vazia, mas com o total para a tela voltar.
  if (lista.error?.code === 'PGRST103') {
    const { count } = await recorte().range(0, 0);
    return { itens: [], total: count ?? 0 };
  }
  if (lista.error) throw new Error(`itens da conferência: ${lista.error.message}`);
  return { itens: lista.data.map(paraItem), total: lista.count ?? 0 };
}

// Banco de processos ---------------------------------------------------------------------

type LinhaDoBanco = {
  numero_processo: string;
  numero_precatorio?: string | null;
  qtd_rps?: number;
};

/**
 * Por quais números a venda de uma linha do Banco pode estar guardada. A lista
 * antiga de Alagoas guarda o processo de origem e, quando ele tem um precatório
 * só, o número dele ao lado (às vezes com dígitos grudados no fim). Mesma regra
 * em distribuir_processos (migration 074).
 */
export function numerosDaVenda(l: LinhaDoBanco): string[] {
  const doPrecatorio = l.qtd_rps === 1 ? (l.numero_precatorio ?? '').replace(/\D/g, '') : '';
  return [l.numero_processo, doPrecatorio.slice(0, 20)].filter((n) => n.length === 20);
}

/** As linhas do Banco com o que a última conferência disse de venda. */
export async function comVendas<T extends LinhaDoBanco>(sb: SupabaseClient, linhas: T[]) {
  type Venda = { numero: string; situacao: Situacao; resumo: string | null; conferida_em: string };
  let achadas: Venda[] = [];
  try {
    achadas = await lerEmLotes<Venda>(
      'vendas do Banco',
      [...new Set(linhas.flatMap(numerosDaVenda))],
      (lote, a, b) =>
        sb
          .from('precatorio_vendas')
          .select('numero, situacao, resumo, conferida_em')
          .in('numero', lote)
          .order('numero')
          .range(a, b),
    );
  } catch (e) {
    // Sem a etiqueta o Banco segue: a distribuição confere de novo no banco de dados.
    console.error('[conferencia] vendas do Banco:', e instanceof Error ? e.message : e);
  }
  const porNumero = new Map(achadas.map((v) => [v.numero, v]));
  return linhas.map((l) => {
    const vendas = numerosDaVenda(l).flatMap((n) => porNumero.get(n) ?? []);
    const v = vendas.find((x) => x.situacao === 'credor_vendeu') ?? vendas[0];
    return v
      ? {
          ...l,
          venda_situacao: v.situacao,
          venda_resumo: v.resumo,
          venda_conferida_em: v.conferida_em,
        }
      : l;
  });
}

/** Sem os que o credor já vendeu: a IA não gasta leitura nem telefone com eles. */
export async function semVendidos<T extends LinhaDoBanco>(
  sb: SupabaseClient,
  linhas: T[],
): Promise<T[]> {
  const vendidos = new Set<LinhaDoBanco>();
  for (const [i, l] of (await comVendas(sb, linhas)).entries())
    if ('venda_situacao' in l && l.venda_situacao === 'credor_vendeu') vendidos.add(linhas[i]!);
  return linhas.filter((l) => !vendidos.has(l));
}
