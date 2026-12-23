import { PASSOS_REGUA, type Regua } from '@/lib/crm/regua';
import { TOPO } from '@/components/ui/tons';
import { cn } from '@/lib/utils';

/**
 * A régua do credor, do primeiro contato até o pagamento (achado 5 do teste de
 * 22/12/2026). `ReguaMini` vai em cada linha da lista: barrinha, etapa e
 * porcentagem. `ReguaCompleta` vai no credor aberto e mostra o que falta.
 */

/** "Em contato · 9%"; quem saiu do caminho mostra só a palavra. */
const texto = (r: Regua) => (r.pct === null ? r.etapa : `${r.etapa} · ${r.pct}%`);

const corDe = (r: Regua) => (r.situacao === 'finalizada' ? 'bg-green-600' : TOPO.crm);

export function ReguaMini({ regua }: { regua: Regua }) {
  return (
    <span className="mt-1.5 flex items-center gap-2 text-xs text-neutral-700">
      {regua.pct !== null && (
        <span
          aria-hidden
          className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-neutral-200"
        >
          <span
            className={cn('block h-full rounded-full', corDe(regua))}
            style={{ width: `${regua.pct}%` }}
          />
        </span>
      )}
      <span className="truncate tabular-nums">{texto(regua)}</span>
    </span>
  );
}

export function ReguaCompleta({ regua, className }: { regua: Regua; className?: string }) {
  if (regua.pct === null)
    return <p className={cn('text-sm font-medium text-neutral-800', className)}>{regua.etapa}</p>;
  return (
    <div className={className}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <span className="font-semibold text-neutral-900 tabular-nums">{texto(regua)}</span>
        {regua.proxima && <span className="text-neutral-600">Depois: {regua.proxima}</span>}
      </div>
      <div aria-hidden className="mt-2 flex gap-1">
        {PASSOS_REGUA.map((p, i) => (
          <span
            key={p.valor}
            className={cn(
              'h-2 min-w-0 flex-1 rounded-full',
              i < regua.passo ? corDe(regua) : 'bg-neutral-200',
              // A etapa em que está: contorno, porque ainda não terminou.
              i === regua.passo && 'bg-white ring-2 ring-[#0e7c86] ring-inset',
              // Um respiro separa o contato da operação.
              p.valor === 'precificacao' && 'ml-2',
            )}
          />
        ))}
      </div>
      <div aria-hidden className="mt-1 flex text-xs text-neutral-600">
        <span className="flex-[4]">Contato</span>
        <span className="flex-[7] pl-2">Operação</span>
      </div>
    </div>
  );
}
