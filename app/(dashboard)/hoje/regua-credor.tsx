import { FASES } from '@/lib/crm/checklist-fase';
import type { Regua } from '@/lib/crm/regua';
import { TOPO } from '@/components/ui/tons';
import { cn } from '@/lib/utils';

/**
 * A régua do credor, do primeiro contato até o pagamento: cinco barrinhas,
 * pintadas até a fase em que ele está. `ReguaMini` vai em cada linha da lista,
 * com o nome da fase. `ReguaCompleta` vai no credor aberto, com o nome das cinco
 * e a etapa exata.
 */

const corDe = (r: Regua) => (r.situacao === 'finalizada' ? 'bg-green-600' : TOPO.crm);

function Barrinha({ regua, fase, className }: { regua: Regua; fase: number; className: string }) {
  const pintada = regua.fase !== null && fase <= regua.fase;
  return (
    <span
      aria-hidden
      className={cn('block h-2 rounded-full', pintada ? corDe(regua) : 'bg-neutral-200', className)}
    />
  );
}

export function ReguaMini({ regua }: { regua: Regua }) {
  const nome =
    regua.situacao === 'andando' && regua.fase !== null ? FASES[regua.fase]!.nome : regua.etapa;
  return (
    <span className="mt-2 flex items-center gap-2.5 text-xs text-neutral-700">
      {regua.fase !== null && (
        <span className="flex shrink-0 gap-1">
          {FASES.map((f, i) => (
            <Barrinha key={f.chave} regua={regua} fase={i} className="w-5" />
          ))}
        </span>
      )}
      <span className="truncate">{nome}</span>
    </span>
  );
}

export function ReguaCompleta({ regua, className }: { regua: Regua; className?: string }) {
  if (regua.fase === null)
    return <p className={cn('text-sm font-medium text-neutral-800', className)}>{regua.etapa}</p>;
  return (
    <div className={className}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <span className="font-semibold text-neutral-900">{regua.etapa}</span>
        {regua.proxima && <span className="text-neutral-600">Depois: {regua.proxima}</span>}
      </div>
      <ol className="mt-2.5 grid grid-cols-5 gap-1.5 text-xs">
        {FASES.map((f, i) => (
          <li
            key={f.chave}
            aria-current={i === regua.fase && regua.situacao === 'andando' ? 'step' : undefined}
          >
            <Barrinha regua={regua} fase={i} className="w-full" />
            <span
              className={cn(
                'mt-1.5 block leading-tight',
                i === regua.fase ? 'font-semibold text-neutral-900' : 'text-neutral-600',
              )}
            >
              {f.nome}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
