'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';
import { limparRascunhoDe } from '../nova/rascunho';

/**
 * Chegou de "Nova operação" (?nova=1): avisa que cadastrou e apaga o rascunho
 * do formulário. Lá não dá para apagar: ao criar, o servidor já troca de página.
 */
export function ToastNovaOperacao({ numeroProcesso }: { numeroProcesso: string }) {
  useEffect(() => {
    toast.success('Operação cadastrada com sucesso.');
    limparRascunhoDe(numeroProcesso);
  }, [numeroProcesso]);

  return null;
}
