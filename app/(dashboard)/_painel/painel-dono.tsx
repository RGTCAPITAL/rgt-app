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
import { buttonVariants } from '@/components/ui/button';
import { ComoFunciona, type TopicoAjuda } from '@/components/ui/como-funciona';
import { classeBotaoTopo } from '@/components/ui/section-hero';
import { CARTAO_VIVO, ICONE, TOPO, TEXTO, type Tom } from '@/components/ui/tons';
import { separarCargo } from '@/lib/crm/pastas';
import { fraseEsperando, type LinhaEquipe, type MedidaEquipe } from '@/lib/equipe/medidas';
import { iniciais } from '@/lib/equipe/nomes';
import { CAMINHO, type EtapaCaminho, type Placar } from '@/lib/painel/caminho';
import {
  PERIODOS,
  PRAZO_ETAPA,
  TITULO_MUDOU,
  TRILHO,
  labelPeriodo,
  passouDoPrazo,
  progresso,
  quandoCurto,
  reais,
  type EventoMudou,
  type ItemAtencao,
  type Periodo,
  type SituacaoPessoa,
} from '@/lib/painel/painel-dono';
import { META_DIARIA } from '@/lib/prospeccao/distribuir';
import { cn } from '@/lib/utils';

/**
 * Peças do painel do dono (maquete dashboard-1, aprovada em 16/12/2026;
 * limpeza visual de 22/12/2026: menos texto, letra maior, cartões soltos).
 * Cor só com significado: preto = ação, âmbar = atenção, vermelho = atraso,
 * verde = feito/pago, azul = link. O ícone dos números leva a cor da área
 * para onde o número leva (tons.ts).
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
        'mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-5 rounded-2xl px-6 py-6 text-white sm:px-8 sm:py-7',
        TOPO.inicio,
      )}
    >
      <div className="min-w-0">
        <div className="text-sm font-medium text-white first-letter:uppercase">
          {dataLonga.format(agora)}
        </div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          {saudacao(agora)}
          {primeiroNome ? `, ${primeiroNome}` : ''}.
        </h1>
        {/* Limpeza visual (22/12/2026): uma linha curta em branco cheio. A frase
            "A equipe já trabalhou X de Y credores hoje" virou o rótulo do fim. */}
        <p className="mt-1 text-base text-white">
          <span className="font-semibold">
            {pendencias === 0
              ? 'Nada pede sua decisão'
              : pendencias === 1
                ? '1 coisa pede sua decisão'
                : `${pendencias} coisas pedem sua decisão`}
          </span>
          {nasPastas > 0 && (
            <>
              {' · '}Equipe hoje:{' '}
              <span className="font-semibold tabular-nums">
                {num(trabalhados)} de {num(nasPastas)}
              </span>{' '}
              credores
            </>
          )}
        </p>
        <ComoFunciona sobreCor className="mt-3" topicos={TOPICOS_PAINEL} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <nav
          aria-label="Período"
          className="flex rounded-lg border border-white/15 bg-white/10 p-0.5 text-sm"
        >
          {PERIODOS.map((p) => {
            const ativo = p.value === periodo;
            return (
              <Link
                key={p.value}
                href={p.value === 'hoje' ? '/' : `/?periodo=${p.value}`}
                aria-current={ativo ? 'page' : undefined}
                className={cn(
                  'rounded-md px-3 py-2 transition-colors',
                  ativo
                    ? cn('bg-white font-semibold', TEXTO.inicio)
                    : 'text-white hover:bg-white/15',
                )}
              >
                {p.label}
              </Link>
            );
          })}
        </nav>
        <Link href="/operacoes/nova" className={classeBotaoTopo('inicio')}>
          <Plus className="size-4" />
          Nova operação
        </Link>
      </div>
    </section>
  );
}

/**
 * O "como funciona" da tela inteira, que antes ficava espalhado em frases
 * cinzas (período, critério do "Pede sua atenção", ordem da tabela, meta e
 * legenda do trilho). Abre só com clique.
 */
const TOPICOS_PAINEL: TopicoAjuda[] = [
  {
    titulo: 'Agora',
    texto:
      'O que está aberto neste momento, do Banco ao pagamento. Clique num número para abrir a lista. Esperando o credor é a proposta enviada e sem resposta. O valor ali e em Prontas pra pagar é o preço ao credor; em Operações abertas, o do precatório.',
  },
  {
    titulo: 'Hoje, 7 dias, 30 dias, Este mês',
    texto:
      'O período muda O que mudou e, na Equipe, os credores trabalhados. O resto é sempre o que está aberto agora.',
  },
  {
    titulo: 'Pede sua atenção',
    texto: `DD parada há mais de ${PRAZO_ETAPA.due_diligence_juridica} dias, proposta parada há mais de ${PRAZO_ETAPA.aceite} dias e credor sem dono. Some quando alguém resolve. Se o robô do Diário ficar mais de um dia sem rodar, o aviso aparece aqui também.`,
  },
  {
    titulo: 'Operações em andamento',
    texto: `As mais paradas aparecem primeiro. Dias em vermelho passaram do prazo. A barrinha mostra a etapa: ${TRILHO.map((e) => e.label).join(' · ')}. Aceite é a proposta com o credor; DD Jurídica, com o advogado; DD Fiscal, as certidões.`,
  },
  {
    titulo: 'Equipe',
    texto: `Estagiário: credores trabalhados, com meta de ${META_DIARIA} por dia útil. Gestão: vagas preenchidas nas pastas do próximo dia. Jurídico: operações esperando parecer. Gestão e jurídico mostram sempre o agora.`,
  },
  {
    titulo: 'O que mudou',
    texto:
      'Cada linha conta quem chegou naquela etapa no período. Uma proposta enviada ontem e aceita hoje aparece hoje só em Propostas aceitas. Ela conta como aceita quando vai para o jurídico. Se a operação volta de etapa, o que foi desfeito sai da conta, menos a proposta, que foi mesmo enviada. O valor é o preço ao credor, não o do precatório.',
  },
];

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
  /** Cor do ícone: a da área para onde o número leva (Banco, CRM, Operações). */
  tom: Tom;
};

export const ICONES_REGUA = {
  banco: Database,
  pastas: FolderOpen,
  conversa: MessageCircle,
  proposta: FileText,
  operacoes: Briefcase,
  pagar: Wallet,
};

/**
 * Seis cartões soltos, do Banco ao pagamento (estilo Direct Data): ícone na
 * bolinha colorida, número grande, rótulo curto e uma linha embaixo. A linha
 * de baixo nunca corta: valor em reais aparece sempre com centavos.
 * Só ficam em 6 colunas a partir de 1400px; abaixo disso, 3 por linha, para o
 * valor ter espaço.
 */
export function ReguaDoFluxo({ passos }: { passos: PassoRegua[] }) {
  return (
    <section>
      <Titulo>Agora</Titulo>
      <nav
        aria-label="Do Banco de processos ao pagamento"
        className="grid grid-cols-2 gap-4 min-[1400px]:grid-cols-6 sm:grid-cols-3"
      >
        {passos.map((p) => {
          const Icon = p.icon;
          return (
            <Link
              key={p.titulo}
              href={p.href}
              className={cn(
                'flex h-full flex-col rounded-xl border border-neutral-200 bg-white p-5 shadow-sm',
                CARTAO_VIVO,
              )}
            >
              <span
                className={cn(
                  'flex size-9 shrink-0 items-center justify-center rounded-full',
                  ICONE[p.tom],
                )}
              >
                <Icon className="size-4" />
              </span>
              <div
                className={cn(
                  'mt-4 text-3xl font-semibold tabular-nums',
                  p.valor ? 'text-neutral-950' : 'text-neutral-500',
                )}
              >
                {num(p.valor)}
              </div>
              <div className="mt-1 text-sm font-medium text-neutral-700">{p.titulo}</div>
              {p.sub && (
                <div
                  className={cn(
                    'mt-2 flex items-center gap-1.5 text-sm tabular-nums',
                    p.subTom === 'alerta'
                      ? 'font-medium text-amber-700'
                      : p.subTom === 'bom'
                        ? 'font-medium text-green-700'
                        : 'text-neutral-500',
                  )}
                >
                  {p.subTom === 'alerta' && (
                    <span className="size-1.5 shrink-0 rounded-full bg-amber-500" />
                  )}
                  {p.sub}
                </div>
              )}
            </Link>
          );
        })}
      </nav>
    </section>
  );
}

// ───────── Títulos das seções ─────────

function PilulaPeriodo({ periodo }: { periodo: Periodo }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full bg-[#4f46d8]/10 px-2.5 py-0.5 text-xs font-medium',
        TEXTO.inicio,
      )}
    >
      <CalendarRange className="size-3.5" />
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
  pilula?: React.ReactNode;
  direita?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-neutral-950">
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
      className="flex shrink-0 items-center gap-1 text-sm font-medium text-sky-700 hover:text-sky-800 hover:underline"
    >
      {children}
      <ArrowRight className="size-4" />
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
          itens.length > 0 && (
            <span className="rounded-md bg-amber-100 px-2 py-0.5 text-sm font-semibold text-amber-800 tabular-nums">
              {itens.length}
            </span>
          )
        }
      >
        Pede sua atenção
      </Titulo>
      <div className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white shadow-sm">
        {itens.length === 0 && (
          <div className="flex items-center gap-3 px-5 py-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-700">
              <CircleCheck className="size-4" />
            </span>
            <div className="text-base font-medium text-neutral-950">Nada pendente</div>
          </div>
        )}
        {itens.map((i) => {
          const Icon = ICONE_ATENCAO[i.tipo];
          return (
            <div key={i.chave} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
              <span
                className={cn(
                  'flex size-9 shrink-0 items-center justify-center rounded-full',
                  i.grave ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-700',
                )}
              >
                <Icon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-base font-medium text-neutral-950">
                  {i.titulo}
                  {i.destaque && (
                    <>
                      {' '}
                      <span className={i.grave ? 'text-red-700' : 'text-amber-700'}>
                        {i.destaque}
                      </span>
                    </>
                  )}
                </div>
                {/* Sem truncate: a linha de "credores sem dono" traz a soma em reais. */}
                <div className="mt-0.5 text-sm text-neutral-700 tabular-nums">{i.detalhe}</div>
              </div>
              {i.valor !== null && (
                <div className="text-right text-sm font-semibold whitespace-nowrap text-neutral-950 tabular-nums">
                  {reais(i.valor)}
                </div>
              )}
              <Link href={i.acao.href} className={buttonVariants({ variant: 'outline' })}>
                {i.acao.texto}
              </Link>
            </div>
          );
        })}
        {/* O robô só aparece aqui quando atrasa (a página só manda o rodapé nesse caso). */}
        {rodape && (
          <div
            className={cn(
              'flex items-center gap-2 rounded-b-xl px-5 py-3 text-sm',
              rodape.alerta ? 'bg-amber-50 font-medium text-amber-800' : 'text-neutral-700',
            )}
          >
            {rodape.alerta ? (
              <CircleAlert className="size-4 shrink-0 text-amber-600" />
            ) : (
              <CircleCheck className="size-4 shrink-0 text-green-600" />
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
  // Coluna de valor com 144px: a 14px, "R$ 12.345.678,90" não cabia em 128px.
  const colunas =
    'grid grid-cols-[minmax(0,1fr)_150px_64px_144px] gap-4 sm:grid-cols-[minmax(0,1fr)_170px_76px_144px]';
  return (
    <section className="mt-8">
      <Titulo direita={<LinkDiscreto href="/operacoes">Ver todas</LinkDiscreto>}>
        Operações em andamento
      </Titulo>
      {linhas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 bg-white p-6">
          <div className="text-base font-medium text-neutral-950">Nenhuma operação aberta</div>
          <p className="mt-1 text-sm text-neutral-700">
            Ela nasce no CRM: abra o credor qualificado e use{' '}
            <b className="font-semibold text-neutral-950">Virar operação</b>.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/crm" className={buttonVariants()}>
              Abrir CRM
            </Link>
            <Link href="/operacoes/nova" className={buttonVariants({ variant: 'outline' })}>
              Nova operação
            </Link>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
          <div className="min-w-[600px]">
            <div
              className={cn(
                colunas,
                'border-b border-neutral-200 bg-neutral-50/70 px-5 py-3 text-sm font-medium text-neutral-500',
              )}
            >
              <div>Credor</div>
              <div>Etapa</div>
              <div className="text-right">Na etapa</div>
              <div className="text-right">Valor</div>
            </div>
            <div className="divide-y divide-neutral-200 text-sm">
              {linhas.map((l) => {
                const atrasada = passouDoPrazo(l.etapa, l.dias);
                return (
                  <Link
                    key={l.id}
                    href={`/operacoes/${l.id}`}
                    className={cn(colunas, 'items-center px-5 py-3.5 hover:bg-neutral-50')}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-neutral-950">{l.credor}</div>
                      <div className="truncate text-sm text-neutral-500 tabular-nums">
                        {l.detalhe}
                      </div>
                    </div>
                    <div>
                      <Trilho etapa={l.etapa} atrasada={atrasada} />
                      <div className="mt-1.5 truncate text-sm text-neutral-700">{l.etapaLabel}</div>
                    </div>
                    <div
                      className={cn(
                        'text-right tabular-nums',
                        atrasada ? 'font-semibold text-red-700' : 'text-neutral-700',
                      )}
                    >
                      {textoDias(l.dias)}
                    </div>
                    <div className="text-right font-semibold whitespace-nowrap text-neutral-950 tabular-nums">
                      {reais(l.valor)}
                    </div>
                  </Link>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 bg-neutral-50/70 px-5 py-3 text-sm">
              <span className="text-neutral-500 tabular-nums">
                {total.qtd > linhas.length
                  ? `${num(linhas.length)} de ${num(total.qtd)} operações`
                  : null}
              </span>
              <span className="font-semibold text-neutral-950 tabular-nums">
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

const COR_SITUACAO: Record<SituacaoPessoa, string> = {
  trabalhando: 'bg-green-500',
  parada: 'bg-amber-500',
  'sem-movimento': 'bg-neutral-300',
};

/** "3 de 16 trabalhados", no canto direito da linha. */
function Contagem({
  n,
  de,
  unidade,
  apagada,
}: {
  n: number;
  de: number;
  unidade: string;
  apagada?: boolean;
}) {
  return (
    <span className="shrink-0 text-sm text-neutral-500 tabular-nums">
      <b className={cn('font-semibold', apagada ? 'text-neutral-500' : 'text-neutral-950')}>
        {num(n)}
      </b>{' '}
      de {num(de)} {unidade}
    </span>
  );
}

function Barra({ pct, parada }: { pct: number; parada?: boolean }) {
  return (
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100">
      {pct > 0 && (
        <div
          className={cn(
            'h-full rounded-full',
            // Verde quando bateu a meta; âmbar quando parou.
            pct >= 100 ? 'bg-green-600' : parada ? 'bg-amber-500' : 'bg-neutral-950',
          )}
          style={{ width: `${pct}%` }}
        />
      )}
    </div>
  );
}

/** O que vai embaixo do nome: muda com o trabalho de cada perfil (lib/equipe/medidas.ts). */
function DetalheMedida({ m }: { m: MedidaEquipe }) {
  if (m.tipo === 'vagas') {
    if (m.total === 0)
      return (
        <div className="mt-1 text-sm text-neutral-700">
          Nenhum estagiário ativo para receber credor
        </div>
      );
    return (
      <>
        <Barra pct={progresso(m.preenchidas, m.total)} />
        <div className="mt-1.5 text-sm text-neutral-500 tabular-nums">{m.pasta}</div>
      </>
    );
  }
  if (m.tipo === 'parecer') {
    return (
      <>
        <div
          className={cn(
            'mt-1 text-sm tabular-nums',
            m.qtd > 0 ? 'font-medium text-neutral-950' : 'text-neutral-700',
          )}
        >
          {fraseEsperando(m.qtd)}
        </div>
        {m.espera && (
          <div
            className={cn(
              'mt-0.5 text-sm tabular-nums',
              m.atrasada ? 'font-medium text-red-700' : 'text-neutral-500',
            )}
          >
            {m.espera}
          </div>
        )}
      </>
    );
  }
  if (m.naPasta === 0 && m.feitos === 0)
    return <div className="mt-1 text-sm text-neutral-500">Pasta vazia</div>;
  // Limpeza visual (22/12/2026): uma linha curta por pessoa. Mensagens,
  // etapas e quantos tem na pasta continuam em /equipe/[id].
  const linha =
    m.situacao === 'parada' && m.ultimoHoje
      ? `Parada desde ${m.ultimoHoje}`
      : m.situacao === 'trabalhando' && m.ultimoHoje
        ? `último às ${m.ultimoHoje}`
        : 'nada hoje ainda';
  return (
    <>
      <Barra pct={progresso(m.feitos, m.meta)} parada={m.situacao === 'parada'} />
      <div
        className={cn(
          'mt-1.5 truncate text-sm tabular-nums',
          m.situacao === 'parada' ? 'font-medium text-amber-700' : 'text-neutral-500',
        )}
      >
        {linha}
      </div>
    </>
  );
}

export function EquipeHoje({ pessoas, periodo }: { pessoas: LinhaEquipe[]; periodo: Periodo }) {
  return (
    <section>
      <Titulo pilula={<PilulaPeriodo periodo={periodo} />}>Equipe</Titulo>
      <div className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white shadow-sm">
        {pessoas.length === 0 && (
          <p className="px-5 py-4 text-sm text-neutral-700">Ninguém na equipe ainda.</p>
        )}
        {pessoas.map((p) => {
          const { nome } = separarCargo(p.nome);
          const m = p.medida;
          const vazia = m.tipo === 'credores' && m.naPasta === 0 && m.feitos === 0;
          return (
            <Link
              key={p.id}
              href={`/equipe/${p.id}`}
              className="flex items-center gap-3 px-5 py-3.5 hover:bg-neutral-50"
            >
              <span
                className={cn(
                  'relative flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                  vazia ? 'bg-neutral-100 text-neutral-500' : 'bg-neutral-200 text-neutral-700',
                )}
              >
                {iniciais(nome)}
                {/* A bolinha diz se mexeu em credor hoje: só para quem é medido por isso. */}
                {m.tipo === 'credores' && (
                  <span
                    className={cn(
                      'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-white',
                      COR_SITUACAO[m.situacao],
                    )}
                  />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div
                  // A contagem desce de linha em vez de cortar o nome.
                  className="flex flex-wrap items-baseline justify-between gap-x-2"
                >
                  <span
                    className={cn(
                      'truncate text-base font-medium',
                      vazia ? 'text-neutral-500' : 'text-neutral-950',
                    )}
                  >
                    {nome}
                  </span>
                  {m.tipo === 'credores' && (
                    <Contagem n={m.feitos} de={m.meta} unidade="trabalhados" apagada={vazia} />
                  )}
                  {m.tipo === 'vagas' && m.total > 0 && (
                    <Contagem n={m.preenchidas} de={m.total} unidade="vagas preenchidas" />
                  )}
                </div>
                <DetalheMedida m={m} />
                {p.tambemParecer && (
                  <div className="mt-1 text-sm text-neutral-700 tabular-nums">
                    {p.tambemParecer}
                  </div>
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

/** A cor do número: petróleo no CRM, violeta na operação, verde no pago. */
const TOM_CAMINHO: Record<EtapaCaminho, Tom> = {
  contatado: 'crm',
  enviada: 'crm',
  aceita: 'operacoes',
  juridico: 'operacoes',
  compra: 'operacoes',
  paga: 'verde',
};

/**
 * O caminho do credor no período: quantos chegaram em cada etapa e por quanto.
 * Uma linha por etapa, sem seta nem barra: não é funil (quem aceitou hoje pode
 * ter recebido a proposta na semana passada).
 */
function Caminho({ caminho }: { caminho: Record<EtapaCaminho, Placar> }) {
  return (
    <div className="mb-6 rounded-xl border border-neutral-200 bg-white shadow-sm">
      <div className="border-b border-neutral-200 px-5 py-2.5 text-right text-sm font-medium text-neutral-500">
        Preço ao credor
      </div>
      <ol className="divide-y divide-neutral-100">
        {CAMINHO.map(({ chave, nome }) => {
          const { qtd, valor } = caminho[chave];
          return (
            <li key={chave} className="flex items-center gap-3 px-5 py-2.5">
              <span
                className={cn(
                  'flex h-9 min-w-9 shrink-0 items-center justify-center rounded-full px-2 text-base font-semibold tabular-nums',
                  qtd ? ICONE[TOM_CAMINHO[chave]] : 'bg-neutral-100 text-neutral-500',
                )}
              >
                {num(qtd)}
              </span>
              <span
                className={cn(
                  'min-w-0 flex-1 text-sm font-medium',
                  qtd ? 'text-neutral-950' : 'text-neutral-500',
                )}
              >
                {nome}
              </span>
              {valor > 0 && (
                <span
                  className={cn(
                    'text-sm font-semibold whitespace-nowrap tabular-nums',
                    chave === 'paga' ? 'text-green-700' : 'text-neutral-950',
                  )}
                >
                  {reais(valor)}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function OQueMudou({
  periodo,
  caminho,
  eventos,
  hoje,
}: {
  periodo: Periodo;
  caminho: Record<EtapaCaminho, Placar>;
  eventos: EventoMudou[];
  hoje: string;
}) {
  return (
    <section>
      <Titulo>{TITULO_MUDOU[periodo]}</Titulo>
      <Caminho caminho={caminho} />
      {eventos.length === 0 ? (
        <p className="text-sm text-neutral-500">
          Nada andou {periodo === 'hoje' ? 'hoje' : 'no período'}
        </p>
      ) : (
        <>
          <h3 className="mb-3 text-sm font-semibold text-neutral-950">Mais recentes</h3>
          <ol className="relative space-y-4 pl-5 text-sm before:absolute before:top-1 before:bottom-1 before:left-[5px] before:w-px before:bg-neutral-200">
            {eventos.map((e, i) => (
              <li key={`${e.quando}-${i}`} className="relative">
                <span
                  className={cn(
                    'absolute top-1 -left-5 size-[11px] rounded-full border-2 border-white ring-1',
                    PONTO[e.tom],
                  )}
                />
                <div className="text-neutral-800">
                  {e.quem && <b className="font-semibold text-neutral-950">{e.quem}</b>} {e.texto}
                  {e.valor !== null && e.valor > 0 && (
                    <>
                      {' · '}
                      <span className="font-medium whitespace-nowrap tabular-nums">
                        {reais(e.valor)}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-0.5 text-xs text-neutral-500">
                  {quandoCurto(e.quando, hoje)}
                  {e.extra ? ` · ${e.extra}` : ''}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
