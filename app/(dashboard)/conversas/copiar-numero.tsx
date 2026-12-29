'use client';

import { Copy } from 'lucide-react';
import { toast } from 'sonner';

/** O número do processo; o clique copia, para colar na busca do tribunal. */
export function CopiarNumero({ numero }: { numero: string }) {
  return (
    <button
      type="button"
      aria-label={`Copiar o número do processo ${numero}`}
      onClick={() =>
        navigator.clipboard.writeText(numero).then(
          () => toast.success('Número copiado.'),
          () => toast.error('Não deu para copiar.'),
        )
      }
      className="-mx-2 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 whitespace-nowrap text-neutral-900 tabular-nums hover:bg-neutral-100"
    >
      {numero}
      <Copy className="size-3.5 shrink-0 text-neutral-500" aria-hidden />
    </button>
  );
}
