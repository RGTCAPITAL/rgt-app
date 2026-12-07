import Link from 'next/link';
import { Inbox, Sparkles, Users } from 'lucide-react';
import {
  credores,
  fraseResumoDia,
  separarCargo,
  type ContagemPasta,
  type Pasta,
  type ResumoDia,
} from '@/lib/crm/pastas';
import { CARTAO_VIVO } from '@/components/ui/tons';
import { cn } from '@/lib/utils';

/**
 * Visão do Renato e da gestão: "Todos" + um cartão por funcionário. Clicar
 * mostra a pasta daquela pessoa (o mesmo filtro ?dono= que o CRM já tinha).
 */
export function PastasFuncionarios({
  pastas,
  resumoHoje,
  selecionada,
  origem,
}: {
  pastas: Pasta[];
  /** id do usuário → o que fez hoje. */
  resumoHoje: Record<string, ResumoDia>;
  selecionada: string;
  origem?: string;
}) {
  function href(chave: string) {
    const q = new URLSearchParams();
    if (chave !== 'todos') q.set('dono', chave);
    if (origem) q.set('origem', origem);
    const s = q.toString();
    return s ? `/crm?${s}` : '/crm';
  }

  return (
    <nav aria-label="Pastas por funcionário" className="mb-4">
      <div className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wide text-neutral-500 uppercase">
        <Users className="size-3.5" />
        Pastas
      </div>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {pastas.map((p) => (
          <CartaoPasta
            key={p.chave}
            pasta={p}
            resumoHoje={resumoHoje[p.chave]}
            href={href(p.chave)}
            ativa={p.chave === selecionada}
            className="w-44 shrink-0"
          />
        ))}
      </div>
    </nav>
  );
}

/**
 * Cart\u00e3o de uma pasta: nome, credores ativos, etapas e o que fez hoje. Usado
 * na fileira do CRM e no "Equipe hoje" da tela inicial.
 */
export function CartaoPasta({
  pasta: p,
  resumoHoje,
  href,
  ativa = false,
  className,
}: {
  pasta: Pasta;
  resumoHoje: ResumoDia | undefined;
  href: string;
  ativa?: boolean;
  className?: string;
}) {
  const especial = p.chave === 'todos' || p.chave === 'sem-dono';
  return (
    <Link
      href={href}
      aria-current={ativa ? 'page' : undefined}
      className={cn(
        'flex flex-col gap-2 rounded-xl border bg-white p-3 shadow-sm',
        CARTAO_VIVO,
        ativa ? 'border-sky-600 ring-2 ring-sky-600/20 hover:border-sky-600' : 'border-neutral-200',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0" title={p.nome}>
          <span
            className={cn(
              'block truncate text-sm font-semibold',
              ativa ? 'text-sky-800' : 'text-neutral-900',
              especial && !ativa && 'text-neutral-600',
            )}
          >
            {p.chave === 'sem-dono' && <Inbox className="mr-1 inline size-3.5" />}
            {separarCargo(p.nome).nome}
          </span>
          <span className="block truncate text-[11px] text-neutral-500">
            {separarCargo(p.nome).cargo ??
              (p.chave === 'todos'
                ? 'toda a equipe'
                : p.chave === 'sem-dono'
                  ? 'pra distribuir'
                  : '\u00a0')}
          </span>
        </span>
        <span className="text-lg font-bold text-neutral-900 tabular-nums">{p.ativos}</span>
      </div>
      <Numeros c={p} />
      {!especial && <Hoje r={resumoHoje} />}
    </Link>
  );
}

/** "Hoje: abriu 12 · 5 msgs / último às 15:42": se a pessoa trabalhou hoje. */
function Hoje({ r }: { r: ResumoDia | undefined }) {
  const { feito, ultimo } = fraseResumoDia(r);
  const parado = feito === 'nada ainda';
  return (
    <div className="border-t border-neutral-100 pt-1.5 text-[11px] leading-tight">
      <div className={cn('truncate', parado ? 'text-neutral-400' : 'text-neutral-700')}>
        <span className="font-medium">Hoje:</span> {feito}
      </div>
      {ultimo && <div className="text-neutral-500">{ultimo}</div>}
    </div>
  );
}

function Numeros({ c }: { c: ContagemPasta }) {
  return (
    <div className="flex flex-wrap gap-1 text-[11px] leading-none font-medium">
      <span
        className={cn(
          'rounded-full px-1.5 py-1',
          c.novos > 0 ? 'bg-sky-100 text-sky-800' : 'bg-neutral-100 text-neutral-500',
        )}
      >
        {c.novos} {c.novos === 1 ? 'novo' : 'novos'}
      </span>
      <span className="rounded-full bg-neutral-100 px-1.5 py-1 text-neutral-600">
        {c.emConversa} em conversa
      </span>
      {c.agendados > 0 && (
        <span
          className="rounded-full bg-amber-50 px-1.5 py-1 text-amber-800"
          title="Distribuídos pra um dia que ainda não chegou"
        >
          {c.agendados} {c.agendados === 1 ? 'agendado' : 'agendados'}
        </span>
      )}
      {c.ganhos > 0 && (
        <span className="rounded-full bg-green-100 px-1.5 py-1 text-green-800">
          {c.ganhos} {c.ganhos === 1 ? 'ganho' : 'ganhos'}
        </span>
      )}
    </div>
  );
}

/**
 * O que o estagiário vê ao entrar: "hoje eu tenho 16 pessoas" (Renato).
 * Por enquanto "novos" = etapa Novo; quando a distribuição existir, passa a
 * ser o que a gestão mandou pra hoje.
 */
export function MinhaPasta({ nome, contagem }: { nome: string | null; contagem: ContagemPasta }) {
  const primeiro = nome?.trim().split(/\s+/)[0];
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-200 bg-sky-50 p-5">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sky-600 text-white">
          <Sparkles className="size-5" />
        </div>
        <div>
          <div className="text-sm text-sky-900">{primeiro ? `Olá, ${primeiro}!` : 'Olá!'}</div>
          {contagem.novos > 0 ? (
            <div className="text-xl font-semibold text-sky-950">
              Hoje você tem {credores(contagem.novos)} {contagem.novos === 1 ? 'novo' : 'novos'}
            </div>
          ) : (
            <div className="text-xl font-semibold text-sky-950">Nenhum credor novo agora</div>
          )}
          <div className="mt-0.5 text-sm text-sky-900/80">
            {contagem.novos > 0
              ? 'Eles estão na coluna "Novo", logo abaixo.'
              : contagem.emConversa > 0
                ? `Continue os ${contagem.emConversa} que estão em conversa.`
                : 'Quando a gestão mandar credores pra você, eles aparecem aqui.'}
            {contagem.agendados > 0 &&
              ` Já tem mais ${contagem.agendados} ${contagem.agendados === 1 ? 'agendado' : 'agendados'} pros próximos dias.`}
          </div>
        </div>
      </div>
      <Numeros c={contagem} />
    </div>
  );
}
