import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Bloco com título, uma linha de explicação e um link à direita. Usado no
 * painel do Dashboard e no resumo do funcionário.
 */
export function Secao({
  titulo,
  descricao,
  link,
  className,
  children,
}: {
  titulo: string;
  descricao?: string;
  link?: { href: string; texto: string };
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn('revelar mt-8', className)}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-neutral-900">{titulo}</h2>
          {descricao && <p className="text-xs text-neutral-500">{descricao}</p>}
        </div>
        {link && (
          <Link
            href={link.href}
            className="flex shrink-0 items-center gap-1 text-xs font-medium text-sky-700 hover:underline"
          >
            {link.texto}
            <ArrowRight className="size-3.5" />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/** Barra fina de progresso; `largura` em % (0 não desenha nada). */
export function Barra({ largura, cor }: { largura: number; cor: string }) {
  return (
    <div className="mt-1.5 h-1.5 rounded-full bg-neutral-100">
      {largura > 0 && (
        <div className={cn('h-full rounded-full', cor)} style={{ width: `${largura}%` }} />
      )}
    </div>
  );
}
