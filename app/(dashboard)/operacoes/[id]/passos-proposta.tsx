'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  gerouParaEstePreco,
  passoDaProposta,
  type PassoProposta,
} from '@/lib/precificacao/passos-proposta';
import { AcoesEtapa } from './acoes-etapa';
import { GerarProposta } from './gerar-proposta';

/**
 * A precificação em 3 passos numerados (achado 11 do teste de 22/12/2026):
 * 1. Defina o preço → 2. Gere e mande a proposta → 3. Marque “Enviei” (as
 * palavras do achado 11).
 *
 * O passo da vez fica em destaque (bolinha preta e o botão principal); os
 * feitos ganham o visto verde e os seguintes ficam apagados. Nada é travado:
 * quem já mandou a proposta por outro caminho ainda consegue marcar "Enviei".
 *
 * "Já gerei a proposta" fica guardado só neste navegador (sessionStorage), por
 * operação e pelo preço para o qual ela foi gerada: trocar o preço volta para
 * o passo 2. Outra pessoa, ou outro computador, vê o passo 2 em destaque.
 */

const memoria = new Map<string, string>();
const ouvintes = new Set<() => void>();

function assinar(ouvir: () => void) {
  ouvintes.add(ouvir);
  window.addEventListener('storage', ouvir);
  return () => {
    ouvintes.delete(ouvir);
    window.removeEventListener('storage', ouvir);
  };
}

function lerSalvo(chave: string): string | null {
  try {
    const valor = window.sessionStorage.getItem(chave);
    if (valor !== null) return valor;
  } catch {
    // Navegador sem sessionStorage (modo restrito): vale a memória da página.
  }
  return memoria.get(chave) ?? null;
}

function gravar(chave: string, valor: string) {
  memoria.set(chave, valor);
  try {
    window.sessionStorage.setItem(chave, valor);
  } catch {
    // Fica só na memória da página.
  }
  ouvintes.forEach((ouvir) => ouvir());
}

export function PassosProposta({
  operacaoId,
  precoAtual,
  podeResponder,
  proposta,
  children,
}: {
  operacaoId: string;
  precoAtual: number | null;
  podeResponder: boolean;
  proposta: { texto: string | null; telefone: string | null; motivoBloqueio: string | null };
  /** O passo 1: o CampoPreco (quadros e "Negociar valores"). */
  children: ReactNode;
}) {
  const chave = `rgt:proposta-gerada:${operacaoId}`;
  // No servidor e na hidratação vale "não gerou" (null); o valor do navegador
  // entra logo depois, sem diferença entre o HTML e a primeira pintura do React.
  const salvo = useSyncExternalStore(
    assinar,
    () => lerSalvo(chave),
    () => null,
  );
  const passo = passoDaProposta({
    temPreco: precoAtual !== null,
    gerou: gerouParaEstePreco(salvo, precoAtual),
  });

  function aoGerar() {
    if (precoAtual !== null) gravar(chave, String(precoAtual));
  }

  return (
    <ol className="space-y-5">
      <Passo numero={1} passo={passo} titulo="Defina o preço">
        {children}
      </Passo>
      <Passo numero={2} passo={passo} titulo="Gere e mande a proposta">
        <GerarProposta
          texto={proposta.texto}
          telefone={proposta.telefone}
          motivoBloqueio={proposta.motivoBloqueio}
          destaque={passo === 2}
          aoGerar={aoGerar}
          alinhamento="esquerda"
        />
      </Passo>
      <Passo numero={3} passo={passo} titulo="Marque “Enviei”">
        <AcoesEtapa
          operacaoId={operacaoId}
          etapaAtual="precificacao"
          podeAvancar={false}
          precoAceito={null}
          precoProposto={precoAtual}
          variante="resposta"
          podeResponder={podeResponder}
          destaque={passo === 3}
        />
      </Passo>
    </ol>
  );
}

function Passo({
  numero,
  passo,
  titulo,
  children,
}: {
  numero: PassoProposta;
  passo: PassoProposta;
  titulo: string;
  children: ReactNode;
}) {
  const feito = numero < passo;
  const atual = numero === passo;
  return (
    <li className="space-y-3">
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className={cn(
            'flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
            atual
              ? 'bg-neutral-900 text-white'
              : feito
                ? 'bg-green-50 text-green-700'
                : 'bg-neutral-100 text-neutral-700',
          )}
        >
          {feito ? <Check className="size-4" /> : numero}
        </span>
        <h3
          className={cn('text-base', atual ? 'font-semibold text-neutral-900' : 'text-neutral-700')}
        >
          {titulo}
          {feito && <span className="sr-only"> (feito)</span>}
        </h3>
      </div>
      {children}
    </li>
  );
}
