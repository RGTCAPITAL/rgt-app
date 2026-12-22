'use client';

import { useState } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Check, ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type Opcao = { key: string; rotulo: string; grupo?: string };

/** Com mais opções que isso, a lista ganha o campo de procurar. */
const MIN_PARA_PROCURAR = 10;

const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Filtro que aceita vários. Nada marcado = todos. O que foi marcado aparece
 * embaixo, um por um, para dar para conferir sem abrir a lista.
 */
export function EscolhaVarios({
  id,
  opcoes,
  valor,
  aoMudar,
  textoTodos,
}: {
  id: string;
  opcoes: readonly Opcao[];
  valor: readonly string[];
  aoMudar: (v: string[]) => void;
  textoTodos: string;
}) {
  const [termo, setTermo] = useState('');
  const marcados = opcoes.filter((o) => valor.includes(o.key));
  const t = semAcento(termo.trim());
  const visiveis = opcoes.filter(
    (o) => !t || semAcento(o.rotulo).includes(t) || semAcento(o.grupo ?? '').includes(t),
  );
  const grupos = [...new Set(visiveis.map((o) => o.grupo ?? ''))];

  const virar = (keys: string[], marcar: boolean) =>
    aoMudar(
      opcoes.map((o) => o.key).filter((k) => (keys.includes(k) ? marcar : valor.includes(k))),
    );

  return (
    <div className="min-w-0">
      <Popover.Root onOpenChange={(aberto) => !aberto && setTermo('')}>
        <Popover.Trigger
          id={id}
          className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-neutral-200 bg-white px-2.5 text-left text-sm text-neutral-900 hover:border-neutral-300"
        >
          <span className="truncate">
            {marcados.length === 0
              ? textoTodos
              : marcados.length === 1
                ? marcados[0].rotulo
                : `${marcados.length} escolhidos`}
          </span>
          <ChevronDown className="size-4 shrink-0 text-neutral-500" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="bottom" align="start" sideOffset={4} className="z-50">
            <Popover.Popup className="flex max-h-[min(26rem,var(--available-height))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl outline-none">
              {opcoes.length > MIN_PARA_PROCURAR && (
                <input
                  value={termo}
                  onChange={(e) => setTermo(e.target.value)}
                  placeholder="Procurar"
                  aria-label="Procurar opção"
                  className="h-10 shrink-0 border-b border-neutral-100 px-3 text-sm outline-none placeholder:text-neutral-400"
                />
              )}
              <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                {visiveis.length === 0 && (
                  <p className="px-2 py-3 text-sm text-neutral-700">Nada com esse nome.</p>
                )}
                {grupos.map((g) => {
                  const doGrupo = visiveis.filter((o) => (o.grupo ?? '') === g);
                  const todos = doGrupo.every((o) => valor.includes(o.key));
                  return (
                    <div key={g} role="group" aria-label={g || undefined} className="mb-1">
                      {g && (
                        <div className="flex items-center justify-between px-2 pt-2 pb-1">
                          <span className="text-xs font-semibold text-neutral-500">{g}</span>
                          {doGrupo.length > 1 && (
                            <button
                              type="button"
                              className="text-sm text-sky-700 hover:underline"
                              onClick={() =>
                                virar(
                                  doGrupo.map((o) => o.key),
                                  !todos,
                                )
                              }
                            >
                              {todos ? 'Desmarcar' : 'Marcar todos'}
                            </button>
                          )}
                        </div>
                      )}
                      {doGrupo.map((o) => {
                        const marcado = valor.includes(o.key);
                        return (
                          <button
                            key={o.key}
                            type="button"
                            role="checkbox"
                            aria-checked={marcado}
                            onClick={() => virar([o.key], !marcado)}
                            className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm text-neutral-800 hover:bg-neutral-50"
                          >
                            <span
                              className={cn(
                                'grid size-4 shrink-0 place-items-center rounded border',
                                marcado
                                  ? 'border-neutral-900 bg-neutral-900 text-white'
                                  : 'border-neutral-300',
                              )}
                            >
                              {marcado && <Check className="size-3" strokeWidth={3} />}
                            </span>
                            {o.rotulo}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
              <div className="flex shrink-0 items-center justify-between border-t border-neutral-100 px-3 py-2.5 text-sm text-neutral-600">
                <span>{marcados.length === 0 ? textoTodos : `${marcados.length} marcados`}</span>
                <span className="flex gap-3">
                  {marcados.length > 0 && (
                    <button
                      type="button"
                      className="text-sky-700 hover:underline"
                      onClick={() => aoMudar([])}
                    >
                      Limpar
                    </button>
                  )}
                  <Popover.Close className="font-medium text-neutral-900 hover:underline">
                    Pronto
                  </Popover.Close>
                </span>
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {marcados.length > 1 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {marcados.map((o) => (
            <li
              key={o.key}
              className="flex items-center gap-1 rounded-md bg-neutral-100 py-0.5 pr-1 pl-2 text-sm text-neutral-800"
            >
              {o.rotulo}
              <button
                type="button"
                aria-label={`Tirar ${o.rotulo}`}
                onClick={() => virar([o.key], false)}
                className="rounded p-0.5 text-neutral-500 hover:bg-neutral-200 hover:text-neutral-900"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
