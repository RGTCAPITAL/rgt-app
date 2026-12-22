'use client'; // Tela de erro do Next precisa ser Client Component.

import './globals.css';
import { useEffect } from 'react';
import { Inter } from 'next/font/google';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { avisarErroDoNavegador } from '@/lib/erros/navegador';

// A tela de erro geral troca o layout raiz inteiro: estilo e fonte vêm daqui.
const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
});

/**
 * Aparece quando nem o layout conseguiu abrir (ex.: o Supabase fora do ar na
 * hora de ler o perfil), em qualquer tela, inclusive no login. Sem menu: só a
 * frase e os botões escritos.
 *
 * "Voltar ao início" recarrega a página inteira, porque aqui a navegação do
 * Next pode estar quebrada junto.
 */
export default function ErroGeral({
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
    <html lang="pt-BR" className={cn('font-sans', inter.variable)}>
      <body className="flex min-h-screen items-center justify-center bg-neutral-50 p-4 text-neutral-900 antialiased">
        <title>Algo deu errado · Plataforma RGT</title>
        <main className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 text-center shadow-sm">
          <TriangleAlert className="mx-auto size-10 text-red-600" aria-hidden />
          <h1 className="mt-4 text-lg font-semibold text-neutral-900">Algo deu errado.</h1>
          <p className="mt-2 text-sm text-neutral-700">Tente de novo.</p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <Button size="lg" onClick={() => retry()}>
              Tentar de novo
            </Button>
            <Button
              variant="outline"
              size="lg"
              // Recarrega do zero de propósito: aqui a navegação do Next pode
              // estar quebrada junto com o layout.
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination
              onClick={() => window.location.assign('/')}
            >
              Voltar ao início
            </Button>
          </div>
          {error.digest && <p className="mt-6 text-xs text-neutral-500">Código {error.digest}</p>}
        </main>
      </body>
    </html>
  );
}
