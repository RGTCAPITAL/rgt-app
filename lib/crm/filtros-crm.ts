/**
 * Filtros do CRM (/crm): visões, campos do "+ Filtro", ordem e os selos do
 * cartão (redesign de 16/12/2026, maquete crm-1 + auditoria de filtros).
 *
 * Puro (sem React nem Supabase). O CRM carrega a pasta inteira de uma vez
 * (são dezenas, no máximo alguns milhares de credores), então filtrar e contar
 * aqui, em memória, dá as contagens de cada opção sem uma consulta por número.
 * A página e a barra leem os mesmos parâmetros da URL com `lerFiltrosCrm`.
 *
 * Parâmetros que já existiam continuam valendo: `dono` (pasta, inclusive
 * `sem-dono`, usado pelo Dashboard), `origem` (um valor só, como no
 * formulário antigo) e `lead` (abre o cartão; sino e Regras).
 *
 * Campos de mais de um valor são separados por vírgula; devedor e motivo da
 * perda por "|" (nome de ente e motivo escrito à mão podem ter vírgula).
 */

import { devedorCurto } from '@/lib/prospeccao/devedor-curto';
import { somarDias } from '@/lib/datas';

const DIA_MS = 24 * 3600 * 1000;

/** O que os filtros e os selos precisam de cada credor. */
export type LeadFiltravel = {
  id: string;
  nome: string;
  telefone: string | null;
  cpf_cnpj: string | null;
  numero_processo: string | null;
  origem: string;
  status: string;
  created_at: string;
  /** Quando entrou na etapa atual (migration 048). */
  status_desde: string | null;
  dono_id: string | null;
  ente_devedor: string | null;
  valor_processo: number | null;
  valor_proposta_indicativa: number | null;
  motivo_perda: string | null;
  motivo_perda_codigo: string | null;
  distribuido_para: string | null;
  retornos: { prazo: string | null; criado_por_id: string | null }[];
  /** O processo do Banco de onde o credor veio (prospeccao_precatorios.lead_id). */
  processo: {
    tribunal: string | null;
    tipo_requisicao: string | null;
    natureza_credito: string | null;
    esfera: string | null;
    vencimento_ano: number | null;
  } | null;
  /** Última mensagem de WhatsApp que a RGT mandou / que o credor mandou. */
  ultima_saida: string | null;
  ultima_entrada: string | null;
};

/** Momento da tela: vem do servidor, pra servidor e navegador contarem igual. */
export type Agora = { ms: number; hoje: string };

export const ABERTAS = new Set(['novo', 'em_contato', 'qualificado', 'proposta_enviada']);
export const EM_CONVERSA = new Set(['em_contato', 'qualificado', 'proposta_enviada']);

// ---------------------------------------------------------------------------
// Sinais de cada credor (selos do cartão e base das visões)
// ---------------------------------------------------------------------------

export function diasEntre(deIso: string, ateIso: string): number {
  const a = Date.parse(`${deIso}T00:00:00Z`);
  const b = Date.parse(`${ateIso}T00:00:00Z`);
  return Math.round((b - a) / DIA_MS);
}

/** Valor que o cartão mostra: a proposta, se houver; senão o do processo. */
export function valorDoLead(
  l: Pick<LeadFiltravel, 'valor_proposta_indicativa' | 'valor_processo'>,
) {
  return l.valor_proposta_indicativa ?? l.valor_processo;
}

/**
 * Prazo do retorno que importa: o que uma pessoa agendou vem antes da tarefa
 * de regra (mesmo critério do cartão desde a 048).
 */
export function prazoRetorno(l: Pick<LeadFiltravel, 'retornos'>): string | null {
  const comPrazo = l.retornos
    .filter((r) => r.prazo)
    .sort((a, b) => a.prazo!.localeCompare(b.prazo!));
  const r = comPrazo.find((t) => t.criado_por_id !== null) ?? comPrazo[0];
  return r?.prazo ?? null;
}

/** Dias na mesma etapa (status_desde; sem ele, desde que entrou no CRM). */
export function diasParado(l: Pick<LeadFiltravel, 'status_desde' | 'created_at'>, agora: Agora) {
  const desde = Date.parse(l.status_desde ?? l.created_at);
  return Math.max(0, Math.floor((agora.ms - desde) / DIA_MS));
}

/**
 * Novo e ninguém mandou mensagem pelo WhatsApp da RGT. O wa.me do próprio
 * celular não deixa rastro: quem abordou por ele move o cartão pra "Em
 * contato", e aí sai daqui. Credor agendado pra outro dia ainda não conta.
 */
export function semPrimeiroContato(l: LeadFiltravel, agora: Agora): boolean {
  if (l.status !== 'novo' || l.ultima_saida) return false;
  return !l.distribuido_para || l.distribuido_para <= agora.hoje;
}

/** Dias desde a proposta sem o credor responder depois dela; null = não se aplica. */
export function diasPropostaSemResposta(l: LeadFiltravel, agora: Agora): number | null {
  if (l.status !== 'proposta_enviada') return null;
  const desde = l.status_desde ?? l.created_at;
  if (l.ultima_entrada && l.ultima_entrada > desde) return null;
  return diasParado(l, agora);
}

export type Sinais = {
  /** Dias de atraso do retorno (0 = é hoje, negativo = futuro), null = sem retorno. */
  retornoDias: number | null;
  parado: number;
  /** Parado há 7+ dias numa etapa aberta: barrinha vermelha no cartão. */
  paradoAlerta: boolean;
  semTelefone: boolean;
  semPrimeiroContato: boolean;
  propostaSemResposta: number | null;
  /** Distribuído pra um dia que ainda não chegou. */
  agendadoPara: string | null;
};

export const PARADO_ALERTA = 7;

export function sinaisDe(l: LeadFiltravel, agora: Agora): Sinais {
  const prazo = prazoRetorno(l);
  const aberta = ABERTAS.has(l.status);
  const parado = diasParado(l, agora);
  return {
    retornoDias: prazo ? diasEntre(prazo, agora.hoje) : null,
    parado,
    paradoAlerta: aberta && parado >= PARADO_ALERTA,
    semTelefone: !l.telefone,
    semPrimeiroContato: semPrimeiroContato(l, agora),
    propostaSemResposta: diasPropostaSemResposta(l, agora),
    agendadoPara: l.distribuido_para && l.distribuido_para > agora.hoje ? l.distribuido_para : null,
  };
}

// ---------------------------------------------------------------------------
// Visões (abas)
// ---------------------------------------------------------------------------

export const VISOES_CRM = [
  { key: 'todos', rotulo: 'Todos' },
  { key: 'retorno-hoje', rotulo: 'Retorno hoje' },
  { key: 'atrasados', rotulo: 'Atrasados' },
  { key: 'parados', rotulo: 'Parados há 7+ dias' },
  { key: 'sem-contato', rotulo: 'Sem primeiro contato' },
  { key: 'proposta', rotulo: 'Proposta sem resposta' },
] as const;
export type VisaoCrm = (typeof VISOES_CRM)[number]['key'];

/** Proposta conta como "sem resposta" a partir de 3 dias (maquete crm-1). */
export const PROPOSTA_SEM_RESPOSTA_DIAS = 3;

export function cabeNaVisao(visao: VisaoCrm, l: LeadFiltravel, agora: Agora): boolean {
  if (visao === 'todos') return true;
  const aberta = ABERTAS.has(l.status);
  const prazo = prazoRetorno(l);
  switch (visao) {
    case 'retorno-hoje':
      return aberta && prazo === agora.hoje;
    case 'atrasados':
      return aberta && prazo !== null && prazo < agora.hoje;
    case 'parados':
      return aberta && diasParado(l, agora) >= PARADO_ALERTA;
    case 'sem-contato':
      return semPrimeiroContato(l, agora);
    case 'proposta':
      return (diasPropostaSemResposta(l, agora) ?? -1) >= PROPOSTA_SEM_RESPOSTA_DIAS;
  }
}

// ---------------------------------------------------------------------------
// Parâmetros da URL
// ---------------------------------------------------------------------------

/** Faixas de valor do CRM, sempre escritas com centavos (regra da casa). */
export const FAIXAS_VALOR_CRM = [
  { key: 'ate100', rotulo: 'Até R$ 100.000,00', min: null, max: 100_000 },
  { key: '100-300', rotulo: 'R$ 100.000,00 a R$ 300.000,00', min: 100_000, max: 300_000 },
  { key: '300-1000', rotulo: 'R$ 300.000,00 a R$ 1.000.000,00', min: 300_000, max: 1_000_000 },
  { key: 'acima1000', rotulo: 'Acima de R$ 1.000.000,00', min: 1_000_000, max: null },
  { key: 'sem', rotulo: 'Sem valor', min: null, max: null },
] as const;

export const ORDENS_CRM = [
  { key: 'valor', rotulo: 'Maior valor' },
  { key: 'retorno', rotulo: 'Retorno mais próximo' },
  { key: 'parado', rotulo: 'Parado há mais tempo' },
  { key: 'recentes', rotulo: 'Mais recentes' },
] as const;
export type OrdemCrm = (typeof ORDENS_CRM)[number]['key'];

export type FiltrosCrm = {
  visao: VisaoCrm;
  q: string;
  etapa: string[];
  /** hoje · atrasado · proximos (7 dias) · sem */
  retorno: string[];
  /** 7 ou 14 */
  parado: number | null;
  /** hoje · amanha (dia da pasta) */
  dia: string[];
  origem: string[];
  /** com · sem (telefone) */
  contato: string[];
  /** sem · ja */
  primeiro: string;
  /** 3 ou 7 */
  proposta: number | null;
  devedor: string[];
  faixa: string[];
  vmin: number | null;
  vmax: number | null;
  tipo: string[];
  natureza: string[];
  esfera: string[];
  tribunal: string[];
  loa: string[];
  perda: string[];
  /** mes · mes-passado · trimestre */
  fechado: string;
  ordem: OrdemCrm;
};

/** Os parâmetros que a barra limpa (a pasta `dono` não: ela mora no topo). */
export const PARAMS_FILTRO_CRM = [
  'q',
  'etapa',
  'retorno',
  'parado',
  'dia',
  'origem',
  'contato',
  'primeiro',
  'proposta',
  'devedor',
  'faixa',
  'vmin',
  'vmax',
  'tipo',
  'natureza',
  'esfera',
  'tribunal',
  'loa',
  'perda',
  'fechado',
] as const;
export type ParamFiltroCrm = (typeof PARAMS_FILTRO_CRM)[number];

export const SEPARADOR_CRM: Partial<Record<ParamFiltroCrm, string>> = { devedor: '|', perda: '|' };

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

export function lerFiltrosCrm(get: (chave: string) => string | null | undefined): FiltrosCrm {
  const visao = VISOES_CRM.some((v) => v.key === get('visao'))
    ? (get('visao') as VisaoCrm)
    : 'todos';
  const ordem = ORDENS_CRM.some((o) => o.key === get('ordem'))
    ? (get('ordem') as OrdemCrm)
    : 'valor';
  return {
    visao,
    q: (get('q') ?? '').trim(),
    etapa: lista(get('etapa')),
    retorno: lista(get('retorno')),
    parado: numero(get('parado')),
    dia: lista(get('dia')),
    origem: lista(get('origem')),
    contato: lista(get('contato')),
    primeiro: get('primeiro') ?? '',
    proposta: numero(get('proposta')),
    devedor: lista(get('devedor'), '|'),
    faixa: lista(get('faixa')),
    vmin: numero(get('vmin')),
    vmax: numero(get('vmax')),
    tipo: lista(get('tipo')),
    natureza: lista(get('natureza')),
    esfera: lista(get('esfera')),
    tribunal: lista(get('tribunal')),
    loa: lista(get('loa')),
    perda: lista(get('perda'), '|'),
    fechado: get('fechado') ?? '',
    ordem,
  };
}

export function filtrosAtivosCrm(f: FiltrosCrm): ParamFiltroCrm[] {
  return PARAMS_FILTRO_CRM.filter((k) => {
    const v = f[k];
    if (Array.isArray(v)) return v.length > 0;
    return v !== null && v !== '';
  });
}

// ---------------------------------------------------------------------------
// Aplicar
// ---------------------------------------------------------------------------

/** Tira acento e caixa, pra busca por nome achar "Joao" em "João". */
function normal(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Busca por nome, CPF ou número do processo (só dígitos compara dígitos). */
export function casaBusca(l: LeadFiltravel, q: string): boolean {
  const t = q.trim();
  if (!t) return true;
  const digitos = t.replace(/\D/g, '');
  if (digitos.length >= 3 && /^[\d.\-/\s]+$/.test(t)) {
    return (
      (l.cpf_cnpj ?? '').replace(/\D/g, '').includes(digitos) ||
      (l.numero_processo ?? '').replace(/\D/g, '').includes(digitos)
    );
  }
  const partes = normal(t).split(/\s+/);
  const nome = normal(l.nome);
  return partes.every((p) => nome.includes(p));
}

/** Valor do atributo do processo; "sem" quando o robô não leu. */
export function campoProcesso(
  l: LeadFiltravel,
  campo: 'tipo' | 'natureza' | 'esfera' | 'tribunal' | 'loa',
): string {
  const p = l.processo;
  const v =
    campo === 'tipo'
      ? p?.tipo_requisicao
      : campo === 'natureza'
        ? p?.natureza_credito
        : campo === 'esfera'
          ? p?.esfera
          : campo === 'tribunal'
            ? p?.tribunal
            : p?.vencimento_ano;
  return v === null || v === undefined || v === '' ? 'sem' : String(v);
}

/** Devedor do filtro: o nome curto, que junta as grafias diferentes do Diário. */
export function devedorDoLead(l: Pick<LeadFiltravel, 'ente_devedor'>): string {
  return devedorCurto(l.ente_devedor) || 'sem';
}

/** Motivo da perda pro filtro: o código, se houver; senão o texto. */
export function motivoDoLead(l: Pick<LeadFiltravel, 'motivo_perda' | 'motivo_perda_codigo'>) {
  if (l.motivo_perda_codigo === 'sem_oficio') return 'Ofício ainda não saiu';
  return l.motivo_perda?.trim() || 'Sem motivo escrito';
}

/** Primeiro dia do mês (ISO) de `hoje` deslocado `meses`. */
function inicioMes(hoje: string, meses = 0): string {
  const [a, m] = hoje.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + meses, 1));
  return d.toISOString().slice(0, 10);
}

/** Dia (ISO, em São Paulo) em que o credor entrou na etapa atual. */
function diaDaEtapa(l: LeadFiltravel): string {
  const iso = l.status_desde ?? l.created_at;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso));
}

/** Ganho/perdido no período (pela data em que entrou na etapa). */
export function fechadoNoPeriodo(l: LeadFiltravel, periodo: string, agora: Agora): boolean {
  if (l.status !== 'ganho' && l.status !== 'perdido') return false;
  const dia = diaDaEtapa(l);
  if (periodo === 'mes') return dia >= inicioMes(agora.hoje);
  if (periodo === 'mes-passado')
    return dia >= inicioMes(agora.hoje, -1) && dia < inicioMes(agora.hoje);
  if (periodo === 'trimestre') {
    const [, m] = agora.hoje.split('-').map(Number);
    return dia >= inicioMes(agora.hoje, -((m - 1) % 3));
  }
  return true;
}

function casaFaixa(v: number | null, faixas: string[]): boolean {
  return FAIXAS_VALOR_CRM.some((fx) => {
    if (!faixas.includes(fx.key)) return false;
    if (fx.key === 'sem') return v === null;
    if (v === null) return false;
    return (fx.min === null || v >= fx.min) && (fx.max === null || v < fx.max);
  });
}

/** Um campo só (a barra conta as opções de cada campo sem ele mesmo). */
export function casaCampo(
  l: LeadFiltravel,
  campo: ParamFiltroCrm,
  f: FiltrosCrm,
  agora: Agora,
): boolean {
  switch (campo) {
    case 'q':
      return casaBusca(l, f.q);
    case 'etapa':
      return !f.etapa.length || f.etapa.includes(l.status);
    case 'retorno': {
      if (!f.retorno.length) return true;
      const prazo = prazoRetorno(l);
      return f.retorno.some((r) => {
        if (r === 'sem') return prazo === null;
        if (!prazo) return false;
        if (r === 'hoje') return prazo === agora.hoje;
        if (r === 'atrasado') return prazo < agora.hoje;
        if (r === 'proximos') return prazo > agora.hoje && prazo <= somarDias(agora.hoje, 7);
        return false;
      });
    }
    case 'parado':
      return f.parado === null || (ABERTAS.has(l.status) && diasParado(l, agora) >= f.parado);
    case 'dia':
      if (!f.dia.length) return true;
      return f.dia.some((d) =>
        d === 'amanha'
          ? !!l.distribuido_para && l.distribuido_para > agora.hoje
          : !l.distribuido_para || l.distribuido_para <= agora.hoje,
      );
    case 'origem':
      return !f.origem.length || f.origem.includes(l.origem);
    case 'contato':
      if (!f.contato.length) return true;
      return f.contato.includes(l.telefone ? 'com' : 'sem');
    case 'primeiro':
      if (f.primeiro === 'sem') return semPrimeiroContato(l, agora);
      if (f.primeiro === 'ja') return l.status !== 'novo' || !!l.ultima_saida;
      return true;
    case 'proposta':
      return f.proposta === null || (diasPropostaSemResposta(l, agora) ?? -1) >= f.proposta;
    case 'devedor':
      return !f.devedor.length || f.devedor.includes(devedorDoLead(l));
    case 'faixa':
      return !f.faixa.length || casaFaixa(valorDoLead(l), f.faixa);
    case 'vmin': {
      const v = valorDoLead(l);
      return f.vmin === null || (v !== null && v >= f.vmin);
    }
    case 'vmax': {
      const v = valorDoLead(l);
      return f.vmax === null || (v !== null && v <= f.vmax);
    }
    case 'tipo':
    case 'natureza':
    case 'esfera':
    case 'tribunal':
    case 'loa':
      return !f[campo].length || f[campo].includes(campoProcesso(l, campo));
    case 'perda':
      return !f.perda.length || (l.status === 'perdido' && f.perda.includes(motivoDoLead(l)));
    case 'fechado':
      return !f.fechado || fechadoNoPeriodo(l, f.fechado, agora);
  }
}

/** Todos os campos da barra (sem a visão). `exceto` serve pra contar opções. */
export function casaFiltros(
  l: LeadFiltravel,
  f: FiltrosCrm,
  agora: Agora,
  exceto?: ParamFiltroCrm,
): boolean {
  return PARAMS_FILTRO_CRM.every((c) => c === exceto || casaCampo(l, c, f, agora));
}

export function aplicarFiltrosCrm<T extends LeadFiltravel>(
  leads: readonly T[],
  f: FiltrosCrm,
  agora: Agora,
): T[] {
  return leads.filter((l) => cabeNaVisao(f.visao, l, agora) && casaFiltros(l, f, agora));
}

/** Ordem da tela. Empate (ex.: todos sem valor) cai no mais recente primeiro. */
export function ordenarCrm<T extends LeadFiltravel>(
  leads: readonly T[],
  ordem: OrdemCrm,
  agora: Agora,
): T[] {
  const recentes = (a: T, b: T) => b.created_at.localeCompare(a.created_at);
  const chave = (l: T): number | string | null => {
    if (ordem === 'valor') return valorDoLead(l);
    if (ordem === 'retorno') return prazoRetorno(l);
    if (ordem === 'parado') return diasParado(l, agora);
    return null;
  };
  return [...leads].sort((a, b) => {
    if (ordem === 'recentes') return recentes(a, b);
    const ka = chave(a);
    const kb = chave(b);
    // Sem valor / sem retorno vão pro fim.
    if (ka === null && kb === null) return recentes(a, b);
    if (ka === null) return 1;
    if (kb === null) return -1;
    if (ka === kb) return recentes(a, b);
    if (ordem === 'retorno') return String(ka).localeCompare(String(kb));
    return (kb as number) - (ka as number);
  });
}

/** Quantos credores cada visão tem, dentro dos filtros da barra. */
export function contarVisoes(
  leads: readonly LeadFiltravel[],
  f: FiltrosCrm,
  agora: Agora,
): Record<VisaoCrm, number> {
  const base = leads.filter((l) => casaFiltros(l, f, agora));
  return Object.fromEntries(
    VISOES_CRM.map((v) => [v.key, base.filter((l) => cabeNaVisao(v.key, l, agora)).length]),
  ) as Record<VisaoCrm, number>;
}

/** Ganho e Perdido do mês: a coluna estreita do quadro. */
export function resumoFechadosDoMes(leads: readonly LeadFiltravel[], agora: Agora) {
  const doMes = leads.filter((l) => fechadoNoPeriodo(l, 'mes', agora));
  const ganhos = doMes.filter((l) => l.status === 'ganho');
  const perdidos = doMes.filter((l) => l.status === 'perdido');
  const motivos = new Map<string, number>();
  for (const l of perdidos) motivos.set(motivoDoLead(l), (motivos.get(motivoDoLead(l)) ?? 0) + 1);
  return {
    ganhos,
    valorGanhos: ganhos.reduce((s, l) => s + (valorDoLead(l) ?? 0), 0),
    perdidos,
    motivos: [...motivos.entries()].sort((a, b) => b[1] - a[1]),
  };
}
