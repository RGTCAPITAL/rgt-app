import { cn } from '@/lib/utils';

/**
 * Enquanto a página carrega, formas cinzas pulsando no lugar do conteúdo
 * (como na Lajedo), em vez de "Carregando…" com uma rodinha. Quando a
 * página chega, ela entra com a animação do `.pagina` (globals.css).
 */
function Forma({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-neutral-200/70', className)} />;
}

const COLUNAS_NUMEROS: Record<number, string> = {
  4: 'grid-cols-2 lg:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
};

export function EsqueletoPagina({
  rotulo,
  numeros = 4,
  corpo = 'lista',
}: {
  /** Pra leitor de tela: "Carregando {rotulo}…". */
  rotulo: string;
  /** Quantos cartões de número a página tem embaixo do topo (0 = nenhum). */
  numeros?: 0 | 4 | 5;
  corpo?: 'lista' | 'colunas' | 'conversa';
}) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">Carregando {rotulo}…</span>

      {/* Faixa do topo */}
      <div className="mb-8 h-[104px] animate-pulse rounded-2xl bg-neutral-200/70 sm:h-[116px]" />

      {numeros > 0 && (
        <div className={cn('mb-6 grid gap-4', COLUNAS_NUMEROS[numeros])}>
          {Array.from({ length: numeros }, (_, i) => (
            <div
              key={i}
              className="flex justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-5"
            >
              <div className="flex-1">
                <Forma className="h-3 w-1/2" />
                <Forma className="mt-3 h-7 w-2/3" />
                <Forma className="mt-3 h-3 w-3/4" />
              </div>
              <Forma className="size-10 shrink-0 rounded-lg" />
            </div>
          ))}
        </div>
      )}

      {corpo === 'lista' && (
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <Forma className="h-4 w-40" />
          <div className="mt-5 space-y-4">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex items-center gap-4">
                <Forma className="h-3 flex-1" />
                <Forma className="h-3 w-24" />
                <Forma className="h-3 w-16" />
              </div>
            ))}
          </div>
        </div>
      )}

      {corpo === 'colunas' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <div
              key={i}
              className="min-h-[50vh] rounded-xl border border-neutral-200 bg-white p-3"
            >
              <Forma className="h-3 w-2/3" />
              <Forma className="mt-4 h-20 w-full rounded-lg" />
              <Forma className="mt-3 h-20 w-full rounded-lg" />
            </div>
          ))}
        </div>
      )}

      {corpo === 'conversa' && (
        <div className="flex h-[calc(100dvh-20rem)] min-h-[28rem] gap-3 rounded-xl border border-neutral-200 bg-white p-3">
          <div className="w-full shrink-0 space-y-3 sm:w-72">
            {Array.from({ length: 6 }, (_, i) => (
              <Forma key={i} className="h-14 w-full rounded-lg" />
            ))}
          </div>
          <div className="hidden flex-1 flex-col justify-end gap-3 p-3 sm:flex">
            <Forma className="h-10 w-1/2" />
            <Forma className="ml-auto h-10 w-1/3" />
            <Forma className="h-10 w-2/5" />
          </div>
        </div>
      )}
    </div>
  );
}
