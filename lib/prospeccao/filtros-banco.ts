/**
 * Filtros do Banco de processos (/admin/prospeccao): o que cada parâmetro da
 * URL quer dizer e como vira condição na consulta.
 *
 * Puro (sem React nem Supabase): a página monta a consulta com isto, a barra
 * de filtros lê os mesmos parâmetros pra desenhar os chips, e os testes
 * conferem as duas pontas. Os nomes de parâmetro de antes do redesign
 * (tribunal, faixa, devedor, tipo, natureza, esfera, status, chegou, origem,
 * lote, ordem, q, visao) continuam valendo: os links do Dashboard, do sino e
 * do aviso "Noite de DD/MM" apontam pra eles.
 *
 * Campos de mais de um valor: tribunal, uf, faixa, tipo, natureza, esfera,
 * status e loa separados por vírgula; devedor por "|" (há nome de ente com
 * vírgula). Um valor só, como nos links antigos, continua funcionando.
 */

import { CODIGOS_ALERTA_GRAVE } from '@/lib/djen/red-flags';
import { FAIXAS_VALOR } from './em-que-pe';
import { alertaDaVisao, STATUS_DA_VISAO, type VisaoProspeccao } from './fila';

export const STATUS_BANCO = [
  'importado',
  'enriquecido',
  'em_prospeccao',
  'lead_criado',
  'descartado',
] as const;

/** Opções dos campos de tipo de ativo; "sem" = o robô não leu. */
export const OPCOES_ATIVO = {
  tipo: ['Precatório', 'RPV'],
  natureza: ['Alimentar', 'Comum'],
  esfera: ['Federal', 'Estadual', 'Municipal'],
} as const;

export const UFS = [
  'AC',
  'AL',
  'AM',
  'AP',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MG',
  'MS',
  'MT',
  'PA',
  'PB',
  'PE',
  'PI',
  'PR',
  'RJ',
  'RN',
  'RO',
  'RR',
  'RS',
  'SC',
  'SE',
  'SP',
  'TO',
] as const;

/** Estados de cada TRT (alguns atendem dois). */
const UFS_DO_TRT: Record<number, string[]> = {
  1: ['RJ'],
  2: ['SP'],
  3: ['MG'],
  4: ['RS'],
  5: ['BA'],
  6: ['PE'],
  7: ['CE'],
  8: ['PA', 'AP'],
  9: ['PR'],
  10: ['DF', 'TO'],
  11: ['AM', 'RR'],
  12: ['SC'],
  13: ['PB'],
  14: ['RO', 'AC'],
  15: ['SP'],
  16: ['MA'],
  17: ['ES'],
  18: ['GO'],
  19: ['AL'],
  20: ['SE'],
  21: ['RN'],
  22: ['PI'],
  23: ['MT'],
  24: ['MS'],
};

/**
 * UF do processo pelo tribunal. Não há coluna de UF do devedor; o tribunal
 * estadual e o do trabalho dizem o estado. Os TRFs atendem vários estados de
 * uma vez e ficam de fora (devolve []).
 */
export function ufsDoTribunal(sigla: string): string[] {
  if (sigla === 'TJDFT') return ['DF'];
  const tj = /^TJ([A-Z]{2})$/.exec(sigla);
  if (tj) return [tj[1]];
  const trt = /^TRT(\d{1,2})$/.exec(sigla);
  if (trt) return UFS_DO_TRT[Number(trt[1])] ?? [];
  return [];
}

/** Contagem por UF a partir da contagem por tribunal (TRFs não entram). */
export function contarPorUf(tribunais: readonly { nome: string; qtd: number }[]) {
  const porUf = new Map<string, number>();
  for (const t of tribunais)
    for (const uf of ufsDoTribunal(t.nome)) porUf.set(uf, (porUf.get(uf) ?? 0) + t.qtd);
  return UFS.filter((uf) => porUf.has(uf)).map((uf) => ({ nome: uf, qtd: porUf.get(uf)! }));
}

export type FiltrosBanco = {
  q: string;
  tribunal: string[];
  uf: string[];
  faixa: string[];
  /** "Entre R$ X e R$ Y", em reais. */
  vmin: number | null;
  vmax: number | null;
  devedor: string[];
  tipo: string[];
  natureza: string[];
  esfera: string[];
  status: string[];
  origem: '' | 'diario' | 'planilha';
  chegou: '' | 'hoje' | 'ontem' | 'semana';
  lote: string;
  /** Ano da LOA (vencimento_ano) ou "sem". */
  loa: string[];
  /** Nota mínima (0–100). */
  nota: number | null;
  nome: '' | 'sim' | 'nao';
  obs: '' | 'sim' | 'nao';
  alerta: '' | 'com' | 'sem';
  /** Distribuído para (responsavel_id). */
  dono: string;
};

/** Parâmetros da URL que são filtro (o "Limpar" tira todos eles). */
export const PARAMS_FILTRO = [
  'q',
  'tribunal',
  'uf',
  'faixa',
  'vmin',
  'vmax',
  'devedor',
  'tipo',
  'natureza',
  'esfera',
  'status',
  'origem',
  'chegou',
  'lote',
  'loa',
  'nota',
  'nome',
  'obs',
  'alerta',
  'dono',
] as const;
export type ParamFiltro = (typeof PARAMS_FILTRO)[number];

/** Separador dos campos de vários valores. */
export const SEPARADOR: Partial<Record<ParamFiltro, string>> = {
  tribunal: ',',
  uf: ',',
  faixa: ',',
  tipo: ',',
  natureza: ',',
  esfera: ',',
  status: ',',
  loa: ',',
  devedor: '|',
};

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function lista(bruto: string | undefined, sep: string, ok?: (v: string) => boolean): string[] {
  if (!bruto) return [];
  const vals = bruto
    .split(sep)
    .map((v) => v.trim())
    .filter(Boolean);
  return [...new Set(ok ? vals.filter(ok) : vals)];
}

function numero(bruto: string | undefined): number | null {
  if (!bruto) return null;
  const n = Number(bruto.replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function umDe<T extends string>(bruto: string | undefined, ok: readonly T[]): T | '' {
  return ok.includes(bruto as T) ? (bruto as T) : '';
}

/**
 * Lê os filtros da URL. Valor desconhecido é ignorado em vez de quebrar a
 * página (link antigo ou digitado à mão).
 */
export function lerFiltros(get: (chave: string) => string | null | undefined): FiltrosBanco {
  const g = (k: string) => get(k) ?? undefined;
  const ativo = (campo: keyof typeof OPCOES_ATIVO) =>
    lista(
      g(campo),
      ',',
      (v) => v === 'sem' || (OPCOES_ATIVO[campo] as readonly string[]).includes(v),
    );
  const nota = numero(g('nota'));
  const dono = g('dono') ?? '';
  return {
    q: (g('q') ?? '').trim(),
    tribunal: lista(g('tribunal'), ','),
    uf: lista(g('uf'), ',', (v) => (UFS as readonly string[]).includes(v)),
    faixa: lista(g('faixa'), ',', (v) => FAIXAS_VALOR.some((f) => f.key === v)),
    vmin: numero(g('vmin')),
    vmax: numero(g('vmax')),
    devedor: lista(g('devedor'), '|'),
    tipo: ativo('tipo'),
    natureza: ativo('natureza'),
    esfera: ativo('esfera'),
    status: lista(g('status'), ',', (v) => (STATUS_BANCO as readonly string[]).includes(v)),
    origem: umDe(g('origem'), ['diario', 'planilha'] as const),
    chegou: umDe(g('chegou'), ['hoje', 'ontem', 'semana'] as const),
    lote: g('lote') ?? '',
    loa: lista(g('loa'), ',', (v) => v === 'sem' || /^\d{4}$/.test(v)),
    nota: nota !== null && nota <= 100 ? Math.round(nota) : null,
    nome: umDe(g('nome'), ['sim', 'nao'] as const),
    obs: umDe(g('obs'), ['sim', 'nao'] as const),
    alerta: umDe(g('alerta'), ['com', 'sem'] as const),
    dono: RE_UUID.test(dono) ? dono : '',
  };
}

/** Quais filtros estão em uso (pra chips, "Limpar" e a mensagem de lista vazia). */
export function filtrosAtivos(f: FiltrosBanco): ParamFiltro[] {
  return PARAMS_FILTRO.filter((k) => {
    const v = f[k];
    if (Array.isArray(v)) return v.length > 0;
    return v !== '' && v !== null;
  });
}

/**
 * A busca da barra: só dígitos (pontuação do CNJ ignorada) procura no número
 * do processo; com letra, procura no nome do credor, no nome do advogado e na
 * OAB. Menos de 3 caracteres úteis não busca (seria a base inteira).
 */
export function interpretarBusca(
  q: string,
): { tipo: 'numero'; digitos: string } | { tipo: 'texto'; partes: string[] } | null {
  const bruto = q.trim();
  if (!bruto) return null;
  if (!/\p{L}/u.test(bruto)) {
    const digitos = bruto.replace(/\D/g, '');
    return digitos.length >= 3 ? { tipo: 'numero', digitos } : null;
  }
  // Só letras e dígitos, em pedaços: vira "*joao*silva*", que acha "JOAO DA
  // SILVA" e não deixa vírgula ou parêntese quebrar o filtro do PostgREST.
  const partes = bruto.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return partes.join('').length >= 3 ? { tipo: 'texto', partes } : null;
}

/**
 * Uma condição da consulta, já sem Supabase: `or` leva um grupo na sintaxe do
 * PostgREST ("a.is.null,a.in.(x,y)").
 */
export type Op =
  | { op: 'eq' | 'gte' | 'lte' | 'lt'; col: string; val: string | number }
  | { op: 'in'; col: string; vals: readonly (string | number)[] }
  | { op: 'is_null' | 'not_null'; col: string }
  | { op: 'like' | 'not_like'; col: string; val: string }
  | { op: 'overlaps' | 'not_overlaps'; col: string; vals: readonly string[] }
  | { op: 'or'; expr: string };

/** Valor entre aspas pra lista do PostgREST (nome de ente tem vírgula e parêntese). */
function aspas(v: string | number): string {
  if (typeof v === 'number') return String(v);
  return `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Campo de vários valores onde "sem" quer dizer "não identificado" (nulo). */
function campoLista(col: string, valores: readonly (string | number)[]): Op[] {
  const sem = valores.includes('sem');
  const vals = valores.filter((v) => v !== 'sem');
  if (!sem) {
    if (vals.length === 0) return [];
    return vals.length === 1 ? [{ op: 'eq', col, val: vals[0] }] : [{ op: 'in', col, vals }];
  }
  if (vals.length === 0) return [{ op: 'is_null', col }];
  return [{ op: 'or', expr: `${col}.is.null,${col}.in.(${vals.map(aspas).join(',')})` }];
}

const GRAVES = [...CODIGOS_ALERTA_GRAVE];
const DIA_MS = 24 * 3600 * 1000;

export function operacoesDoFiltro(f: FiltrosBanco, ctx: { inicioHojeMs: number }): Op[] {
  const ops: Op[] = [];

  const busca = interpretarBusca(f.q);
  if (busca?.tipo === 'numero')
    ops.push({ op: 'like', col: 'numero_processo', val: `%${busca.digitos}%` });
  if (busca?.tipo === 'texto') {
    const p = `*${busca.partes.join('*')}*`;
    ops.push({
      op: 'or',
      expr: `cedente_nome_provavel.ilike.${p},advogado_nome.ilike.${p},advogado_oab.ilike.${p}`,
    });
  }

  ops.push(...campoLista('tribunal', f.tribunal));
  if (f.uf.length) {
    const doUf = [...new Set(f.uf.flatMap((uf) => TRIBUNAIS_POR_UF.get(uf) ?? []))];
    ops.push({ op: 'in', col: 'tribunal', vals: doUf });
  }
  ops.push(...campoLista('ente_devedor_nome', f.devedor));
  ops.push(...campoLista('tipo_requisicao', f.tipo));
  ops.push(...campoLista('natureza_credito', f.natureza));
  ops.push(...campoLista('esfera', f.esfera));
  ops.push(...campoLista('status', f.status));
  ops.push(
    ...campoLista(
      'vencimento_ano',
      f.loa.map((v) => (v === 'sem' ? v : Number(v))),
    ),
  );

  // Faixas de valor: uma só vira gte/lt direto; várias (ou com "Sem valor")
  // viram um "ou".
  const faixas = FAIXAS_VALOR.filter((fx) => f.faixa.includes(fx.key));
  if (faixas.length === 1 && faixas[0].key !== 'sem') {
    const fx = faixas[0];
    if (fx.min !== null) ops.push({ op: 'gte', col: 'valor_face', val: fx.min });
    if (fx.max !== null) ops.push({ op: 'lt', col: 'valor_face', val: fx.max });
  } else if (faixas.length === 1) {
    ops.push({ op: 'is_null', col: 'valor_face' });
  } else if (faixas.length > 1) {
    const partes = faixas.map((fx) => {
      if (fx.key === 'sem') return 'valor_face.is.null';
      const c = [
        fx.min !== null ? `valor_face.gte.${fx.min}` : null,
        fx.max !== null ? `valor_face.lt.${fx.max}` : null,
      ].filter(Boolean);
      return c.length === 1 ? c[0] : `and(${c.join(',')})`;
    });
    ops.push({ op: 'or', expr: partes.join(',') });
  }
  if (f.vmin !== null) ops.push({ op: 'gte', col: 'valor_face', val: f.vmin });
  if (f.vmax !== null) ops.push({ op: 'lte', col: 'valor_face', val: f.vmax });

  if (f.origem === 'diario') ops.push({ op: 'like', col: 'fonte_lote', val: 'diario:%' });
  if (f.origem === 'planilha') ops.push({ op: 'not_like', col: 'fonte_lote', val: 'diario:%' });
  if (f.lote) ops.push({ op: 'eq', col: 'fonte_lote', val: f.lote });

  const hoje = ctx.inicioHojeMs;
  const iso = (ms: number) => new Date(ms).toISOString();
  if (f.chegou === 'hoje') ops.push({ op: 'gte', col: 'created_at', val: iso(hoje) });
  if (f.chegou === 'ontem')
    ops.push(
      { op: 'gte', col: 'created_at', val: iso(hoje - DIA_MS) },
      { op: 'lt', col: 'created_at', val: iso(hoje) },
    );
  if (f.chegou === 'semana')
    ops.push({ op: 'gte', col: 'created_at', val: iso(hoje - 6 * DIA_MS) });

  // nota_processo é função do banco (migration 060); o PostgREST filtra por
  // ela como se fosse coluna.
  if (f.nota !== null) ops.push({ op: 'gte', col: 'nota_processo', val: f.nota });
  if (f.nome === 'sim') ops.push({ op: 'not_null', col: 'cedente_nome_provavel' });
  if (f.nome === 'nao') ops.push({ op: 'is_null', col: 'cedente_nome_provavel' });
  if (f.obs === 'sim') ops.push({ op: 'not_null', col: 'observacao' });
  if (f.obs === 'nao') ops.push({ op: 'is_null', col: 'observacao' });
  if (f.alerta === 'com') ops.push({ op: 'overlaps', col: 'red_flags', vals: GRAVES });
  if (f.alerta === 'sem') ops.push({ op: 'not_overlaps', col: 'red_flags', vals: GRAVES });
  if (f.dono) ops.push({ op: 'eq', col: 'responsavel_id', val: f.dono });
  return ops;
}

/** Tribunais (estaduais e do trabalho) de cada UF, pro filtro de UF. */
const TRIBUNAIS_POR_UF: Map<string, string[]> = (() => {
  const m = new Map<string, string[]>();
  const add = (uf: string, sigla: string) => m.set(uf, [...(m.get(uf) ?? []), sigla]);
  for (const uf of UFS) add(uf, uf === 'DF' ? 'TJDFT' : `TJ${uf}`);
  for (const [n, ufs] of Object.entries(UFS_DO_TRT)) for (const uf of ufs) add(uf, `TRT${n}`);
  return m;
})();

/**
 * Condições da visão (aba). "Chegaram esta noite" precisa do lote da última
 * noite do robô; sem coleta nenhuma, a visão fica vazia.
 */
export function operacoesDaVisao(visao: VisaoProspeccao, ctx: { loteNoite: string | null }): Op[] {
  const ops: Op[] = [];
  const status = STATUS_DA_VISAO[visao];
  if (status) ops.push(...campoLista('status', status));
  const alerta = alertaDaVisao(visao);
  if (alerta === 'com') ops.push({ op: 'overlaps', col: 'red_flags', vals: GRAVES });
  if (alerta === 'sem') ops.push({ op: 'not_overlaps', col: 'red_flags', vals: GRAVES });
  if (visao === 'noite') {
    if (ctx.loteNoite) ops.push({ op: 'eq', col: 'fonte_lote', val: ctx.loteNoite });
    else ops.push({ op: 'is_null', col: 'id' });
  }
  return ops;
}

/**
 * O mínimo do construtor de consulta do Supabase que os filtros usam. Tipo
 * estrutural pra este arquivo não depender do cliente (e ser testável).
 */
export interface ConsultaFiltravel {
  eq(col: string, val: unknown): ConsultaFiltravel;
  gte(col: string, val: unknown): ConsultaFiltravel;
  lte(col: string, val: unknown): ConsultaFiltravel;
  lt(col: string, val: unknown): ConsultaFiltravel;
  in(col: string, vals: readonly unknown[]): ConsultaFiltravel;
  is(col: string, val: null): ConsultaFiltravel;
  not(col: string, op: string, val: unknown): ConsultaFiltravel;
  like(col: string, padrao: string): ConsultaFiltravel;
  overlaps(col: string, vals: readonly string[]): ConsultaFiltravel;
  or(filtros: string): ConsultaFiltravel;
}

/**
 * Aplica as condições. Os "ou" vão num `or` só: dois `or=` na mesma URL não
 * se somam de forma confiável no PostgREST, então vários grupos viram
 * `and(or(...),or(...))`.
 *
 * Devolve o mesmo tipo que recebeu: o construtor do Supabase tem tipos
 * fundos demais pra o TypeScript conferir contra a interface (TS2589), e os
 * métodos usados devolvem o próprio construtor.
 */
export function aplicarOps<T>(consulta: T, ops: readonly Op[]): T {
  let q = consulta as unknown as ConsultaFiltravel;
  const grupos: string[] = [];
  for (const o of ops) {
    switch (o.op) {
      case 'eq':
        q = q.eq(o.col, o.val);
        break;
      case 'gte':
        q = q.gte(o.col, o.val);
        break;
      case 'lte':
        q = q.lte(o.col, o.val);
        break;
      case 'lt':
        q = q.lt(o.col, o.val);
        break;
      case 'in':
        q = q.in(o.col, o.vals);
        break;
      case 'is_null':
        q = q.is(o.col, null);
        break;
      case 'not_null':
        q = q.not(o.col, 'is', null);
        break;
      case 'like':
        q = q.like(o.col, o.val);
        break;
      case 'not_like':
        q = q.not(o.col, 'like', o.val);
        break;
      case 'overlaps':
        q = q.overlaps(o.col, o.vals);
        break;
      case 'not_overlaps':
        q = q.not(o.col, 'ov', `{${o.vals.join(',')}}`);
        break;
      case 'or':
        grupos.push(o.expr);
        break;
    }
  }
  if (grupos.length === 1) q = q.or(grupos[0]);
  else if (grupos.length > 1) q = q.or(`and(${grupos.map((g) => `or(${g})`).join(',')})`);
  return q as unknown as T;
}

/** Página e tamanho da página (`?pagina=`, `?por=`). */
export const POR_PAGINA = [50, 100, 200] as const;

export function resolverPaginacao(pagina: string | undefined, por: string | undefined) {
  const n = Number(por);
  const porPagina = (POR_PAGINA as readonly number[]).includes(n) ? n : POR_PAGINA[0];
  const p = Number.parseInt(pagina ?? '', 10);
  return { pagina: Number.isFinite(p) && p >= 1 ? p : 1, porPagina };
}
