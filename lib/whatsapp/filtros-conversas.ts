/**
 * Visões, filtros e ordem da caixa de conversas (redesign conversas-1, 16/12).
 *
 * Puro de propósito: a lista filtra no navegador (são no máximo 200 conversas
 * carregadas), mas as contagens das visões e do "+ Filtro" têm que bater com o
 * que a lista mostra, e isso só se garante testando a mesma função.
 *
 * Parâmetros na URL: visao, q, dono, quem, situacao, janela, etapa, ordem.
 * `c` (conversa aberta) e `demo` continuam como eram.
 */

import { caixaTitulo } from '@/lib/prospeccao/devedor-curto';
import { esperaBroker, estadoJanela, ordenarConversas, type ConversaResumo } from './conversas';

export type ConversaFiltravel = ConversaResumo & {
  telefone: string;
  nome_perfil: string | null;
  janela_expira_em: string | null;
  /** O telefone está na lista de quem pediu pra não receber mais mensagens. */
  optout: boolean;
  lead: {
    nome: string;
    dono_id: string | null;
    status: string;
    numero_processo: string | null;
  } | null;
};

const MIN = 60_000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;

/** Passou disso esperando a gente, o selo fica vermelho (atrasado). */
export const ESPERA_ATRASADA_MS = 4 * HORA;

// ---------------------------------------------------------------------------
// Nome e tempo
// ---------------------------------------------------------------------------

/**
 * Nome como gente escreve. O CRM e o perfil do WhatsApp trazem "MARIA DA
 * SILVA" ou "maria": esses viram Title Case. Nome já com caixa mista fica
 * como está (não estraga "McAllister" nem "Dr. Fulano").
 */
export function nomeLegivel(nome: string | null | undefined): string | null {
  const s = nome?.replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (s === s.toUpperCase() || s === s.toLowerCase()) return caixaTitulo(s);
  return s;
}

/** Duas iniciais pro avatar; sem nome, "?". */
export function iniciais(nome: string | null): string {
  if (!nome) return '?';
  // Sem "(advogado)", sem "Dr." e sem "de/da/dos": "Dr. João da Silva" → JS.
  const partes = nome
    .replace(/\(.*?\)/g, '')
    .split(' ')
    .filter((p) => p && !/^(dr|dra|sr|sra)\.?$/i.test(p) && !/^(d[aeo]s?|e)$/i.test(p));
  if (!partes.length) return nome.slice(0, 1).toUpperCase();
  const a = partes[0][0];
  const b = partes.length > 1 ? partes[partes.length - 1][0] : '';
  return (a + b).toUpperCase();
}

/** "agora", "12 min", "3 h", "2 d"; passou de uma semana, a data. */
export function tempoDesde(iso: string, agoraMs: number): string {
  const ms = agoraMs - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < MIN) return 'agora';
  if (ms < HORA) return `${Math.floor(ms / MIN)} min`;
  if (ms < DIA) return `${Math.floor(ms / HORA)} h`;
  if (ms < 7 * DIA) return `${Math.floor(ms / DIA)} d`;
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
}

/** Há quanto tempo a pessoa espera resposta nossa; null = não está esperando. */
export function esperandoHaMs(c: ConversaFiltravel, agoraMs: number): number | null {
  if (!esperaBroker(c)) return null;
  return Math.max(0, agoraMs - new Date(c.ultima_em).getTime());
}

// ---------------------------------------------------------------------------
// Visões
// ---------------------------------------------------------------------------

export const VISOES_CONVERSAS = [
  { key: 'esperando', rotulo: 'Esperando a gente' },
  { key: 'minhas', rotulo: 'Minhas' },
  { key: 'sem-dono', rotulo: 'Sem dono' },
  { key: 'todas', rotulo: 'Todas' },
] as const;

export type VisaoConversas = (typeof VISOES_CONVERSAS)[number]['key'];

/** Broker e comercial só veem as suas: "Minhas" e "Sem dono" não dizem nada. */
export function visoesPara(verTodas: boolean) {
  return VISOES_CONVERSAS.filter((v) => verTodas || v.key === 'esperando' || v.key === 'todas');
}

export function cabeNaVisao(
  visao: VisaoConversas,
  c: ConversaFiltravel,
  meuId: string | null,
): boolean {
  switch (visao) {
    case 'esperando':
      return esperaBroker(c);
    case 'minhas':
      return Boolean(meuId) && c.lead?.dono_id === meuId;
    // Só quem já é credor no CRM: é a esses que dá pra dar dono daqui.
    // Número desconhecido fica no filtro "Fora do CRM".
    case 'sem-dono':
      return Boolean(c.lead) && !c.lead!.dono_id;
    default:
      return true;
  }
}

export function contarVisoes(
  conversas: readonly ConversaFiltravel[],
  meuId: string | null,
): Record<VisaoConversas, number> {
  const r = { esperando: 0, minhas: 0, 'sem-dono': 0, todas: 0 } as Record<VisaoConversas, number>;
  for (const c of conversas)
    for (const v of VISOES_CONVERSAS) if (cabeNaVisao(v.key, c, meuId)) r[v.key]++;
  return r;
}

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------

export const ORDENS_CONVERSAS = [
  { key: 'espera', rotulo: 'Esperando primeiro' },
  { key: 'antiga', rotulo: 'Esperando há mais tempo' },
  { key: 'recente', rotulo: 'Mais recente' },
] as const;

export type OrdemConversas = (typeof ORDENS_CONVERSAS)[number]['key'];

/** Campos do "+ Filtro". Todos multi: marcar dois = um OU outro. */
export const PARAMS_FILTRO_CONVERSAS = ['dono', 'quem', 'situacao', 'janela', 'etapa'] as const;
export type ParamFiltroConversas = (typeof PARAMS_FILTRO_CONVERSAS)[number];

export type FiltrosConversas = {
  visao: VisaoConversas;
  q: string;
  ordem: OrdemConversas;
} & Record<ParamFiltroConversas, string[]>;

export const SITUACOES = [
  { key: 'esperando', rotulo: 'Esperando a equipe' },
  { key: 'robo', rotulo: 'Robô atendendo' },
  { key: 'andamento', rotulo: 'Em andamento' },
  { key: 'encerrada', rotulo: 'Encerrada' },
  { key: 'optout', rotulo: 'Pediu para sair' },
] as const;

export const QUEM_E = [
  { key: 'fora', rotulo: 'Fora do CRM (nº novo)' },
  { key: 'crm', rotulo: 'Credor no CRM' },
] as const;

export const JANELAS = [
  { key: 'aberta', rotulo: 'Aberta' },
  { key: 'fechando', rotulo: 'Fechando · menos de 2 h' },
  { key: 'fechada', rotulo: 'Fechada · só modelo' },
] as const;

function lista(v: string | null | undefined): string[] {
  return v
    ? v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
}

export function lerFiltrosConversas(
  get: (chave: string) => string | null | undefined,
): FiltrosConversas {
  const visao = get('visao');
  const ordem = get('ordem');
  return {
    visao: VISOES_CONVERSAS.some((v) => v.key === visao) ? (visao as VisaoConversas) : 'todas',
    q: get('q')?.trim() ?? '',
    ordem: ORDENS_CONVERSAS.some((o) => o.key === ordem) ? (ordem as OrdemConversas) : 'espera',
    dono: lista(get('dono')),
    quem: lista(get('quem')),
    situacao: lista(get('situacao')),
    janela: lista(get('janela')),
    etapa: lista(get('etapa')),
  };
}

export function filtrosAtivos(f: FiltrosConversas): ParamFiltroConversas[] {
  return PARAMS_FILTRO_CONVERSAS.filter((k) => f[k].length > 0);
}

/** Em que situações a conversa está (pode estar em mais de uma). */
export function situacoesDe(c: ConversaFiltravel): Set<string> {
  const s = new Set<string>();
  if (c.optout) s.add('optout');
  if (c.status === 'encerrada') {
    s.add('encerrada');
    return s;
  }
  if (esperaBroker(c)) s.add('esperando');
  else if (!c.bot_pausado && c.status !== 'aguardando_humano') s.add('robo');
  else s.add('andamento');
  return s;
}

export function janelaDe(c: Pick<ConversaFiltravel, 'janela_expira_em'>, agora: Date): string {
  const j = estadoJanela(c.janela_expira_em, agora);
  return !j.aberta ? 'fechada' : j.fechandoLogo ? 'fechando' : 'aberta';
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Nome (CRM ou perfil do WhatsApp), telefone ou número do processo. */
export function casaBusca(c: ConversaFiltravel, q: string): boolean {
  const t = semAcento(q.trim());
  if (!t) return true;
  const nomes = [c.lead?.nome, c.nome_perfil].filter(Boolean).map((n) => semAcento(n!));
  if (nomes.some((n) => n.includes(t))) return true;
  const digitos = t.replace(/\D/g, '');
  // Três dígitos ou mais: senão "1" casaria com quase todo telefone.
  if (digitos.length >= 3) {
    if (c.telefone.replace(/\D/g, '').includes(digitos)) return true;
    if (c.lead?.numero_processo?.replace(/\D/g, '').includes(digitos)) return true;
  }
  return false;
}

export function casaCampo(
  c: ConversaFiltravel,
  campo: ParamFiltroConversas,
  valores: readonly string[],
  agora: Date,
): boolean {
  if (!valores.length) return true;
  switch (campo) {
    case 'dono':
      return valores.some((v) => (v === 'sem' ? !c.lead?.dono_id : c.lead?.dono_id === v));
    case 'quem':
      return valores.some((v) => (v === 'fora' ? !c.lead : v === 'crm' ? Boolean(c.lead) : false));
    case 'situacao': {
      const s = situacoesDe(c);
      return valores.some((v) => s.has(v));
    }
    case 'janela':
      return valores.includes(janelaDe(c, agora));
    case 'etapa':
      return Boolean(c.lead) && valores.includes(c.lead!.status);
  }
}

/** Todos os filtros menos `exceto` (pra contar as opções do próprio campo). */
export function casaFiltros(
  c: ConversaFiltravel,
  f: FiltrosConversas,
  agora: Date,
  exceto?: ParamFiltroConversas,
): boolean {
  if (!casaBusca(c, f.q)) return false;
  return PARAMS_FILTRO_CONVERSAS.every((k) => k === exceto || casaCampo(c, k, f[k], agora));
}

export function ordenarPor<T extends ConversaFiltravel>(
  conversas: readonly T[],
  ordem: OrdemConversas,
): T[] {
  if (ordem === 'recente')
    return [...conversas].sort((a, b) => b.ultima_em.localeCompare(a.ultima_em));
  const base = ordenarConversas(conversas);
  if (ordem === 'espera') return base;
  // Quem espera há mais tempo sobe; o resto mantém a ordem de sempre.
  const esperando = base
    .filter(esperaBroker)
    .sort((a, b) => a.ultima_em.localeCompare(b.ultima_em));
  return [...esperando, ...base.filter((c) => !esperaBroker(c))];
}

export function aplicarFiltrosConversas<T extends ConversaFiltravel>(
  conversas: readonly T[],
  f: FiltrosConversas,
  meuId: string | null,
  agora: Date,
): T[] {
  return ordenarPor(
    conversas.filter((c) => cabeNaVisao(f.visao, c, meuId) && casaFiltros(c, f, agora)),
    f.ordem,
  );
}

/** A que espera há mais tempo: o botão "Responder a mais antiga" abre ela. */
export function maisAntigaEsperando<T extends ConversaFiltravel>(
  conversas: readonly T[],
): T | null {
  let r: T | null = null;
  for (const c of conversas) if (esperaBroker(c) && (!r || c.ultima_em < r.ultima_em)) r = c;
  return r;
}
