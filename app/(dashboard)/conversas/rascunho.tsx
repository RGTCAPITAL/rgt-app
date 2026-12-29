'use client';

import { createContext, useContext, useState } from 'react';

/**
 * O texto que está sendo escrito para o credor. Fica acima das duas colunas
 * porque o checklist (direita) escreve o pedido de documentos na caixa de
 * resposta (meio). A página usa a conversa como `key`: trocar de conversa zera,
 * senão o pedido de um credor sairia para outro.
 */
type Rascunho = {
  texto: string;
  setTexto: (t: string) => void;
  /** Dá para escrever agora (janela aberta, número ligado, robô parado). */
  podeEscrever: boolean;
};

const Contexto = createContext<Rascunho | null>(null);

export function RascunhoDaConversa({
  podeEscrever,
  children,
}: {
  podeEscrever: boolean;
  children: React.ReactNode;
}) {
  const [texto, setTexto] = useState('');
  return (
    <Contexto.Provider value={{ texto, setTexto, podeEscrever }}>{children}</Contexto.Provider>
  );
}

export function useRascunho(): Rascunho {
  const r = useContext(Contexto);
  if (!r) throw new Error('useRascunho fora de RascunhoDaConversa');
  return r;
}

/** Id da caixa de resposta, para o checklist levar a pessoa até ela. */
export const ID_RESPOSTA = 'resposta-ao-credor';
