import { cn } from '@/lib/utils';

/** Cada item da fase é uma parada na linha das fases: a marca fica em cima dela. */
export const PARADA = 'relative flex min-h-8 items-center gap-2 pl-10';

export function Marca({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'absolute top-1/2 left-1 grid size-5 -translate-y-1/2 place-items-center bg-white [&_svg]:size-4',
        className,
      )}
      aria-hidden
    >
      {children}
    </span>
  );
}
