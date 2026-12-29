/**
 * Painel do dono, redesign de 16/12/2026: período, equipe, "Pede sua atenção"
 * e "O que mudou". Puro: recebe o que a tela leu do banco e devolve o que
 * desenhar. A tela só desenha (e os testes não precisam de banco).
 */
import { META_DIARIA } from '@/lib/prospeccao/distribuir';
import { diaSP } from '@/lib/crm/registro-hoje';
import { somarDias } from '@/lib/datas';
import { labelStatus, STATUS_LEAD } from '@/lib/leads';
import { ETAPAS_FLUXO } from '@/lib/workflow';
import { movimentoDoPasso, type Passo, type PassoLido } from './caminho';

/** Sempre com centavos: "R$ 412.380,44" (nunca "mil"/"mi"). */
export function reais(v: number): string {
  return v.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
  });
}

// ───────── Período ─────────

export const PERIODOS = [
  { value: 'hoje', label: 'Hoje' },
  { value: '7d', label: '7 dias' },
  { value: '30d', label: '30 dias' },
  { value: 'mes', label: 'Este mês' },
] as const;

export type Periodo = (typeof PERIODOS)[number]['value'];

/** `?periodo=` da URL; qualquer coisa estranha vira "hoje". */
export function lerPeriodo(v: string | string[] | undefined): Periodo {
  const s = Array.isArray(v) ? v[0] : v;
  return PERIODOS.some((p) => p.value === s) ? (s as Periodo) : 'hoje';
}

export function labelPeriodo(p: Periodo): string {
  return PERIODOS.find((x) => x.value === p)?.label ?? 'Hoje';
}

/** O período no título, para não confundir com a régua do alto, que é "Agora". */
export const TITULO_MUDOU: Record<Periodo, string> = {
  hoje: 'O que mudou hoje',
  '7d': 'O que mudou em 7 dias',
  '30d': 'O que mudou em 30 dias',
  mes: 'O que mudou neste mês',
};

/** Primeiro dia (YYYY-MM-DD) do período; todo período termina hoje. */
export function inicioDoPeriodo(p: Periodo, hoje: string): string {
  if (p === '7d') return somarDias(hoje, -6);
  if (p === '30d') return somarDias(hoje, -29);
  if (p === 'mes') return `${hoje.slice(0, 7)}-01`;
  return hoje;
}

/**
 * Meia-noite de um dia em São Paulo, como instante ISO. Brasil sem horário de
 * verão desde 2019: o fuso é sempre -03:00.
 */
export function meiaNoiteSP(dia: string): string {
  return new Date(`${dia}T00:00:00-03:00`).toISOString();
}

/** Dias de segunda a sexta entre `de` e `ate`, contando os dois. */
export function diasUteis(de: string, ate: string): number {
  let n = 0;
  for (let d = de; d <= ate; d = somarDias(d, 1)) {
    const semana = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (semana !== 0 && semana !== 6) n++;
  }
  return n;
}

/**
 * Meta de credores trabalhados no período: 16 por dia útil (a meta do
 * Distribuir). Hoje vale 16 mesmo no sábado: quem abriu o painel quer ver o
 * dia de hoje contra a meta do dia.
 */
export function metaDoPeriodo(p: Periodo, hoje: string): number {
  if (p === 'hoje') return META_DIARIA;
  return META_DIARIA * Math.max(1, diasUteis(inicioDoPeriodo(p, hoje), hoje));
}

// ───────── Equipe ─────────

/** Um movimento de alguém da equipe num credor (histórico ou WhatsApp). */
export type Movimento = {
  autor_id: string | null;
  lead_id: string | null;
  /** 'abriu' | 'etapa' | 'dados' | 'mensagem' (os outros tipos são da gestão). */
  tipo: string;
  created_at: string;
};

export type TrabalhoPessoa = {
  /** Credores diferentes em que mexeu (abriu, mandou mensagem, mudou etapa ou dado). */
  credores: number;
  mensagens: number;
  etapas: number;
  /** Último movimento (ISO), no período. */
  ultimo: string | null;
};

/** "recebeu" e "dono" são de quem distribui, não trabalho de quem atende. */
const TIPOS_TRABALHO = new Set(['abriu', 'etapa', 'dados', 'mensagem']);

/**
 * Trabalho de cada pessoa a partir de `desde` (ISO), e quantos credores
 * diferentes a equipe toda trabalhou.
 */
export function resumirTrabalho(
  movimentos: readonly Movimento[],
  desde: string,
): { porPessoa: Record<string, TrabalhoPessoa>; credoresDaEquipe: number } {
  const leads = new Map<string, Set<string>>();
  const todos = new Set<string>();
  const porPessoa: Record<string, TrabalhoPessoa> = {};
  for (const m of movimentos) {
    if (!m.autor_id || !TIPOS_TRABALHO.has(m.tipo)) continue;
    if (new Date(m.created_at).getTime() < new Date(desde).getTime()) continue;
    const p = (porPessoa[m.autor_id] ??= { credores: 0, mensagens: 0, etapas: 0, ultimo: null });
    if (m.tipo === 'mensagem') p.mensagens++;
    if (m.tipo === 'etapa') p.etapas++;
    if (!p.ultimo || m.created_at > p.ultimo) p.ultimo = m.created_at;
    if (m.lead_id) {
      const s = leads.get(m.autor_id) ?? new Set<string>();
      s.add(m.lead_id);
      leads.set(m.autor_id, s);
      todos.add(m.lead_id);
    }
  }
  for (const [autor, s] of leads) porPessoa[autor].credores = s.size;
  return { porPessoa, credoresDaEquipe: todos.size };
}

export type SituacaoPessoa = 'trabalhando' | 'parada' | 'sem-movimento';

/** Mais de 1 hora sem mexer em nada hoje = parada. */
const PARADA_MS = 60 * 60 * 1000;

/** Bolinha do avatar: verde mexeu na última hora, âmbar parada, cinza nada hoje. */
export function situacaoPessoa(ultimoHoje: string | null, agora: Date): SituacaoPessoa {
  if (!ultimoHoje) return 'sem-movimento';
  return agora.getTime() - new Date(ultimoHoje).getTime() > PARADA_MS ? 'parada' : 'trabalhando';
}

/** % da barra (0 a 100). */
export function progresso(feitos: number, meta: number): number {
  if (meta <= 0 || feitos <= 0) return 0;
  return Math.min(100, Math.round((feitos / meta) * 100));
}

// ───────── Operações ─────────

/** As 7 etapas do trilho (sem "Finalizada"). */
export const TRILHO = ETAPAS_FLUXO.filter((e) => e.value !== 'finalizada');

/**
 * Prazo em dias por etapa: os mesmos limites que o painel já usava (aceite
 * pendente > 7 dias, DD travada > 14 dias). Etapa sem prazo só mostra os dias.
 */
export const PRAZO_ETAPA: Record<string, number> = {
  aceite: 7,
  due_diligence_juridica: 14,
  due_diligence_fiscal: 14,
};

export function diasDesde(iso: string, agora: Date): number {
  return Math.max(0, Math.floor((agora.getTime() - new Date(iso).getTime()) / 86400000));
}

export function passouDoPrazo(etapa: string, dias: number): boolean {
  const prazo = PRAZO_ETAPA[etapa];
  return prazo !== undefined && dias > prazo;
}

/**
 * A operação está com o advogado, esperando o parecer? Devolvida ao estagiário
 * não conta: a vez não é do advogado.
 */
export function esperandoParecer(op: {
  etapa_atual: string;
  juridico_id: string | null;
  responsavel_atual_id: string | null;
}): boolean {
  return (
    op.etapa_atual === 'due_diligence_juridica' &&
    op.juridico_id !== null &&
    op.responsavel_atual_id === op.juridico_id
  );
}

// ───────── Pede sua atenção ─────────

export type OpAberta = {
  id: string;
  numero_processo: string;
  cedente_nome: string;
  etapa_atual: string;
  valor_total: number | string | null;
  /** Quando entrou na etapa atual (etapas_operacao); sem histórico, o updated_at. */
  desde: string;
  /** true = o credor aceitou, false = recusou, null = ainda não respondeu. */
  preco_aceito: boolean | null;
  juridico_id: string | null;
  responsavel_atual_id: string | null;
  /** Nome de quem está com ela agora (o responsável; sem ele, o dono). */
  com: string | null;
  /** "há 3 dias": há quanto tempo está com o advogado; null fora da vez dele. */
  comHa: string | null;
};

export type ItemAtencao = {
  chave: string;
  tipo: 'dd' | 'aceite' | 'sem-dono';
  titulo: string;
  /** Pedaço do título em destaque ("16 dias"). */
  destaque?: string;
  detalhe: string;
  valor: number | null;
  acao: { texto: string; href: string };
  /** Vermelho (passou muito do prazo) em vez de âmbar. */
  grave: boolean;
};

/** De quem cobrar a DD parada: de quem está com ela agora. */
function acaoDaDD(op: OpAberta): string {
  if (op.etapa_atual !== 'due_diligence_juridica') return 'Cobrar estagiário';
  if (op.juridico_id === null) return 'Escolher advogado';
  return esperandoParecer(op) ? 'Cobrar jurídico' : 'Cobrar estagiário';
}

/** Parada no Aceite: diz o que o credor respondeu. */
const ACEITE_PARADO = {
  sem: { titulo: 'Esperando o credor há', acao: 'Pedir retorno' },
  sim: { titulo: 'Proposta aceita, parada há', acao: 'Mandar ao jurídico' },
  nao: { titulo: 'Credor recusou, parada há', acao: 'Refazer a proposta' },
};
function aceiteParado(op: Pick<OpAberta, 'preco_aceito'>) {
  return ACEITE_PARADO[op.preco_aceito === null ? 'sem' : op.preco_aceito ? 'sim' : 'nao'];
}

/**
 * O que pede decisão do dono, o mais parado primeiro: DD travada (> 14 dias),
 * aceite sem resposta (> 7 dias) e credores sem dono esperando distribuição.
 */
export function montarAtencao(
  ops: readonly OpAberta[],
  semDono: { qtd: number; valor: number; maisAntigo: string | null },
  agora: Date,
): ItemAtencao[] {
  const itens: (ItemAtencao & { dias: number })[] = [];
  for (const op of ops) {
    const dias = diasDesde(op.desde, agora);
    if (!passouDoPrazo(op.etapa_atual, dias)) continue;
    const dd = op.etapa_atual !== 'aceite';
    itens.push({
      chave: op.id,
      tipo: dd ? 'dd' : 'aceite',
      titulo: dd
        ? `${op.etapa_atual === 'due_diligence_fiscal' ? 'DD Fiscal' : 'DD Jurídica'} parada há`
        : aceiteParado(op).titulo,
      destaque: `${dias} dias`,
      detalhe: [
        op.cedente_nome,
        op.numero_processo,
        op.com ? ['com', op.com, op.comHa].filter(Boolean).join(' ') : null,
      ]
        .filter(Boolean)
        .join(' · '),
      valor: Number(op.valor_total) || 0,
      acao: { texto: dd ? acaoDaDD(op) : aceiteParado(op).acao, href: `/operacoes/${op.id}` },
      grave: dd,
      dias,
    });
  }
  // O mais parado primeiro.
  itens.sort((a, b) => b.dias - a.dias);

  if (semDono.qtd > 0) {
    const dias = semDono.maisAntigo ? diasDesde(semDono.maisAntigo, agora) : 0;
    itens.push({
      chave: 'sem-dono',
      tipo: 'sem-dono',
      titulo: `${semDono.qtd} ${semDono.qtd === 1 ? 'credor sem dono' : 'credores sem dono'}`,
      destaque: dias > 0 ? `há ${dias} ${dias === 1 ? 'dia' : 'dias'}` : undefined,
      detalhe:
        semDono.valor > 0
          ? `Somam ${reais(semDono.valor)} em processos · esperando alguém da equipe`
          : 'Esperando alguém da equipe',
      valor: null,
      acao: { texto: 'Distribuir', href: '/crm?dono=sem-dono' },
      grave: false,
      dias,
    });
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return itens.map(({ dias, ...i }) => i);
}

// ───────── O que mudou ─────────

export type EventoMudou = {
  quando: string;
  /** O que vem em negrito: quem fez (nome curto), o sistema, ou a etapa. */
  quem: string | null;
  texto: string;
  valor: number | null;
  /** 'pago' = verde, 'equipe' = preto, 'sistema' = cinza. */
  tom: 'pago' | 'equipe' | 'sistema';
  /** Quem mudou a etapa da operação ("por Fulano"). */
  extra?: string;
};

const horaSP = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
});

/** "hoje, 11:05" · "ontem, 18:10" · "12/12, 09:00". */
export function quandoCurto(iso: string, hoje: string): string {
  const d = new Date(iso);
  const dia = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  const hora = horaSP.format(d);
  if (dia === hoje) return `hoje, ${hora}`;
  if (dia === somarDias(hoje, -1)) return `ontem, ${hora}`;
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}, ${hora}`;
}

/** Primeiro nome, sem o cargo entre parênteses. */
export function primeiroNome(nome: string | null | undefined): string | null {
  const n = (nome ?? '')
    .replace(/\(.*\)/, '')
    .trim()
    .split(/\s+/)[0];
  return n || null;
}

export type AtividadeLida = {
  tipo: string;
  de: string | null;
  para: string | null;
  detalhe: string | null;
  created_at: string;
  autor: { nome: string | null } | null;
  lead: { nome: string | null; valor_proposta_indicativa: number | string | null } | null;
};

export type PassoOperacaoLido = PassoLido & {
  autorizado_por: { nome: string | null } | null;
  operacao: { cedente_nome: string | null; preco_proposto: number | string | null } | null;
};

export type ColetaLida = { terminado_em: string | null; novos: number | null };

const ORDEM_STATUS = new Map<string, number>(STATUS_LEAD.map((s, i) => [s.value, i]));

/**
 * A frase do credor que mudou de etapa no CRM; null = não aparece. "Ganho" fica
 * de fora: é a operação nascendo, e a linha "Nova operação" já conta isso.
 */
function fraseDoCredor(a: Pick<AtividadeLida, 'de' | 'para'>, credor: string): string | null {
  if (!a.para || a.para === 'ganho') return null;
  if (a.para === 'perdido') return `marcou ${credor} como perdido`;
  if (a.de === 'perdido')
    return a.para === 'novo'
      ? `trouxe ${credor} de volta para Novo`
      : `voltou a procurar ${credor}`;
  const recuou = (ORDEM_STATUS.get(a.para) ?? 0) < (ORDEM_STATUS.get(a.de ?? '') ?? 0);
  if (recuou) return `voltou ${credor} para ${labelStatus(a.para)}`;
  if (a.para === 'em_contato') return `fez o primeiro contato com ${credor}`;
  if (a.para === 'qualificado') return `qualificou ${credor}`;
  if (a.para === 'proposta_enviada') return `enviou proposta a ${credor}`;
  return null;
}

/** Avanço da operação: as mesmas palavras da caixa do período (caminho.ts). */
const FRASE_AVANCO: Record<string, { quem: string; liga: string; comPreco?: boolean }> = {
  aceite: { quem: 'Proposta enviada', liga: 'a', comPreco: true },
  due_diligence_juridica: { quem: 'Proposta aceita', liga: 'por', comPreco: true },
  due_diligence_fiscal: { quem: 'Aprovada no jurídico', liga: '·' },
  analise_investimento: { quem: 'Esperando a decisão da compra', liga: '·' },
  cartorio: { quem: 'Compra aprovada', liga: '·', comPreco: true },
  pagamento: { quem: 'Pronta pra pagar', liga: '·', comPreco: true },
  finalizada: { quem: 'Compra paga', liga: '·', comPreco: true },
};

const VOLTOU_PARA: Record<string, string> = {
  precificacao: 'Voltou para o preço',
  aceite: 'Voltou para a proposta',
  due_diligence_juridica: 'Voltou para o jurídico',
  due_diligence_fiscal: 'Voltou para as certidões',
  analise_investimento: 'Voltou para a decisão da compra',
  cartorio: 'Voltou para o cartório',
};

function fraseDaOperacao(p: Pick<Passo, 'de' | 'etapa'>): {
  quem: string;
  liga: string;
  comPreco?: boolean;
} {
  switch (movimentoDoPasso(p)) {
    case 'nova':
      return { quem: 'Nova operação', liga: 'de' };
    case 'cancelada':
      return { quem: 'Operação cancelada', liga: '·' };
    case 'reaberta':
      return { quem: 'Operação reaberta', liga: '·' };
    case 'voltou':
      return { quem: VOLTOU_PARA[p.etapa] ?? 'Operação voltou de etapa', liga: '·' };
    case 'avancou':
      return FRASE_AVANCO[p.etapa] ?? { quem: 'Operação andou', liga: '·' };
  }
}

/**
 * Linha do tempo do período, mais novo primeiro: credor mudou de etapa,
 * operação andou, gestão distribuiu, robô do Diário trouxe processos.
 * "Abriu" e dados de contato ficam de fora: é barulho pro dono.
 */
export function montarMudancas(
  atividades: readonly AtividadeLida[],
  passos: readonly Passo<PassoOperacaoLido>[],
  coletas: readonly ColetaLida[],
  limite = 8,
): EventoMudou[] {
  const eventos: EventoMudou[] = [];

  // Distribuições: uma linha por pessoa que distribuiu, por dia.
  const distrib = new Map<string, { quando: string; quem: string | null; qtd: number }>();

  for (const a of atividades) {
    const quem = primeiroNome(a.autor?.nome);
    if (a.tipo === 'etapa') {
      const texto = fraseDoCredor(a, a.lead?.nome?.trim() || 'um credor');
      if (!texto) continue;
      const v = Number(a.lead?.valor_proposta_indicativa) || 0;
      eventos.push({
        quando: a.created_at,
        quem: quem ?? 'Sistema',
        texto,
        valor: a.para === 'proposta_enviada' && v > 0 ? v : null,
        tom: quem ? 'equipe' : 'sistema',
      });
    } else if (a.tipo === 'recebeu' && a.detalhe === 'distribuido') {
      const chave = `${diaSP(a.created_at)}|${quem ?? ''}`;
      const d = distrib.get(chave);
      if (d) {
        d.qtd++;
        if (a.created_at > d.quando) d.quando = a.created_at;
      } else distrib.set(chave, { quando: a.created_at, quem, qtd: 1 });
    }
  }
  for (const d of distrib.values()) {
    eventos.push({
      quando: d.quando,
      quem: d.quem ?? 'Gestão',
      texto: `distribuiu ${d.qtd} ${d.qtd === 1 ? 'credor' : 'credores'} pras pastas`,
      valor: null,
      tom: 'equipe',
    });
  }

  for (const p of passos) {
    const credor = p.operacao?.cedente_nome?.trim() || 'credor sem nome';
    const frase = fraseDaOperacao(p);
    const por = primeiroNome(p.autorizado_por?.nome);
    eventos.push({
      quando: p.entrou_em,
      quem: frase.quem,
      texto: `${frase.liga} ${credor}`,
      valor: frase.comPreco ? Number(p.operacao?.preco_proposto) || null : null,
      tom: p.etapa === 'finalizada' ? 'pago' : 'equipe',
      extra: por ? `por ${por}` : undefined,
    });
  }

  // Robô: uma linha por noite (soma dos tribunais).
  const noites = new Map<string, { quando: string; novos: number }>();
  for (const c of coletas) {
    if (!c.terminado_em) continue;
    const dia = diaSP(c.terminado_em);
    const n = noites.get(dia) ?? { quando: c.terminado_em, novos: 0 };
    n.novos += c.novos ?? 0;
    if (c.terminado_em > n.quando) n.quando = c.terminado_em;
    noites.set(dia, n);
  }
  for (const n of noites.values()) {
    eventos.push({
      quando: n.quando,
      quem: 'Robô do Diário',
      texto:
        n.novos > 0
          ? `trouxe ${n.novos.toLocaleString('pt-BR')} ${n.novos === 1 ? 'processo novo' : 'processos novos'}`
          : 'rodou e não achou processo novo',
      valor: null,
      tom: 'sistema',
    });
  }

  return eventos.sort((a, b) => b.quando.localeCompare(a.quando)).slice(0, limite);
}
