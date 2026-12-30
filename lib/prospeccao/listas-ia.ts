/**
 * As listas que a IA monta no Banco (decisão do Mateo, 17/12/2026): a gestão
 * abre em "Prontos para distribuir" e só confere e distribui; as outras são
 * consulta. Processo que a IA ainda não leu não entra em nenhuma.
 *
 * Vale a última decisão de cada processo. Em cima dela, as travas que a
 * distribuição também tem: sem nome do credor, com nome diferente do que a IA leu,
 * com alerta grave no Diário, que o
 * credor já vendeu (Conferir planilha) ou já distribuído por outra linha do
 * Banco, não fica pronto.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import { telefoneParaLigar, type BuscaGravada } from '@/lib/contato/telefone-para-ligar';
import { devedorQueNaoCompra, estadoPeloNome, NAO_COMPRA } from '@/lib/djen/devedor-publico';
import { mascararCnj, normalizarCnj } from '@/lib/djen/mappers';
import { comVendas } from '@/lib/conferencia/carregar';
import { temAlertaGrave } from '@/lib/djen/red-flags';
import { lerEmLotes, lerTudo } from '@/lib/regras/executar';
import { motivoDoCredor } from '@/lib/triagem/credor-confere';
import type { Decisao } from '@/lib/triagem/schema';
import { FAIXAS_VALOR } from './em-que-pe';
import { STATUS_NA_FILA, VISOES_IA, type VisaoIA } from './fila';
import type { FiltrosBanco } from './filtros-banco';
import type { Ordem } from './nota';

export type LeituraDoBanco = {
  prospeccao_id: string;
  decisao: Decisao;
  created_at: string;
  confianca: string | null;
  esfera: string | null;
  devedor: string | null;
  /** Valor do credor citado no texto; '0' ou null quando não aparece. */
  valor: string | null;
  /** Quem a IA leu como credor. */
  credor: string | null;
  processo: {
    numero_processo: string;
    status: string;
    cedente_nome_provavel: string | null;
    red_flags: string[];
    valor_face: number | null;
    numero_precatorio?: string | null;
    qtd_rps?: number;
    /** O que "Conferir planilha" achou. Só admin e gestão leem. */
    venda_situacao?: string;
  };
};

/** O que a linha da tela mostra além do que já está no Banco. */
export type ItemIA = {
  id: string;
  visao: VisaoIA;
  telefone: string | null;
  whatsapp: boolean;
  /** Por que um "Vale ligar" não tem telefone; null quando tem. */
  faltaTelefone: string | null;
  valor: number | null;
  /** O valor veio do texto do processo, não do cadastro. */
  valorDoTexto: boolean;
  /** Por que está nesta lista, quando não é pela decisão da IA. */
  trava: string | null;
  confianca: string | null;
  lidoEm: string;
};

const chave = (numero: string, id: string) => normalizarCnj(numero) || id;

type Trava = { visao: VisaoIA; motivo: string };

/** Quem deve não serve, diga a IA o que disser: vale para qualquer decisão. */
function travaDoDevedor(l: LeituraDoBanco): Trava | null {
  if (l.esfera === 'estadual' && estadoPeloNome(l.devedor ?? '') === 'outro')
    return { visao: 'nao-serve', motivo: 'Dívida de outro estado: a RGT só compra a de Alagoas.' };
  if (l.esfera === 'municipal')
    return { visao: 'nao-serve', motivo: 'Dívida de município: a RGT não compra.' };
  const naoCompra = devedorQueNaoCompra(l.devedor);
  if (naoCompra) return { visao: 'nao-serve', motivo: NAO_COMPRA[naoCompra] };
  return null;
}

/** Por que um "Vale ligar" não pode ser distribuído, e em que lista ele cai. */
function travaDoBom(l: LeituraDoBanco): Trava | null {
  if (l.processo.venda_situacao === 'credor_vendeu')
    return { visao: 'nao-serve', motivo: 'O credor já vendeu: saiu no Diário.' };
  if (temAlertaGrave(l.processo.red_flags))
    return {
      visao: 'ia-conferir',
      motivo: 'A IA aprovou, mas o Diário cita venda, penhora ou pagamento.',
    };
  if (!l.processo.cedente_nome_provavel?.trim())
    return { visao: 'ia-conferir', motivo: 'A IA aprovou, mas falta o nome do credor.' };
  // Leitura feita antes de existir a conferência (ou nome corrigido depois dela).
  const outroCredor = motivoDoCredor(l.processo.cedente_nome_provavel, l.credor);
  if (outroCredor) return { visao: 'ia-conferir', motivo: outroCredor };
  return null;
}

const VISAO_DA_DECISAO: Record<Exclude<Decisao, 'BOM'>, VisaoIA> = {
  CONFERIR: 'ia-conferir',
  ACOMPANHAR: 'acompanhar',
  DESCARTAR: 'nao-serve',
};

/**
 * Separa as leituras nas listas. `buscas` é a última busca de contato que deu
 * certo, por processo; `jaNoCrm` são os números que já viraram credor.
 */
export function separarListas(
  leituras: readonly LeituraDoBanco[],
  buscas: ReadonlyMap<string, BuscaGravada>,
  jaNoCrm: ReadonlySet<string>,
): ItemIA[] {
  // O mesmo processo pode estar em duas linhas do Banco: é um credor só, e
  // vale a leitura mais nova.
  const ultima = new Map<string, LeituraDoBanco>();
  for (const l of leituras) {
    const k = chave(l.processo.numero_processo, l.prospeccao_id);
    const ja = ultima.get(k);
    if (!ja || l.created_at > ja.created_at) ultima.set(k, l);
  }
  const itens: ItemIA[] = [];
  for (const [k, l] of ultima) {
    if (jaNoCrm.has(k)) continue;
    if (!(STATUS_NA_FILA as readonly string[]).includes(l.processo.status)) continue;
    const trava =
      l.decisao === 'DESCARTAR'
        ? null
        : (travaDoDevedor(l) ?? (l.decisao === 'BOM' ? travaDoBom(l) : null));
    const contato = telefoneParaLigar(buscas.get(l.prospeccao_id));
    const doTexto = Number(l.valor) > 0 ? Number(l.valor) : null;
    const cadastro = l.processo.valor_face === null ? null : Number(l.processo.valor_face);
    itens.push({
      id: l.prospeccao_id,
      visao:
        trava?.visao ??
        (l.decisao !== 'BOM'
          ? VISAO_DA_DECISAO[l.decisao]
          : contato.telefone
            ? 'prontos'
            : 'sem-telefone'),
      telefone: contato.telefone?.numero ?? null,
      whatsapp: contato.telefone?.whatsapp === true,
      faltaTelefone: l.decisao === 'BOM' ? contato.falta : null,
      valor: cadastro ?? doTexto,
      valorDoTexto: cadastro === null && doTexto !== null,
      trava: trava?.motivo ?? null,
      confianca: l.confianca,
      lidoEm: l.created_at,
    });
  }
  return itens;
}

/**
 * "Melhores primeiro": maior valor; sem valor, os que a IA leu com confiança
 * alta, depois os com WhatsApp, depois a leitura mais nova. A regra fina da
 * qualidade ainda vai ser fechada com o Renato.
 */
export function ordenarItens(itens: readonly ItemIA[], ordem: Ordem): ItemIA[] {
  const recente = (a: ItemIA, b: ItemIA) =>
    b.lidoEm.localeCompare(a.lidoEm) || a.id.localeCompare(b.id);
  if (ordem === 'recentes') return [...itens].sort(recente);
  const alta = (i: ItemIA) => Number(i.confianca === 'alta');
  return [...itens].sort(
    (a, b) =>
      (b.valor ?? -1) - (a.valor ?? -1) ||
      alta(b) - alta(a) ||
      Number(b.whatsapp) - Number(a.whatsapp) ||
      recente(a, b),
  );
}

/**
 * O filtro de valor das listas da IA. Fica aqui, e não na consulta, porque o
 * valor mostrado pode ter vindo do texto do processo e não do cadastro.
 */
export function cabeNoValor(
  item: Pick<ItemIA, 'valor'>,
  f: Pick<FiltrosBanco, 'faixa' | 'vmin' | 'vmax'>,
): boolean {
  const v = item.valor;
  const faixas = FAIXAS_VALOR.filter((fx) => f.faixa.includes(fx.key));
  const naFaixa =
    faixas.length === 0 ||
    faixas.some((fx) =>
      fx.key === 'sem'
        ? v === null
        : v !== null && (fx.min === null || v >= fx.min) && (fx.max === null || v < fx.max),
    );
  return (
    naFaixa &&
    (f.vmin === null || (v !== null && v >= f.vmin)) &&
    (f.vmax === null || (v !== null && v <= f.vmax))
  );
}

export function contarListas(itens: readonly ItemIA[]): Record<VisaoIA, number> {
  const n = Object.fromEntries(VISOES_IA.map((v) => [v, 0])) as Record<VisaoIA, number>;
  for (const i of itens) n[i.visao]++;
  return n;
}

/**
 * Lê do banco e separa. Só lê: não chama a IA nem busca telefone.
 *
 * ponytail: percorre todas as leituras a cada abertura da tela. Com dezenas de
 * milhares delas, virar uma view "última leitura por processo" no banco.
 */
export async function lerListasIA(sb: SupabaseClient): Promise<ItemIA[]> {
  const leituras = await lerTudo<LeituraDoBanco>('leituras da IA', (de, ate) =>
    sb
      .from('processo_triagens')
      .select(
        'id, prospeccao_id, decisao, created_at, confianca:resultado->>confianca, esfera:resultado->>esfera, devedor:resultado->>devedor, valor:resultado->>valor_do_credor, credor:resultado->>credor, processo:prospeccao_precatorios!inner(numero_processo, status, cedente_nome_provavel, red_flags, valor_face, numero_precatorio, qtd_rps)',
      )
      .not('decisao', 'is', null)
      .order('id')
      .range(de, ate),
  );
  const bons = leituras.filter((l) => l.decisao === 'BOM');
  const vendas = await comVendas(
    sb,
    bons.map((l) => l.processo),
  );
  bons.forEach((l, i) => (l.processo = vendas[i]!));

  const buscas = new Map<string, BuscaGravada>();
  const linhas = await lerEmLotes<BuscaGravada & { prospeccao_id: string }>(
    'contato dos bons',
    [...new Set(bons.map((l) => l.prospeccao_id))],
    (lote, de, ate) =>
      sb
        .from('contato_buscas')
        .select('id, prospeccao_id, busca_por, encontrado, resultado')
        .in('prospeccao_id', lote)
        // Tentativa que falhou não esconde um resultado que já existe.
        .is('erro', null)
        .order('created_at', { ascending: false })
        .order('id')
        .range(de, ate),
  );
  for (const b of linhas) if (!buscas.has(b.prospeccao_id)) buscas.set(b.prospeccao_id, b);

  // Com e sem pontuação: o mesmo processo pode ter vindo da planilha e do Diário.
  const numeros = bons.flatMap((l) => {
    const n = normalizarCnj(l.processo.numero_processo);
    return n ? [n, mascararCnj(n)] : [];
  });
  const noCrm = await lerEmLotes<{ numero_processo: string }>(
    'bons que já foram pro CRM',
    [...new Set(numeros)],
    (lote, de, ate) =>
      sb
        .from('prospeccao_precatorios')
        .select('id, numero_processo')
        .in('numero_processo', lote)
        .eq('status', 'lead_criado')
        .order('id')
        .range(de, ate),
  );
  return separarListas(
    leituras,
    buscas,
    new Set(noCrm.map((l) => normalizarCnj(l.numero_processo) ?? '')),
  );
}
