'use client';

import { useTransition } from 'react';
import { ExternalLink } from 'lucide-react';
import {
  respostaValeAinda,
  type Conferencia,
  type ParaConferir,
} from '@/lib/certidoes/conferencia';
import { abrirArquivo } from './abrir-arquivo';

/** O que a pergunta mostra: a certidão e onde está cada arquivo dela. */
export type ConferirView = ParaConferir & { caminhos: string[] };

/** A resposta que ainda vale. Chegou arquivo depois dela: tem que responder de novo. */
export const respostaDeAgora = (lista: readonly ParaConferir[], r: Conferencia | null) =>
  r && respostaValeAinda(lista, r) ? r : null;

/**
 * "Onde apareceu dívida ou processo?": uma caixinha por certidão que a
 * plataforma não lê, com o arquivo abrindo dali, e a opção "Nada consta".
 */
export function ConferenciaArquivos({
  lista,
  resposta,
  antes,
  onResponder,
  disabled,
}: {
  lista: ConferirView[];
  resposta: Conferencia | null;
  /** O que foi marcado antes de os arquivos mudarem. */
  antes: readonly string[];
  onResponder: (r: Conferencia | null) => void;
  disabled: boolean;
}) {
  const [abrindo, startAbrir] = useTransition();
  const arquivos = lista.flatMap((c) => c.arquivos);
  const marcadas = resposta?.comProblema ?? [];
  const nadaConsta = resposta !== null && marcadas.length === 0;

  function marcar(chave: string) {
    // Respondendo de novo, o que já estava marcado volta junto: a dívida contada
    // no texto não pode virar "nada consta" porque chegou outro arquivo.
    const base = resposta
      ? marcadas
      : antes.filter((c) => c !== chave && lista.some((x) => x.chave === c));
    const comProblema = base.includes(chave) ? base.filter((c) => c !== chave) : [...base, chave];
    // Desmarcar a última não é o mesmo que dizer "nada consta".
    onResponder(comProblema.length ? { arquivos, comProblema } : null);
  }

  const caixa = 'size-4 shrink-0 accent-neutral-900';
  return (
    <fieldset className="rounded-lg border border-neutral-200 p-4 text-sm" disabled={disabled}>
      <legend className="sr-only">Onde apareceu dívida ou processo contra o credor?</legend>
      <p aria-hidden className="font-semibold text-neutral-900">
        Onde apareceu dívida ou processo contra o credor?
      </p>
      <p className="mt-0.5 text-neutral-700">
        A plataforma vê de quem é o papel e a validade. Dívida ou processo, só abrindo.
      </p>
      <ul className="mt-3 divide-y divide-neutral-100">
        {lista.map((c) => {
          const marcada = marcadas.includes(c.chave);
          return (
            <li key={c.chave} className="flex items-center justify-between gap-3">
              <label className="flex min-h-10 flex-1 cursor-pointer items-center gap-3 py-1.5">
                <input
                  type="checkbox"
                  className={caixa}
                  checked={marcada}
                  onChange={() => marcar(c.chave)}
                />
                <span className={marcada ? 'font-semibold text-red-700' : 'text-neutral-900'}>
                  {c.nome}
                  {c.avisos.length > 0 && (
                    <span className="block font-medium text-amber-800">{c.avisos.join(' ')}</span>
                  )}
                </span>
              </label>
              <span className="flex flex-wrap justify-end gap-x-3">
                {c.caminhos.map((caminho, i) => (
                  <button
                    key={caminho}
                    type="button"
                    disabled={abrindo}
                    onClick={() => startAbrir(() => abrirArquivo(caminho))}
                    aria-label={`Abrir ${c.nome}${c.caminhos.length > 1 ? `, arquivo ${i + 1}` : ''}`}
                    className="inline-flex min-h-10 items-center gap-1.5 font-medium text-sky-700 underline-offset-2 hover:underline disabled:opacity-60"
                  >
                    <ExternalLink className="size-3.5" />
                    {c.caminhos.length > 1 ? `Abrir ${i + 1}` : 'Abrir'}
                  </button>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      <label className="flex min-h-10 cursor-pointer items-center gap-3 border-t border-neutral-200 pt-1">
        <input
          type="checkbox"
          className={caixa}
          checked={nadaConsta}
          onChange={() => onResponder(nadaConsta ? null : { arquivos, comProblema: [] })}
        />
        <span className={nadaConsta ? 'font-semibold text-green-700' : 'text-neutral-900'}>
          Nada consta em nenhum deles
        </span>
      </label>
    </fieldset>
  );
}
