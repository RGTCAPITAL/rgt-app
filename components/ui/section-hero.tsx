import Link from 'next/link';
import { ArrowLeft, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CARTAO_VIVO, ICONE, TEXTO, TOPO, type Tom } from './tons';

/**
 * Faixa colorida no topo da página, uma cor por área (como na Lajedo):
 * Dashboard azul, Operações verde, CRM índigo, Banco céu, Tarefas violeta,
 * administração ardósia. As cores moram em `tons.ts`.
 */
export function SectionHero({
  title,
  subtitle,
  tom,
  action,
  kicker,
  voltarHref,
  children,
  lado,
}: {
  title: string;
  subtitle?: string;
  tom: Tom;
  action?: React.ReactNode;
  /** Linha pequena acima do título (ex.: quem vê a página). */
  kicker?: React.ReactNode;
  /** Seta de voltar à esquerda do título (subpáginas, ex.: Trazer processos). */
  voltarHref?: string;
  /** Conteúdo extra embaixo da frase (ex.: a faixa "Noite de…" do Banco). */
  children?: React.ReactNode;
  /** Bloco entre o texto e a ação (ex.: o cartão "Pastas de amanhã"). */
  lado?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl px-6 py-6 text-white sm:px-8 sm:py-7',
        // Com bloco do lado, o texto, o bloco e a ação ficam alinhados pelo topo.
        lado && 'items-start xl:flex-nowrap',
        TOPO[tom],
      )}
    >
      {/* Com conteúdo embaixo (ex.: pastas do CRM), o texto ocupa a largura que
          sobra e a ação fica à direita, em vez de descer de linha. */}
      <div
        className={cn(
          'flex min-w-0 items-center gap-4',
          (lado || children) && 'flex-1',
          // Sem largura mínima o título encolhia até sumir atrás do bloco do
          // lado; com ela, em janela estreita o bloco desce de linha.
          lado && 'basis-72',
        )}
      >
        {voltarHref && (
          <Link
            href={voltarHref}
            aria-label="Voltar"
            className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/15 transition hover:bg-white/25"
          >
            <ArrowLeft className="size-5" />
          </Link>
        )}
        <div className={cn('min-w-0', children && 'flex-1')}>
          {kicker && <div className="mb-1 text-sm font-medium text-white">{kicker}</div>}
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          {/* Branco cheio: o branco transparente (75–85%) ficava abaixo do mínimo de
              leitura sobre o petróleo do CRM e o verde de Conversas (22/12/2026).
              Frase curta, de até 8 palavras: o que fazer aqui. */}
          {subtitle && <p className="mt-1 text-base text-white">{subtitle}</p>}
          {children && <div className="mt-4">{children}</div>}
        </div>
      </div>
      {lado && <div className="w-full shrink-0 sm:w-auto">{lado}</div>}
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Botão branco dentro da faixa do topo, com o texto na cor da área. */
export function classeBotaoTopo(tom: Tom): string {
  return cn(
    'inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold shadow-sm transition hover:bg-white/90 active:scale-[0.97]',
    TEXTO[tom],
  );
}

/**
 * Número de resumo: ícone na bolinha colorida, valor grande, rótulo e uma
 * linha embaixo (padrão do Início desde 22/12/2026). O valor sai como veio:
 * nada de arredondar ("R$ 4.175.615,85", não "R$ 4,2 mi").
 */
export function KpiTile({
  label,
  value,
  sub,
  subAlerta,
  icon: Icon,
  tom = 'ardosia',
  href,
}: {
  label: string;
  value: string;
  sub?: string;
  /** Linha de baixo em âmbar: tem coisa esperando alguém. */
  subAlerta?: boolean;
  icon: LucideIcon | React.ComponentType<{ className?: string }>;
  tom?: Tom;
  href?: string;
}) {
  // Mesmo cartão dos números do Início (limpeza visual, 22/12/2026): ícone na
  // bolinha colorida em cima, número grande, rótulo escuro embaixo.
  const inner = (
    <div
      className={cn(
        'flex h-full flex-col rounded-xl border border-neutral-200 bg-white p-5 shadow-sm',
        href && CARTAO_VIVO,
      )}
    >
      <span
        className={cn('flex size-9 shrink-0 items-center justify-center rounded-full', ICONE[tom])}
      >
        <Icon className="size-4" />
      </span>
      {/* Em reais com centavos ("R$ 4.175.615,85") o valor é longo: a fonte
          desce um tamanho em vez de quebrar a linha. */}
      <div
        className={cn(
          'mt-4 font-semibold whitespace-nowrap text-neutral-950 tabular-nums',
          value.length > 14 ? 'text-2xl' : 'text-3xl',
        )}
      >
        {value}
      </div>
      <div className="mt-1 text-sm font-medium text-neutral-700">{label}</div>
      {sub && (
        <div
          className={cn(
            'mt-2 flex items-center gap-1.5 text-sm tabular-nums',
            subAlerta ? 'font-medium text-amber-700' : 'text-neutral-500',
          )}
        >
          {subAlerta && <span className="size-1.5 shrink-0 rounded-full bg-amber-500" />}
          {sub}
        </div>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block h-full">
        {inner}
      </Link>
    );
  }
  return inner;
}
