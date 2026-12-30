'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';
import { limparRascunhoDe } from '../nova/rascunho';

/**
 * Chegou de "Nova operação" (?nova=1): avisa que cadastrou e apaga o rascunho
 * do formulário. Lá não dá para apagar: ao criar, o servidor já troca de página.
 */
export function ToastNovaOperacao({
  numeroProcesso,
  oficio,
}: {
  numeroProcesso: string;
  /** O ofício que a IA leu foi junto? Sem valor quando não havia ofício. */
  oficio?: string;
}) {
  useEffect(() => {
    toast.success('Operação cadastrada com sucesso.', {
      description: oficio === 'sim' ? 'O ofício já está em Documentos.' : undefined,
    });
    if (oficio === 'nao') toast.warning('O ofício não foi junto. Envie de novo em Documentos.');
    limparRascunhoDe(numeroProcesso);
  }, [numeroProcesso, oficio]);

  return null;
}
