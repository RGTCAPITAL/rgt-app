/**
 * Filtros da lista de Operações (/operacoes): visões, campos do "+ Filtro",
 * prazo por etapa, ordem e o funil (redesign de 16/12/2026, maquete
 * operacoes-lista-1 + auditoria de filtros, seção 4).
 *
 * Puro (sem React nem Supabase). São poucas operações (dezenas, no máximo
 * centenas), então a página carrega todas e filtra/conta aqui, em memória: dá
 * a contagem de cada opção sem uma consulta por número, como no CRM.
 *
 * Parâmetros que já existiam continuam valendo com o mesmo nome: `q`, `etapa`
 * (o Dashboard aponta pra `?etapa=pagamento`), `esfera`, `tipo` e `page`.
 * Agora eles aceitam mais de um valor separado por vírgula; devedor e
 * tribunal por "|" (nome de ente e de tribunal podem ter vírgula).
 */

import { devedorCurto } from '@/lib/prospeccao/devedor-curto';

const DIA_MS = 24 * 3600 * 1000;

// ---------------------------------------------------------------------------
// Etapas e prazo
// ---------------------------------------------------------------------------

/** As 7 etapas de trabalho, na ordem do fluxo (o funil do topo). */
export const ETAPAS_TRABALHO = [
  { value: 'precificacao', label: 'Precificação' },
  { value: 'aceite', label: 'Aceite' },
  { value: 'due_diligence_juridica', label: 'DD Jurídica' },
  { value: 'due_diligence_fiscal', label: 'DD Fiscal' },
  { value: 'analise_investimento', label: 'Análise de investimento' },
  { value: 'cartorio', label: 'Cartório' },
  { value: 'pagamento', label: 'Pagamento' },
] as const;

export const ETAPAS_TODAS = [
  ...ETAPAS_TRABALHO,
  { value: 'finalizada', label: 'Finalizada' },
  { value: 'cancelada', label: 'Cancelada' },
] as const;

export function rotuloEtapa(v: string): string {
  return ETAPAS_TODAS.find((e) => e.value === v)?.label ?? v;
}

/**
 * Prazo de referência de cada etapa, em dias corridos (os da maquete
 * aprovada). Não existe prazo gravado no banco: mudou o combinado com o
 * Renato, muda só aqui. Proposta de tabela em design/sql-proposto-operacoes.sql.
 */
export const PRAZO_ETAPA: Record<string, number> = {
  precificacao: 3,
  aceite: 7,
  due_diligence_juridica: 5,
  due_diligence_fiscal: 7,
  analise_investimento: 3,
  cartorio: 10,
  pagamento: 3,
};

/** "Vence logo" = faltam até 2 dias pro prazo da etapa. */
export const VENCE_EM_DIAS = 2;

export const TERMINAIS = new Set(['finalizada', 'cancelada']);
const POS_ACEITE = new Set([
  'due_diligence_juridica',
  'due_diligence_fiscal',
  'analise_investimento',
  'cartorio',
  'pagamento',
]);
const DO_FISCAL_EM_DIANTE = new Set([
  'due_diligence_fiscal',
  'analise_investimento',
  'cartorio',
  'pagamento',
]);

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export type SituacaoDocs = { enviados: number; total: number; completo: boolean };

/** O que os filtros e a linha da tabela precisam de cada operação. */
export type OperacaoFiltravel = {
  id: string;
  numero_processo: string;
  cedente_nome: string;
  /** Só dígitos, pra busca. Nunca aparece na tela da lista. */
  cpf: string;
  tribunal: string;
  esfera: string;
  tipo: string;
  natureza: string;
  valor_total: number;
  preco_proposto: number | null;
  preco_aceito: boolean | null;
  loa: number | null;
  etapa_atual: string;
  created_at: string;
  dono_id: string | null;
  juridico_id: string | null;
  /** Com quem está agora (responsavel_atual_id; null no banco = o dono). */
  com_quem_id: string | null;
  /** Quando entrou na etapa atual (etapas_operacao.entrou_em). */
  entrou_na_etapa: string;
  /** Quando saiu do aceite (entrou na DD Jurídica pela 1ª vez). */
  aceita_em: string | null;
  /** Quando entrou em Finalizada. */
  paga_em: string | null;
  devedor: string | null;
  docs_cedente: SituacaoDocs;
  docs_certidoes: SituacaoDocs;
};

/** Momento da tela: vem do servidor, pra contagem e linha baterem. */
export type Agora = { ms: number; hoje: string; userId: string };

// ---------------------------------------------------------------------------
// Sinais de cada operação
// ---------------------------------------------------------------------------

export function emAndamento(o: Pick<OperacaoFiltravel, 'etapa_atual'>): boolean {
  return !TERMINAIS.has(o.etapa_atual);
}

export function diasNaEtapa(o: Pick<OperacaoFiltravel, 'entrou_na_etapa'>, agora: Agora): number {
  return Math.max(0, Math.floor((agora.ms - Date.parse(o.entrou_na_etapa)) / DIA_MS));
}

export type SinalPrazo = 'no-prazo' | 'vence' | 'estourado';

/** null = etapa sem prazo (finalizada, cancelada). */
export function sinalPrazo(
  o: Pick<OperacaoFiltravel, 'etapa_atual' | 'entrou_na_etapa'>,
  agora: Agora,
): SinalPrazo | null {
  const prazo = PRAZO_ETAPA[o.etapa_atual];
  if (prazo === undefined) return null;
  const dias = diasNaEtapa(o, agora);
  if (dias > prazo) return 'estourado';
  if (prazo - dias <= VENCE_EM_DIAS) return 'vence';
  return 'no-prazo';
}

/**
 * Proposta feita e o credor ainda não respondeu: a operação espera por ele,
 * não pela equipe (aceite parado porque o credor pediu 2 dias não é atraso
 * interno).
 */
export function esperando(o: OperacaoFiltravel): 'credor' | 'equipe' | null {
  if (!emAndamento(o)) return null;
  if (
    (o.etapa_atual === 'precificacao' || o.etapa_atual === 'aceite') &&
    o.preco_proposto !== null &&
    o.preco_aceito !== true
  )
    return 'credor';
  return 'equipe';
}

/** Quais blocos de documento faltam, só onde já são cobrados. */
export function docsPendentes(o: OperacaoFiltravel): ('cedente' | 'certidoes')[] {
  if (!emAndamento(o)) return [];
  const out: ('cedente' | 'certidoes')[] = [];
  if (POS_ACEITE.has(o.etapa_atual) && !o.docs_cedente.completo) out.push('cedente');
  if (DO_FISCAL_EM_DIANTE.has(o.etapa_atual) && !o.docs_certidoes.completo) out.push('certidoes');
  return out;
}

export function devedorDaOperacao(o: Pick<OperacaoFiltravel, 'devedor'>): string {
  return devedorCurto(o.devedor) || 'sem';
}

/** "TJAL - Tribunal de Justiça…" → "TJAL". */
export function tribunalCurto(t: string): string {
  return t.split(' - ')[0]?.trim() || t;
}

// ---------------------------------------------------------------------------
// Visões
// ---------------------------------------------------------------------------

export const VISOES_OPERACOES = [
  { key: 'andamento', rotulo: 'Em andamento' },
  { key: 'voce', rotulo: 'Com você' },
  { key: 'paradas', rotulo: 'Paradas' },
  { key: 'vencem', rotulo: `Vencem em ${VENCE_EM_DIAS} dias` },
  { key: 'finalizadas', rotulo: 'Finalizadas' },
  { key: 'encerradas', rotulo: 'Encerradas' },
  { key: 'todas', rotulo: 'Todas' },
] as const;
export type VisaoOperacoes = (typeof VISOES_OPERACOES)[number]['key'];

export function cabeNaVisao(v: VisaoOperacoes, o: OperacaoFiltravel, agora: Agora): boolean {
  switch (v) {
    case 'todas':
      return true;
    case 'andamento':
      return emAndamento(o);
    case 'voce':
      return emAndamento(o) && o.com_quem_id === agora.userId;
    case 'paradas':
      return sinalPrazo(o, agora) === 'estourado';
    case 'vencem':
      return sinalPrazo(o, agora) === 'vence';
    case 'finalizadas':
      return o.etapa_atual === 'finalizada';
    case 'encerradas':
      return o.etapa_atual === 'cancelada';
  }
}

// ---------------------------------------------------------------------------
// Parâmetros da URL
// ---------------------------------------------------------------------------

export const FAIXAS_VALOR_OP = [
  { key: 'ate100', rotulo: 'Até R$ 100.000,00', min: null, max: 100_000 },
  { key: '100-300', rotulo: 'R$ 100.000,00 a R$ 300.000,00', min: 100_000, max: 300_000 },
  { key: '300-1000', rotulo: 'R$ 300.000,00 a R$ 1.000.000,00', min: 300_000, max: 1_000_000 },
  { key: 'acima1000', rotulo: 'Acima de R$ 1.000.000,00', min: 1_000_000, max: null },
] as const;

export const PERIODOS = [
  { key: 'mes', rotulo: 'Este mês' },
  { key: 'mes-passado', rotulo: 'Mês passado' },
  { key: 'trimestre', rotulo: 'Este trimestre' },
  { key: 'ano', rotulo: 'Este ano' },
] as const;

export const ORDENS_OPERACOES = [
  { key: 'dias', rotulo: 'Dias na etapa' },
  { key: 'prazo', rotulo: 'Prazo mais perto' },
  { key: 'valor', rotulo: 'Maior valor' },
  { key: 'recentes', rotulo: 'Mais recentes' },
] as const;
export type OrdemOperacoes = (typeof ORDENS_OPERACOES)[number]['key'];

export type FiltrosOperacoes = {
  visao: VisaoOperacoes;
  q: string;
  etapa: string[];
  esfera: string[];
  tipo: string[];
  /** Com quem está (ids). */
  com: string[];
  dono: string[];
  advogado: string[];
  /** no-prazo · vence · estourado */
  prazo: string[];
  /** cedente · certidoes · em-dia */
  docs: string[];
  /** credor · equipe */
  esperando: string[];
  devedor: string[];
  tribunal: string[];
  natureza: string[];
  loa: string[];
  faixa: string[];
  vmin: number | null;
  vmax: number | null;
  criada: string;
  aceita: string;
  paga: string;
  ordem: OrdemOperacoes;
  page: number;
};

/** Os parâmetros que a barra limpa (visão, ordem e página não). */
export const PARAMS_FILTRO_OP = [
  'q',
  'etapa',
  'esfera',
  'tipo',
  'com',
  'dono',
  'advogado',
  'prazo',
  'docs',
  'esperando',
  'devedor',
  'tribunal',
  'natureza',
  'loa',
  'faixa',
  'vmin',
  'vmax',
  'criada',
  'aceita',
  'paga',
] as const;
export type ParamFiltroOp = (typeof PARAMS_FILTRO_OP)[number];

export const SEPARADOR_OP: Partial<Record<ParamFiltroOp, string>> = {
  devedor: '|',
  tribunal: '|',
};

function lista(bruto: string | null | undefined, sep = ','): string[] {
  return (bruto ?? '')
    .split(sep)
    .map((s) => s.trim())
    .filter(Boolean);
}

function numero(bruto: string | null | undefined): number | null {
  if (!bruto) return null;
  const n = Number(bruto);
  return Number.isFinite(n) ? n : null;
}

export function lerFiltrosOperacoes(
  get: (chave: string) => string | null | undefined,
): FiltrosOperacoes {
  const etapa = lista(get('etapa'));
  const visaoUrl = get('visao');
  // Sem visão na URL: "Em andamento". Mas um link antigo com etapa
  // (`?etapa=finalizada`, do Dashboard) tem que mostrar aquela etapa inteira.
  const visao: VisaoOperacoes = VISOES_OPERACOES.some((v) => v.key === visaoUrl)
    ? (visaoUrl as VisaoOperacoes)
    : etapa.length
      ? 'todas'
      : 'andamento';
  const ordem = ORDENS_OPERACOES.some((o) => o.key === get('ordem'))
    ? (get('ordem') as OrdemOperacoes)
    : 'dias';
  return {
    visao,
    q: (get('q') ?? '').trim().slice(0, 100),
    etapa,
    esfera: lista(get('esfera')),
    tipo: lista(get('tipo')),
    com: lista(get('com')),
    dono: lista(get('dono')),
    advogado: lista(get('advogado')),
    prazo: lista(get('prazo')),
    docs: lista(get('docs')),
    esperando: lista(get('esperando')),
    devedor: lista(get('devedor'), '|'),
    tribunal: lista(get('tribunal'), '|'),
    natureza: lista(get('natureza')),
    loa: lista(get('loa')),
    faixa: lista(get('faixa')),
    vmin: numero(get('vmin')),
    vmax: numero(get('vmax')),
    criada: get('criada') ?? '',
    aceita: get('aceita') ?? '',
    paga: get('paga') ?? '',
    ordem,
    page: Math.max(1, parseInt(get('page') ?? '1', 10) || 1),
  };
}

export function filtrosAtivosOp(f: FiltrosOperacoes): ParamFiltroOp[] {
  return PARAMS_FILTRO_OP.filter((k) => {
    const v = f[k];
    if (Array.isArray(v)) return v.length > 0;
    return v !== null && v !== '';
  });
}

// ---------------------------------------------------------------------------
// Aplicar
// ---------------------------------------------------------------------------

function normal(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Nome do credor, CPF ou nº do processo (só dígitos compara dígitos). */
export function casaBusca(o: OperacaoFiltravel, q: string): boolean {
  const t = q.trim();
  if (!t) return true;
  const digitos = t.replace(/\D/g, '');
  if (digitos.length >= 3 && /^[\d.\-/\s]+$/.test(t)) {
    return o.cpf.includes(digitos) || o.numero_processo.replace(/\D/g, '').includes(digitos);
  }
  const nome = normal(o.cedente_nome);
  return normal(t)
    .split(/\s+/)
    .every((p) => nome.includes(p));
}

function inicioMes(hoje: string, meses = 0): string {
  const [a, m] = hoje.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1 + meses, 1)).toISOString().slice(0, 10);
}

function diaSP(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso));
}

export function noPeriodo(iso: string | null, periodo: string, agora: Agora): boolean {
  if (!periodo) return true;
  if (!iso) return false;
  const dia = diaSP(iso);
  if (periodo === 'mes') return dia >= inicioMes(agora.hoje);
  if (periodo === 'mes-passado')
    return dia >= inicioMes(agora.hoje, -1) && dia < inicioMes(agora.hoje);
  if (periodo === 'trimestre') {
    const [, m] = agora.hoje.split('-').map(Number);
    return dia >= inicioMes(agora.hoje, -((m - 1) % 3));
  }
  if (periodo === 'ano') return dia >= `${agora.hoje.slice(0, 4)}-01-01`;
  return true;
}

function casaFaixa(v: number, faixas: string[]): boolean {
  return FAIXAS_VALOR_OP.some(
    (fx) =>
      faixas.includes(fx.key) &&
      (fx.min === null || v >= fx.min) &&
      (fx.max === null || v < fx.max),
  );
}

/** Um campo só (a barra conta as opções de cada campo sem ele mesmo). */
export function casaCampo(
  o: OperacaoFiltravel,
  campo: ParamFiltroOp,
  f: FiltrosOperacoes,
  agora: Agora,
): boolean {
  const tem = (vals: string[], v: string) => !vals.length || vals.includes(v);
  switch (campo) {
    case 'q':
      return casaBusca(o, f.q);
    case 'etapa':
      return tem(f.etapa, o.etapa_atual);
    case 'esfera':
      return tem(f.esfera, o.esfera);
    case 'tipo':
      return tem(f.tipo, o.tipo);
    case 'com':
      return !f.com.length || (emAndamento(o) && f.com.includes(o.com_quem_id ?? ''));
    case 'dono':
      return tem(f.dono, o.dono_id ?? '');
    case 'advogado':
      return tem(f.advogado, o.juridico_id ?? 'sem');
    case 'prazo': {
      if (!f.prazo.length) return true;
      const s = sinalPrazo(o, agora);
      return s !== null && f.prazo.includes(s);
    }
    case 'docs': {
      if (!f.docs.length) return true;
      const p = docsPendentes(o);
      return f.docs.some((d) =>
        d === 'em-dia' ? emAndamento(o) && p.length === 0 : p.includes(d as 'cedente'),
      );
    }
    case 'esperando': {
      if (!f.esperando.length) return true;
      const e = esperando(o);
      return e !== null && f.esperando.includes(e);
    }
    case 'devedor':
      return tem(f.devedor, devedorDaOperacao(o));
    case 'tribunal':
      return tem(f.tribunal, tribunalCurto(o.tribunal));
    case 'natureza':
      return tem(f.natureza, o.natureza);
    case 'loa':
      return tem(f.loa, o.loa ? String(o.loa) : 'sem');
    case 'faixa':
      return !f.faixa.length || casaFaixa(Number(o.valor_total), f.faixa);
    case 'vmin':
      return f.vmin === null || Number(o.valor_total) >= f.vmin;
    case 'vmax':
      return f.vmax === null || Number(o.valor_total) <= f.vmax;
    case 'criada':
      return noPeriodo(o.created_at, f.criada, agora);
    case 'aceita':
      return noPeriodo(o.aceita_em, f.aceita, agora);
    case 'paga':
      return noPeriodo(o.paga_em, f.paga, agora);
  }
}

export function casaFiltros(
  o: OperacaoFiltravel,
  f: FiltrosOperacoes,
  agora: Agora,
  exceto?: ParamFiltroOp,
): boolean {
  return PARAMS_FILTRO_OP.every((c) => c === exceto || casaCampo(o, c, f, agora));
}

export function aplicarFiltrosOp<T extends OperacaoFiltravel>(
  ops: readonly T[],
  f: FiltrosOperacoes,
  agora: Agora,
): T[] {
  return ops.filter((o) => cabeNaVisao(f.visao, o, agora) && casaFiltros(o, f, agora));
}

/** Dias que faltam pro prazo (negativo = estourado); sem prazo vai pro fim. */
function folga(o: OperacaoFiltravel, agora: Agora): number {
  const prazo = PRAZO_ETAPA[o.etapa_atual];
  return prazo === undefined ? Number.POSITIVE_INFINITY : prazo - diasNaEtapa(o, agora);
}

const ORDEM_ETAPA = new Map<string, number>(ETAPAS_TODAS.map((e, i) => [e.value, i]));

/**
 * Agrupado por etapa (na ordem do fluxo) e, dentro da etapa, na ordem pedida.
 * Empate cai na mais recente primeiro.
 */
export function ordenarOp<T extends OperacaoFiltravel>(
  ops: readonly T[],
  ordem: OrdemOperacoes,
  agora: Agora,
): T[] {
  const recentes = (a: T, b: T) => b.created_at.localeCompare(a.created_at);
  return [...ops].sort((a, b) => {
    const ea = ORDEM_ETAPA.get(a.etapa_atual) ?? 99;
    const eb = ORDEM_ETAPA.get(b.etapa_atual) ?? 99;
    if (ea !== eb) return ea - eb;
    let d = 0;
    if (ordem === 'dias') d = diasNaEtapa(b, agora) - diasNaEtapa(a, agora);
    else if (ordem === 'prazo') d = folga(a, agora) - folga(b, agora);
    else if (ordem === 'valor') d = Number(b.valor_total) - Number(a.valor_total);
    return d || recentes(a, b);
  });
}

export function contarVisoes(
  ops: readonly OperacaoFiltravel[],
  f: FiltrosOperacoes,
  agora: Agora,
): Record<VisaoOperacoes, number> {
  const base = ops.filter((o) => casaFiltros(o, f, agora));
  return Object.fromEntries(
    VISOES_OPERACOES.map((v) => [v.key, base.filter((o) => cabeNaVisao(v.key, o, agora)).length]),
  ) as Record<VisaoOperacoes, number>;
}

// ---------------------------------------------------------------------------
// Funil e resumo do topo
// ---------------------------------------------------------------------------

export type EtapaFunil = {
  etapa: string;
  rotulo: string;
  qtd: number;
  paradas: number;
  valor: number;
};

/** As 7 etapas com quantas, quantas estouraram o prazo e a soma dos ofícios. */
export function montarFunil(ops: readonly OperacaoFiltravel[], agora: Agora): EtapaFunil[] {
  return ETAPAS_TRABALHO.map((e) => {
    const daEtapa = ops.filter((o) => o.etapa_atual === e.value);
    return {
      etapa: e.value,
      rotulo: e.label,
      qtd: daEtapa.length,
      paradas: daEtapa.filter((o) => sinalPrazo(o, agora) === 'estourado').length,
      valor: daEtapa.reduce((s, o) => s + Number(o.valor_total || 0), 0),
    };
  });
}

export function resumoTopo(ops: readonly OperacaoFiltravel[], agora: Agora) {
  const abertas = ops.filter(emAndamento);
  return {
    emAndamento: abertas.length,
    carteira: abertas.reduce((s, o) => s + Number(o.valor_total || 0), 0),
    paradas: abertas.filter((o) => sinalPrazo(o, agora) === 'estourado').length,
    comVoce: abertas.filter((o) => o.com_quem_id === agora.userId).length,
  };
}

// ---------------------------------------------------------------------------
// Campos do "+ Filtro" com contagem (montados no servidor, desenhados na barra)
// ---------------------------------------------------------------------------

export type OpcaoCampo = { valor: string; rotulo: string; qtd: number };
export type CampoFiltro = {
  chave: ParamFiltroOp;
  rotulo: string;
  tipo: 'multi' | 'unico' | 'valor';
  opcoes: OpcaoCampo[];
  longa?: boolean;
  dica?: string;
};
export type GrupoFiltro = { titulo: string; campos: CampoFiltro[] };

export type Pessoa = { id: string; nome: string };

function valoresDe(f: FiltrosOperacoes, chave: ParamFiltroOp): string[] {
  const v = f[chave];
  if (Array.isArray(v)) return v;
  if (v === null || v === '') return [];
  return [String(v)];
}

export function montarGruposOp({
  ops,
  filtros,
  agora,
  pessoas,
  tipos,
  esferas,
  rotuloNatureza,
}: {
  ops: readonly OperacaoFiltravel[];
  filtros: FiltrosOperacoes;
  agora: Agora;
  pessoas: Pessoa[];
  tipos: readonly { value: string; label: string }[];
  esferas: readonly { value: string; label: string }[];
  rotuloNatureza: (v: string) => string;
}): GrupoFiltro[] {
  const naVisao = ops.filter((o) => cabeNaVisao(filtros.visao, o, agora));
  const base = (campo: ParamFiltroOp) =>
    naVisao.filter((o) => casaFiltros(o, filtros, agora, campo));
  // Conta como se só aquele valor estivesse marcado no campo.
  const op = (campo: ParamFiltroOp, valor: string, rotulo: string): OpcaoCampo => {
    const f = {
      ...filtros,
      [campo]: Array.isArray(filtros[campo]) ? [valor] : valor,
    } as FiltrosOperacoes;
    return { valor, rotulo, qtd: base(campo).filter((o) => casaCampo(o, campo, f, agora)).length };
  };
  const nome = (id: string) => pessoas.find((p) => p.id === id)?.nome ?? 'Sem nome';
  const distintos = (
    campo: ParamFiltroOp,
    de: (o: OperacaoFiltravel) => string | null,
    rotulo: (v: string) => string = (v) => v,
    ordenar: 'qtd' | 'valor' = 'qtd',
  ): OpcaoCampo[] => {
    const qtd = new Map<string, number>();
    for (const o of base(campo)) {
      const v = de(o);
      if (v !== null) qtd.set(v, (qtd.get(v) ?? 0) + 1);
    }
    // Opção marcada que zerou continua na lista, pra dar pra desmarcar.
    for (const v of valoresDe(filtros, campo)) if (!qtd.has(v)) qtd.set(v, 0);
    return [...qtd.entries()]
      .sort((a, b) =>
        a[0] === 'sem'
          ? 1
          : b[0] === 'sem'
            ? -1
            : ordenar === 'qtd'
              ? b[1] - a[1] || a[0].localeCompare(b[0])
              : a[0].localeCompare(b[0]),
      )
      .map(([valor, n]) => ({ valor, rotulo: rotulo(valor), qtd: n }));
  };

  return [
    {
      titulo: 'Processo',
      campos: [
        {
          chave: 'tipo',
          rotulo: 'Tipo',
          tipo: 'multi',
          dica: 'Direito creditório tem outra conta: correção pela Selic e LOA estimada.',
          opcoes: tipos.map((t) => op('tipo', t.value, t.label)),
        },
        {
          chave: 'esfera',
          rotulo: 'Esfera',
          tipo: 'multi',
          opcoes: esferas.map((e) => op('esfera', e.value, e.label)),
        },
        {
          chave: 'devedor',
          rotulo: 'Devedor',
          tipo: 'multi',
          longa: true,
          opcoes: distintos('devedor', devedorDaOperacao, (v) =>
            v === 'sem' ? 'Não identificado' : v,
          ),
        },
        {
          chave: 'tribunal',
          rotulo: 'Tribunal',
          tipo: 'multi',
          longa: true,
          opcoes: distintos('tribunal', (o) => tribunalCurto(o.tribunal)),
        },
        {
          chave: 'natureza',
          rotulo: 'Natureza',
          tipo: 'multi',
          opcoes: distintos('natureza', (o) => o.natureza || null, rotuloNatureza),
        },
      ],
    },
    {
      titulo: 'Andamento',
      campos: [
        {
          chave: 'etapa',
          rotulo: 'Etapa',
          tipo: 'multi',
          opcoes: ETAPAS_TODAS.map((e) => op('etapa', e.value, e.label)),
        },
        {
          chave: 'prazo',
          rotulo: 'Prazo da etapa',
          tipo: 'multi',
          dica: 'Prazo de referência de cada etapa, contado de quando ela entrou.',
          opcoes: [
            op('prazo', 'no-prazo', 'No prazo'),
            op('prazo', 'vence', `Vence em até ${VENCE_EM_DIAS} dias`),
            op('prazo', 'estourado', 'Estourado'),
          ],
        },
        {
          chave: 'docs',
          rotulo: 'Documentos pendentes',
          tipo: 'multi',
          dica: 'Cedente cobrado a partir da DD Jurídica; certidões a partir da DD Fiscal.',
          opcoes: [
            op('docs', 'cedente', 'Faltam do cedente'),
            op('docs', 'certidoes', 'Faltam certidões'),
            op('docs', 'em-dia', 'Em dia'),
          ],
        },
        {
          chave: 'esperando',
          rotulo: 'Esperando quem',
          tipo: 'multi',
          dica: 'Credor = proposta feita e ainda sem aceite.',
          opcoes: [op('esperando', 'credor', 'O credor'), op('esperando', 'equipe', 'A equipe')],
        },
      ],
    },
    {
      titulo: 'Equipe',
      campos: [
        {
          chave: 'com',
          rotulo: 'Com quem está',
          tipo: 'multi',
          longa: true,
          opcoes: distintos(
            'com',
            (o) => (emAndamento(o) ? (o.com_quem_id ?? null) : null),
            (v) => (v === agora.userId ? `${nome(v)} (você)` : nome(v)),
          ),
        },
        {
          chave: 'dono',
          rotulo: 'Dono / estagiário',
          tipo: 'multi',
          longa: true,
          dica: 'A comissão segue o dono.',
          opcoes: distintos('dono', (o) => o.dono_id, nome),
        },
        {
          chave: 'advogado',
          rotulo: 'Advogado',
          tipo: 'multi',
          opcoes: distintos(
            'advogado',
            (o) => o.juridico_id ?? 'sem',
            (v) => (v === 'sem' ? 'Sem advogado ainda' : nome(v)),
          ),
        },
      ],
    },
    {
      titulo: 'Dinheiro e datas',
      campos: [
        {
          chave: 'faixa',
          rotulo: 'Valor',
          tipo: 'valor',
          dica: 'Valor do ofício.',
          opcoes: FAIXAS_VALOR_OP.map((fx) => op('faixa', fx.key, fx.rotulo)),
        },
        {
          chave: 'loa',
          rotulo: 'Ano da LOA',
          tipo: 'multi',
          opcoes: distintos(
            'loa',
            (o) => (o.loa ? String(o.loa) : 'sem'),
            (v) => (v === 'sem' ? 'Sem LOA' : v),
            'valor',
          ),
        },
        {
          chave: 'criada',
          rotulo: 'Criada em',
          tipo: 'unico',
          opcoes: PERIODOS.map((p) => op('criada', p.key, p.rotulo)),
        },
        {
          chave: 'aceita',
          rotulo: 'Aceita em',
          tipo: 'unico',
          opcoes: PERIODOS.map((p) => op('aceita', p.key, p.rotulo)),
        },
        {
          chave: 'paga',
          rotulo: 'Paga em',
          tipo: 'unico',
          opcoes: PERIODOS.map((p) => op('paga', p.key, p.rotulo)),
        },
      ],
    },
  ];
}
