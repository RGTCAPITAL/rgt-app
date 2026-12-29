'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';

/**
 * "Sair sem salvar?": o formulário diz se tem algo por salvar, e o "Voltar à
 * operação", que fica fora dele, pergunta antes de sair.
 */
const Aviso = createContext<{ semSalvar: boolean; marcar: (v: boolean) => void }>({
  semSalvar: false,
  marcar: () => {},
});

export function SairSemSalvar({ children }: { children: ReactNode }) {
  const [semSalvar, marcar] = useState(false);
  return <Aviso value={{ semSalvar, marcar }}>{children}</Aviso>;
}

/** Enquanto for `true`, sair da tela pede confirmação. */
export function useAvisarAoSair(semSalvar: boolean) {
  const { marcar } = useContext(Aviso);
  useEffect(() => {
    if (!semSalvar) return;
    marcar(true);
    // Fechar a aba ou recarregar: a pergunta é a do próprio navegador.
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => {
      marcar(false);
      window.removeEventListener('beforeunload', avisar);
    };
  }, [semSalvar, marcar]);
}

export function LinkQuePergunta({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const { semSalvar } = useContext(Aviso);
  const [perguntando, setPerguntando] = useState(false);
  return (
    <>
      <Link
        href={href}
        className={className}
        onNavigate={(e) => {
          if (!semSalvar) return;
          e.preventDefault();
          setPerguntando(true);
        }}
      >
        {children}
      </Link>
      <AlertDialog open={perguntando} onOpenChange={setPerguntando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sair sem salvar?</AlertDialogTitle>
            <AlertDialogDescription>
              O que mudou nas informações do cedente vai se perder.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11">Continuar aqui</AlertDialogCancel>
            <Button variant="nao" className="h-11" onClick={() => router.push(href)}>
              Sair sem salvar
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
