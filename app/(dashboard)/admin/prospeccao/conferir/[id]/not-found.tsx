import Link from 'next/link';
import { FileSearch } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';

/** Conferência apagada, link errado ou perfil que não vê esta função. */
export default function ConferenciaNaoEncontrada() {
  return (
    <div className="mx-auto mt-10 max-w-md rounded-xl border border-neutral-200 bg-white p-6 text-center shadow-sm">
      <FileSearch className="mx-auto size-10 text-neutral-500" aria-hidden />
      <h1 className="mt-4 text-lg font-semibold text-neutral-900">Não achamos esta conferência</h1>
      <p className="mt-2 text-sm text-neutral-700">
        Ela pode ter sido apagada, ou o link está errado.
      </p>
      <Link
        href="/admin/prospeccao/conferir"
        className={buttonVariants({ size: 'lg', className: 'mt-6' })}
      >
        Ver planilhas conferidas
      </Link>
    </div>
  );
}
