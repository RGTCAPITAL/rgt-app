import Link from 'next/link';
import { Inbox, Sparkles } from 'lucide-react';
import {
  credores,
  fraseResumoDia,
  separarCargo,
  type ContagemPasta,
  type Pasta,
  type ResumoDia,
} from '@/lib/crm/pastas';
import { CARTAO_VIVO } from '@/components/ui/tons';
import { ComoFunciona } from '@/components/ui/como-funciona';
import { cn } from '@/lib/utils';

/**
 * Visão do Renato e da gestão: as pastas como pílulas dentro da faixa do topo
 * (redesign de 16/12/2026, maquete crm-1). "Todas", "Sem dono" e uma por
 * funcionário; clicar abre a pasta daquela pessoa (o mesmo ?dono= de antes).
 * Cada pessoa mostra "hoje X de Y": credores que abriu hoje, dos que tem na
 * pasta pra trabalhar (novos de hoje + em conversa). Abaixo de 25%, âmbar.
 */
export function PastasHero({
  pastas,
  resumoHoje,
  selecionada,
  hrefDe,
}: {
  pastas: Pasta[];
  /** id do usuário → o que fez hoje. */
  resumoHoje: Record<string, ResumoDia>;
  selecionada: string;
  hrefDe: (chave: string) => string;
}) {
  // "Sem dono" logo depois de "Todas": é o que a gestão tem que distribuir.
  const ordem = [
    ...pastas.filter((p) => p.chave === 'todos'),
    ...pastas.filter((p) => p.chave === 'sem-dono'),
    ...pastas.filter((p) => p.chave !== 'todos' && p.chave !== 'sem-dono'),
  ];
  return (
    <div>
      <nav aria-label="Pastas por funcionário" className="flex gap-2.5 overflow-x-auto pb-0.5">
        {ordem.map((p) => {
          const ativa = p.chave === selecionada;
          const pessoa = p.chave !== 'todos' && p.chave !== 'sem-dono';
          const total = p.novos + p.emConversa;
          const feitos = Math.min(resumoHoje[p.chave]?.abertos ?? 0, total);
          const pct = total ? feitos / total : 0;
          const linha =
            p.chave === 'todos'
              ? 'toda a equipe'
              : p.chave === 'sem-dono'
                ? 'esperando distribuir'
                : total
                  ? `hoje ${feitos} de ${total}`
                  : 'nada pra hoje';
          return (
            <Link
              key={p.chave}
              href={hrefDe(p.chave)}
              aria-current={ativa ? 'page' : undefined}
              title={p.nome}
              className={cn(
                'flex w-44 shrink-0 flex-col rounded-lg border px-3.5 py-2.5 transition',
                ativa
                  ? 'border-white bg-white text-neutral-900'
                  : 'border-white/15 bg-white/10 text-white hover:bg-white/15',
              )}
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-semibold">{separarCargo(p.nome).nome}</span>
                <span className="text-sm font-semibold tabular-nums">{p.ativos}</span>
              </span>
              <span
                className={cn(
                  'mt-0.5 truncate text-sm',
                  ativa ? 'text-neutral-600' : 'text-white',
                  p.chave === 'sem-dono' &&
                    p.ativos > 0 &&
                    (ativa ? 'text-amber-700' : 'text-amber-200'),
                )}
              >
                {linha}
              </span>
              {pessoa && total > 0 && (
                <span
                  className={cn(
                    'mt-1.5 h-1 overflow-hidden rounded-full',
                    ativa ? 'bg-neutral-200' : 'bg-white/20',
                  )}
                >
                  <span
                    className={cn(
                      'block h-full rounded-full',
                      pct < 0.25 ? 'bg-amber-400' : ativa ? 'bg-neutral-900' : 'bg-white',
                    )}
                    style={{ width: `${Math.max(pct * 100, 4)}%` }}
                  />
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      {/* "hoje 3 de 12" e a barra não se explicam sozinhos: a explicação abre
        com clique, em cima da faixa colorida. */}
      <ComoFunciona
        sobreCor
        titulo="Como ler as pastas"
        className="mt-3"
        topicos={[
          {
            titulo: 'Hoje 3 de 12',
            texto:
              'A pessoa já abriu 3 dos 12 credores que tem para trabalhar hoje (os novos e os em conversa).',
          },
          { titulo: 'A barra', texto: 'Fica amarela quando a pessoa abriu menos de um quarto.' },
          { titulo: 'Sem dono', texto: 'São os credores esperando distribuir.' },
        ]}
      >
        Cada pasta é de uma pessoa da equipe.
      </ComoFunciona>
    </div>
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
        'flex flex-col gap-3 rounded-xl border bg-white p-4 shadow-sm',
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
          <span className="block truncate text-sm text-neutral-500">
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
    <div className="border-t border-neutral-100 pt-2 text-sm leading-snug">
      <div className={cn('truncate', parado ? 'text-neutral-500' : 'text-neutral-700')}>
        <span className="font-medium">Hoje:</span> {feito}
      </div>
      {ultimo && <div className="text-neutral-500">{ultimo}</div>}
    </div>
  );
}

function Numeros({ c }: { c: ContagemPasta }) {
  return (
    <div className="flex flex-wrap gap-1.5 text-xs leading-none font-medium">
      <span
        className={cn(
          'rounded-full px-2 py-1',
          c.novos > 0 ? 'bg-sky-100 text-sky-800' : 'bg-neutral-100 text-neutral-500',
        )}
      >
        {c.novos} {c.novos === 1 ? 'novo' : 'novos'}
      </span>
      <span className="rounded-full bg-neutral-100 px-2 py-1 text-neutral-700">
        {c.emConversa} em conversa
      </span>
      {c.agendados > 0 && (
        <span
          className="rounded-full bg-amber-50 px-2 py-1 text-amber-800"
          title="Distribuídos pra um dia que ainda não chegou"
        >
          {/* "pra depois" à vista: o title só ajuda quem passa o mouse. */}
          {c.agendados} {c.agendados === 1 ? 'agendado' : 'agendados'} pra depois
        </span>
      )}
      {c.ganhos > 0 && (
        <span className="rounded-full bg-green-50 px-2 py-1 text-green-700">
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
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-200 bg-sky-50 p-6">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sky-600 text-white">
          <Sparkles className="size-5" />
        </div>
        <div>
          <div className="text-sm text-sky-900">{primeiro ? `Olá, ${primeiro}!` : 'Olá!'}</div>
          {contagem.novos > 0 ? (
            <div className="mt-0.5 text-2xl font-semibold text-sky-950">
              Hoje você tem {credores(contagem.novos)} {contagem.novos === 1 ? 'novo' : 'novos'}
            </div>
          ) : (
            <div className="mt-0.5 text-2xl font-semibold text-sky-950">
              Nenhum credor novo agora
            </div>
          )}
          {/* Uma frase curta do que fazer agora. Os agendados já estão na
              pílula ao lado. */}
          <div className="mt-1 text-sm text-sky-900">
            {contagem.novos > 0
              ? 'Estão na coluna “Novo”, logo abaixo.'
              : contagem.emConversa > 0
                ? `Continue os ${contagem.emConversa} em conversa.`
                : 'Quando a gestão mandar credores, eles aparecem aqui.'}
          </div>
        </div>
      </div>
      <Numeros c={contagem} />
    </div>
  );
}
