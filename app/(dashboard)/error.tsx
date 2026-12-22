'use client'; // Tela de erro do Next precisa ser Client Component.

import Link from 'next/link';
import { useEffect } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { avisarErroDoNavegador } from '@/lib/erros/navegador';

/**
 * Quando uma página do painel quebra, o menu continua no lugar e só o miolo
 * troca por esta tela. Texto curto e botões escritos: quem usa nem sempre tem
 * intimidade com computador, e nada aqui depende de passar o mouse.
 *
 * O código embaixo (digest) é o mesmo da linha em `erros_sistema` e do log da
 * Vercel: se a pessoa mandar um print, dá para achar o erro.
 */
export default function ErroDoPainel({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    avisarErroDoNavegador(error);
  }, [error]);

  return (
    <div className="mx-auto mt-10 max-w-md rounded-xl border border-neutral-200 bg-white p-6 text-center shadow-sm">
      <TriangleAlert className="mx-auto size-10 text-red-600" aria-hidden />
      <h1 className="mt-4 text-lg font-semibold text-neutral-900">Algo deu errado.</h1>
      <p className="mt-2 text-sm text-neutral-700">Tente de novo.</p>
      <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
        <Button size="lg" onClick={() => retry()}>
          Tentar de novo
        </Button>
        {/* cn(): sem ele, o border-transparent da base ganha do border-border do
            "outline" e o botão fica sem contorno (o <Button> já passa pelo cn). */}
        <Link href="/" className={cn(buttonVariants({ variant: 'outline', size: 'lg' }))}>
          Voltar ao início
        </Link>
      </div>
      {error.digest && <p className="mt-6 text-xs text-neutral-500">Código {error.digest}</p>}
    </div>
  );
}
