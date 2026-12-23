import Link from 'next/link';
import { FileSearch } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';

/**
 * Quando o banco não devolve a operação (outra pessoa cuida dela, ou o link
 * está errado). Vale também para as páginas de dentro: documentos e
 * precificação. Sem isto, o Next mostrava a página 404 dele, em inglês.
 */
export default function OperacaoNaoEncontrada() {
  return (
    <div className="mx-auto mt-10 max-w-md rounded-xl border border-neutral-200 bg-white p-6 text-center shadow-sm">
      <FileSearch className="mx-auto size-10 text-neutral-500" aria-hidden />
      <h1 className="mt-4 text-lg font-semibold text-neutral-900">Não encontramos esta operação</h1>
      <p className="mt-2 text-sm text-neutral-700">
        Ela pode ter ido para outra pessoa, ou o link está errado.
      </p>
      <Link href="/operacoes" className={buttonVariants({ size: 'lg', className: 'mt-6' })}>
        Ver operações
      </Link>
    </div>
  );
}
