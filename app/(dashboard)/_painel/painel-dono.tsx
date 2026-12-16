import Link from 'next/link';
import {
  ArrowRight,
  Briefcase,
  CalendarRange,
  CircleCheck,
  CircleAlert,
  Database,
  FileText,
  FolderOpen,
  Hourglass,
  Inbox,
  MessageCircle,
  Plus,
  Scale,
  Wallet,
} from 'lucide-react';
import { TOPO, TEXTO } from '@/components/ui/tons';
import { separarCargo } from '@/lib/crm/pastas';
import {
  PERIODOS,
  TRILHO,
  labelPeriodo,
  passouDoPrazo,
  progresso,
  quandoCurto,
  reais,
  type EventoMudou,
  type ItemAtencao,
  type Periodo,
  type Placar,
  type SituacaoPessoa,
} from '@/lib/painel/painel-dono';
import { cn } from '@/lib/utils';

/**
 * Peças do painel do dono (maquete dashboard-1, aprovada em 16/12/2026).
 * Fora do hero tudo é neutro: preto = ação, âmbar = atenção, vermelho =
 * atraso, verde = feito/pago.
 */

function num(n: number): string {
  return n.toLocaleString('pt-BR');
}

// ───────── Hero ─────────

const dataLonga = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const horaDoDia = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: 'numeric',
  hour12: false,
});

function saudacao(agora: Date): string {
  const h = Number(horaDoDia.format(agora));
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function HeroInicio({
  primeiroNome,
  agora,
  pendencias,
  trabalhados,
  nasPastas,
  periodo,
}: {
  primeiroNome: string | null;
  agora: Date;
  pendencias: number;
  /** Credores diferentes que a equipe trabalhou hoje. */
  trabalhados: number;
  /** Credores ativos que têm dono. */
  nasPastas: number;
  periodo: Periodo;
}) {
  return (
    <section
      className={cn(
        'mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 rounded-2xl px-6 py-5 text-white sm:px-7',
        TOPO.inicio,
      )}
    >
      <div className="min-w-0">
        <div className="text-xs font-medium tracking-[0.08em] text-white/75 uppercase">
          {dataLonga.format(agora)}
        </div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-[26px]">
          {saudacao(agora)}
          {primeiroNome ? `, ${primeiroNome}` : ''}.
        </h1>
        <p className="mt-1 text-sm text-white/75">
          <span className="font-semibold text-white">
            {pendencias === 0
              ? 'Nada pede sua decisão agora.'
              : pendencias === 1
                ? '1 coisa pede sua decisão.'
                : `${pendencias} coisas pedem sua decisão.`}
          </span>
          {nasPastas > 0 && (
            <>
              {' '}
              A equipe já trabalhou{' '}
              <span className="font-semibold text-white tabular-nums">
                {num(trabalhados)} de {num(nasPastas)}
              </span>{' '}
              credores hoje.
            </>
          )}
        </p>
      </div>
      <div className="flex flex-col items-start gap-2 lg:items-end">
        <div className="flex flex-wrap items-center gap-2">
          <nav
            aria-label="Período"
            className="flex rounded-lg border border-white/15 bg-white/10 p-0.5 text-[12.5px]"
          >
            {PERIODOS.map((p) => {
              const ativo = p.value === periodo;
              return (
                <Link
                  key={p.value}
                  href={p.value === 'hoje' ? '/' : `/?periodo=${p.value}`}
                  aria-current={ativo ? 'page' : undefined}
                  className={cn(
                    'rounded-md px-3 py-1.5 transition-colors',
                    ativo
                      ? cn('bg-white font-semibold', TEXTO.inicio)
                      : 'text-white/75 hover:text-white',
                  )}
                >
                  {p.label}
                </Link>
              );
            })}
          </nav>
          <Link
            href="/operacoes/nova"
            className={cn(
              'flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-[13px] font-semibold shadow-sm transition hover:bg-white/90',
              TEXTO.inicio,
            )}
          >
            <Plus className="size-3.5" />
            Nova operação
          </Link>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-white/75">
          <CalendarRange className="size-3 shrink-0" />
          <span>
            O período muda <b className="font-semibold text-white">Equipe</b> e{' '}
            <b className="font-semibold text-white">O que mudou</b>. O que está aberto agora não
            muda.
          </span>
        </div>
      </div>
    </section>
  );
}

// ───────── Régua do Banco ao pagamento ─────────

type LucideIcon = React.ComponentType<{ className?: string }>;

export type PassoRegua = {
  titulo: string;
  valor: number;
  sub: string;
  /** Linha de baixo em âmbar (tem coisa esperando) ou verde (entrou coisa nova). */
  subTom?: 'alerta' | 'bom';
  href: string;
  icon: LucideIcon;
};

export const ICONES_REGUA = {
  banco: Database,
  pastas: FolderOpen,
  conversa: MessageCircle,
  proposta: FileText,
  operacoes: Briefcase,
  pagar: Wallet,
};

export function ReguaDoFluxo({ passos }: { passos: PassoRegua[] }) {
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
        <PilulaAgora />o que está aberto neste momento · não depende do período · cada número abre a
        lista
      </div>
      <nav
        aria-label="Do Banco de processos ao pagamento"
        className="grid grid-cols-2 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm sm:grid-cols-3 lg:grid-cols-6"
      >
        {passos.map((p, i) => {
          const Icon = p.icon;
          return (
            <Link
              key={p.titulo}
              href={p.href}
              className={cn(
                'border-neutral-200 px-5 py-4 transition-colors hover:bg-neutral-50',
                // Divisórias que funcionam em 2, 3 e 6 colunas.
                'border-b lg:border-b-0',
                i % 2 === 0 && 'border-r sm:border-r-0',
                i % 3 !== 2 && 'sm:border-r',
                i < passos.length - 1 && 'lg:border-r',
                i === passos.length - 1 && 'bg-neutral-50/60',
              )}
            >
              <div className="flex items-center gap-1.5 text-xs text-neutral-500">
                <Icon className="size-3 shrink-0" />
                <span className="truncate">{p.titulo}</span>
              </div>
              <div
                className={cn(
                  'mt-1.5 text-[22px] font-semibold tabular-nums',
                  p.valor ? 'text-neutral-950' : 'text-neutral-400',
                )}
              >
                {num(p.valor)}
              </div>
              <div
                className={cn(
                  'mt-0.5 flex items-center gap-1 truncate text-xs tabular-nums',
                  p.subTom === 'alerta'
                    ? 'font-medium text-amber-700'
                    : p.subTom === 'bom'
                      ? 'text-green-700'
                      : 'text-neutral-500',
                )}
              >
                {p.subTom === 'alerta' && (
                  <span className="size-1.5 shrink-0 rounded-full bg-amber-500" />
                )}
                {p.sub}
              </div>
            </Link>
          );
        })}
      </nav>
    </>
  );
}

// ───────── Títulos das seções ─────────

function PilulaAgora() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-600 ring-1 ring-neutral-200">
      <span className="size-1.5 rounded-full bg-green-500" />
      agora
    </span>
  );
}

function PilulaPeriodo({ periodo }: { periodo: Periodo }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full bg-[#4f46d8]/10 px-2 py-0.5 text-[11px] font-medium',
        TEXTO.inicio,
      )}
    >
      <CalendarRange className="size-3" />
      {labelPeriodo(periodo)}
    </span>
  );
}

function Titulo({
  children,
  pilula,
  direita,
}: {
  children: React.ReactNode;
  pilula: React.ReactNode;
  direita?: React.ReactNode;
}) {
  return (
    <div className="mb-2.5 flex items-baseline justify-between gap-3">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-neutral-950">
        {children}
        {pilula}
      </h2>
      {direita}
    </div>
  );
}

function LinkDiscreto({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-neutral-500 hover:text-neutral-950"
    >
      {children}
      <ArrowRight className="size-3" />
    </Link>
  );
}

// ───────── Pede sua atenção ─────────

const ICONE_ATENCAO: Record<ItemAtencao['tipo'], LucideIcon> = {
  dd: Scale,
  aceite: Hourglass,
  'sem-dono': Inbox,
};

export function PedeAtencao({
  itens,
  rodape,
}: {
  itens: ItemAtencao[];
  /** Linha do robô/sistema no pé do cartão; `alerta` pinta de âmbar. */
  rodape: { texto: string; alerta: boolean } | null;
}) {
  return (
    <section>
      <Titulo
        pilula={
          <>
            {itens.length > 0 && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 tabular-nums">
                {itens.length}
              </span>
            )}
            <PilulaAgora />
          </>
        }
        direita={<span className="text-xs text-neutral-400">Some daqui quando alguém resolve</span>}
      >
        Pede sua atenção
      </Titulo>
      <div className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white shadow-sm">
        {itens.length === 0 && (
          <div className="flex items-center gap-3 px-4 py-4">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-green-50 text-green-700 ring-1 ring-green-100">
              <CircleCheck className="size-3.5" />
            </span>
            <div>
              <div className="text-[13.5px] font-medium text-neutral-950">
                Nada pendente — tudo em dia
              </div>
              <div className="text-[12.5px] text-neutral-500">
                Aparece aqui DD parada há mais de 14 dias, aceite sem resposta há mais de 7 e credor
                sem dono.
              </div>
            </div>
          </div>
        )}
        {itens.map((i) => {
          const Icon = ICONE_ATENCAO[i.tipo];
          return (
            <div key={i.chave} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
              <span
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-lg ring-1',
                  i.grave
                    ? 'bg-red-50 text-red-600 ring-red-100'
                    : 'bg-amber-50 text-amber-700 ring-amber-200',
                )}
              >
                <Icon className="size-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-medium text-neutral-950">
                  {i.titulo}
                  {i.destaque && (
                    <>
                      {' '}
                      <span className={i.grave ? 'text-red-600' : 'text-amber-700'}>
                        {i.destaque}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-0.5 truncate text-[12.5px] text-neutral-500 tabular-nums">
                  {i.detalhe}
                </div>
              </div>
              {i.valor !== null && (
                <div className="text-right text-[13px] font-medium whitespace-nowrap text-neutral-950 tabular-nums">
                  {reais(i.valor)}
                </div>
              )}
              <Link
                href={i.acao.href}
                className="flex h-8 items-center rounded-md border border-neutral-200 bg-white px-3 text-[12.5px] font-medium whitespace-nowrap text-neutral-950 hover:bg-neutral-50"
              >
                {i.acao.texto}
              </Link>
            </div>
          );
        })}
        {rodape && (
          <div
            className={cn(
              'flex items-center gap-2 px-4 py-2.5 text-xs',
              rodape.alerta ? 'text-amber-800' : 'text-neutral-500',
            )}
          >
            {rodape.alerta ? (
              <CircleAlert className="size-3.5 shrink-0 text-amber-600" />
            ) : (
              <CircleCheck className="size-3.5 shrink-0 text-green-600" />
            )}
            {rodape.texto}
          </div>
        )}
      </div>
    </section>
  );
}

// ───────── Operações em andamento ─────────

export type LinhaOpTabela = {
  id: string;
  credor: string;
  detalhe: string;
  etapa: string;
  etapaLabel: string;
  dias: number;
  valor: number;
};

function Trilho({ etapa, atrasada }: { etapa: string; atrasada: boolean }) {
  const atual = TRILHO.findIndex((e) => e.value === etapa);
  return (
    <div className="flex gap-0.5" aria-hidden>
      {TRILHO.map((e, i) => (
        <span
          key={e.value}
          className={cn(
            'h-1.5 flex-1 rounded-full',
            i < atual
              ? 'bg-neutral-950'
              : i === atual
                ? atrasada
                  ? 'bg-red-500'
                  : 'bg-neutral-950'
                : 'bg-neutral-200',
          )}
        />
      ))}
    </div>
  );
}

function textoDias(d: number): string {
  if (d === 0) return 'hoje';
  return d === 1 ? '1 dia' : `${d} dias`;
}

export function OperacoesAndamento({
  linhas,
  total,
}: {
  linhas: LinhaOpTabela[];
  total: { qtd: number; valor: number };
}) {
  const colunas =
    'grid grid-cols-[minmax(0,1fr)_150px_64px_128px] gap-4 sm:grid-cols-[minmax(0,1fr)_170px_76px_128px]';
  return (
    <section className="mt-7">
      <Titulo
        pilula={<PilulaAgora />}
        direita={<LinkDiscreto href="/operacoes">Ver todas</LinkDiscreto>}
      >
        Operações em andamento
      </Titulo>
      {linhas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 bg-white px-5 py-6">
          <div className="text-[13.5px] font-medium text-neutral-950">Nenhuma operação aberta</div>
          <p className="mt-1 max-w-prose text-[12.5px] text-neutral-500">
            Uma operação nasce quando o credor aceita a proposta: no CRM, abra o credor e use{' '}
            <b className="font-medium text-neutral-700">Virar operação</b>. Ela passa por{' '}
            {TRILHO.map((e) => e.label).join(' · ')} e aparece aqui com os dias em cada etapa.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              href="/crm"
              className="flex h-8 items-center rounded-md bg-neutral-950 px-3 text-[12.5px] font-medium text-white hover:bg-neutral-800"
            >
              Abrir CRM
            </Link>
            <Link
              href="/operacoes/nova"
              className="flex h-8 items-center rounded-md border border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-950 hover:bg-neutral-50"
            >
              Nova operação
            </Link>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
          <div className="min-w-[560px]">
            <div
              className={cn(
                colunas,
                'border-b border-neutral-200 bg-neutral-50/70 px-4 py-2 text-[11.5px] font-medium text-neutral-500',
              )}
            >
              <div>Credor</div>
              <div>Etapa</div>
              <div className="text-right">Na etapa</div>
              <div className="text-right">Valor</div>
            </div>
            <div className="divide-y divide-neutral-200 text-[13px]">
              {linhas.map((l) => {
                const atrasada = passouDoPrazo(l.etapa, l.dias);
                return (
                  <Link
                    key={l.id}
                    href={`/operacoes/${l.id}`}
                    className={cn(colunas, 'items-center px-4 py-2.5 hover:bg-neutral-50')}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-neutral-950">{l.credor}</div>
                      <div className="truncate text-xs text-neutral-500 tabular-nums">
                        {l.detalhe}
                      </div>
                    </div>
                    <div>
                      <Trilho etapa={l.etapa} atrasada={atrasada} />
                      <div className="mt-1 truncate text-[11.5px] text-neutral-600">
                        {l.etapaLabel}
                      </div>
                    </div>
                    <div
                      className={cn(
                        'text-right tabular-nums',
                        atrasada ? 'font-medium text-red-600' : 'text-neutral-600',
                      )}
                    >
                      {textoDias(l.dias)}
                    </div>
                    <div className="text-right font-medium whitespace-nowrap text-neutral-950 tabular-nums">
                      {reais(l.valor)}
                    </div>
                  </Link>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 bg-neutral-50/70 px-4 py-2 text-xs text-neutral-500">
              <span>
                {total.qtd > linhas.length
                  ? `Mostrando ${num(linhas.length)} de ${num(total.qtd)} · as mais paradas primeiro`
                  : `Trilho: ${TRILHO.map((e) => e.label).join(' · ')}`}
              </span>
              <span className="font-medium text-neutral-950 tabular-nums">
                Total {reais(total.valor)}
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// ───────── Equipe ─────────

export type LinhaEquipe = {
  id: string;
  nome: string;
  /** Credores ativos na pasta agora. */
  naPasta: number;
  feitos: number;
  meta: number;
  mensagens: number;
  etapas: number;
  situacao: SituacaoPessoa;
  /** Último movimento de hoje, "14:40". */
  ultimoHoje: string | null;
};

function iniciais(nome: string): string {
  const p = nome.split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?';
}

const COR_SITUACAO: Record<SituacaoPessoa, string> = {
  trabalhando: 'bg-green-500',
  parada: 'bg-amber-500',
  'sem-movimento': 'bg-neutral-300',
};

export function EquipeHoje({ pessoas, periodo }: { pessoas: LinhaEquipe[]; periodo: Periodo }) {
  return (
    <section>
      <Titulo
        pilula={<PilulaPeriodo periodo={periodo} />}
        direita={
          <span className="text-xs text-neutral-400">
            credores trabalhados · meta 16 por dia útil
          </span>
        }
      >
        Equipe
      </Titulo>
      <div className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white shadow-sm">
        {pessoas.length === 0 && (
          <p className="px-4 py-4 text-[12.5px] text-neutral-500">
            Ninguém na equipe recebe credores ainda.
          </p>
        )}
        {pessoas.map((p) => {
          const { nome } = separarCargo(p.nome);
          const vazia = p.naPasta === 0 && p.feitos === 0;
          const pct = progresso(p.feitos, p.meta);
          const partes = [
            p.mensagens ? `${num(p.mensagens)} ${p.mensagens === 1 ? 'msg' : 'msgs'}` : null,
            p.etapas ? `${num(p.etapas)} ${p.etapas === 1 ? 'etapa' : 'etapas'}` : null,
            `${num(p.naPasta)} na pasta`,
          ].filter(Boolean);
          return (
            <Link
              key={p.id}
              href={`/equipe/${p.id}`}
              className="flex items-center gap-3 px-4 py-3 hover:bg-neutral-50"
            >
              <span
                className={cn(
                  'relative flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
                  vazia ? 'bg-neutral-100 text-neutral-400' : 'bg-neutral-200 text-neutral-700',
                )}
              >
                {iniciais(nome)}
                <span
                  className={cn(
                    'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-white',
                    COR_SITUACAO[p.situacao],
                  )}
                />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className={cn(
                      'truncate text-[13px] font-medium',
                      vazia ? 'text-neutral-500' : 'text-neutral-950',
                    )}
                  >
                    {nome}
                  </span>
                  <span className="shrink-0 text-xs text-neutral-500 tabular-nums">
                    <b
                      className={cn(
                        'font-semibold',
                        vazia ? 'text-neutral-400' : 'text-neutral-950',
                      )}
                    >
                      {num(p.feitos)}
                    </b>{' '}
                    de {num(p.meta)}
                  </span>
                </div>
                {vazia ? (
                  <div className="mt-1 text-[11.5px] text-neutral-400">
                    Pasta vazia · mande credores pelo Banco de processos
                  </div>
                ) : (
                  <>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-neutral-100">
                      {pct > 0 && (
                        <div
                          className={cn(
                            'h-full rounded-full',
                            p.situacao === 'parada' ? 'bg-amber-500' : 'bg-neutral-950',
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      )}
                    </div>
                    <div
                      className={cn(
                        'mt-1.5 truncate text-[11.5px] tabular-nums',
                        p.situacao === 'parada' ? 'font-medium text-amber-700' : 'text-neutral-500',
                      )}
                    >
                      {p.situacao === 'parada' && p.ultimoHoje
                        ? `Parada desde ${p.ultimoHoje} · ${partes.join(' · ')}`
                        : p.situacao === 'trabalhando' && p.ultimoHoje
                          ? `${partes.join(' · ')} · último às ${p.ultimoHoje}`
                          : `${partes.join(' · ')} · nada hoje ainda`}
                    </div>
                  </>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

// ───────── O que mudou ─────────

const PONTO: Record<EventoMudou['tom'], string> = {
  pago: 'bg-green-500 ring-green-200',
  equipe: 'bg-neutral-950 ring-neutral-300',
  sistema: 'bg-neutral-300 ring-neutral-200',
};

export function OQueMudou({
  periodo,
  placar,
  eventos,
  hoje,
}: {
  periodo: Periodo;
  placar: { ganhos: Placar; pagas: Placar; propostas: Placar };
  eventos: EventoMudou[];
  hoje: string;
}) {
  const cartoes = [
    { titulo: 'Credores ganhos', p: placar.ganhos, verde: false },
    { titulo: 'Operações pagas', p: placar.pagas, verde: true },
    { titulo: 'Propostas enviadas', p: placar.propostas, verde: false },
  ];
  return (
    <section>
      <Titulo pilula={<PilulaPeriodo periodo={periodo} />}>O que mudou</Titulo>
      <div className="mb-4 grid grid-cols-3 divide-x divide-neutral-200 rounded-xl border border-neutral-200 bg-white shadow-sm">
        {cartoes.map((c) => (
          <div key={c.titulo} className="min-w-0 px-4 py-2.5">
            <div className="truncate text-[11.5px] text-neutral-500">{c.titulo}</div>
            <div
              className={cn(
                'mt-0.5 text-[15px] font-semibold tabular-nums',
                c.p.qtd ? 'text-neutral-950' : 'text-neutral-400',
              )}
            >
              {num(c.p.qtd)}
            </div>
            <div
              className={cn(
                'truncate text-[11.5px] tabular-nums',
                c.verde && c.p.valor > 0 ? 'text-green-700' : 'text-neutral-500',
              )}
            >
              {reais(c.p.valor)}
            </div>
          </div>
        ))}
      </div>
      {eventos.length === 0 ? (
        <p className="text-[12.5px] text-neutral-500">
          Nada andou {periodo === 'hoje' ? 'hoje' : 'no período'}: nenhum credor mudou de etapa,
          nenhuma operação andou e o robô do Diário não trouxe processo.
        </p>
      ) : (
        <ol className="relative space-y-3.5 pl-5 text-[12.5px] before:absolute before:top-1 before:bottom-1 before:left-[5px] before:w-px before:bg-neutral-200">
          {eventos.map((e, i) => (
            <li key={`${e.quando}-${i}`} className="relative">
              <span
                className={cn(
                  'absolute top-1 -left-5 size-[11px] rounded-full border-2 border-white ring-1',
                  PONTO[e.tom],
                )}
              />
              <div className="text-neutral-700">
                {e.quem && <b className="font-medium text-neutral-950">{e.quem}</b>} {e.texto}
                {e.valor !== null && e.valor > 0 && (
                  <>
                    {' · '}
                    <span className="tabular-nums">{reais(e.valor)}</span>
                  </>
                )}
              </div>
              <div className="text-[11.5px] text-neutral-400">
                {quandoCurto(e.quando, hoje)}
                {e.extra ? ` · ${e.extra}` : ''}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
