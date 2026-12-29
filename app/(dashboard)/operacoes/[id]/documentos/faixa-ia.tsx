'use client';

import type { ReactNode, RefObject } from 'react';
import { AlertTriangle, CircleAlert, Save, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { TEXTO } from '@/components/ui/tons';
import type { Faixa } from '@/lib/cadastro/faixa';
import { textoConfira } from '@/lib/cadastro/formulario';
import type { Aviso, Pergunta } from '@/lib/cadastro/juntar';
import type { Falha } from '@/lib/cadastro/situacao';
import { cn } from '@/lib/utils';

/** Andando com Tab, a tela para com o campo abaixo do cabeçalho e da faixa, não atrás deles. */
export const ABAIXO_DA_FAIXA = '**:scroll-mt-40';

export const SeloConfira = ({ texto = 'Confira' }: { texto?: string }) => (
  <span className="inline-block rounded-md bg-amber-200 px-2 text-sm font-semibold text-amber-950">
    {texto}
  </span>
);

/**
 * "Preencher com IA": a faixa que acompanha a rolagem e, embaixo dela, a pergunta
 * do estado civil e os avisos. Só a faixa fica presa no alto: com três avisos
 * junto, ela cobriria a tela do celular.
 */
export function FaixaIA({
  faixa,
  caixa,
  salvando,
  onLer,
  onSalvar,
  pergunta,
  cobrarResposta,
  onResponder,
  avisos,
  falhas,
  onUsarEndereco,
  botaoVer,
}: {
  faixa: Faixa;
  /** Recebe o foco quando o botão clicado sai da tela. */
  caixa: RefObject<HTMLElement | null>;
  salvando: boolean;
  onLer: (quais: 'novos' | 'lidos') => void;
  onSalvar: () => void;
  pergunta: Pergunta | null;
  /** Tentou salvar com a pergunta aberta. */
  cobrarResposta: boolean;
  onResponder: (valor: Pergunta['opcoes'][number]['valor']) => void;
  avisos: Aviso[];
  falhas: Falha[];
  onUsarEndereco: (a: Aviso) => void;
  botaoVer: (documentoId: string | null) => ReactNode;
}) {
  const { ler, salvar } = faixa;
  // No celular os dois botões não cabem ao lado do texto: ele fica na linha de cima.
  const dois = ler !== null && salvar;
  const temAviso = avisos.length + falhas.length > 0 || faixa.nota !== null;
  return (
    <>
      <section
        ref={caixa}
        tabIndex={-1}
        aria-label="Preencher com IA"
        // Tela baixa (celular deitado, ou navegador que encolhe com o teclado): não prende.
        className={cn(
          'sticky top-[3.75rem] z-20 mb-5 flex min-h-[3.875rem] items-center gap-x-3 gap-y-2 rounded-xl border border-neutral-300 bg-white px-3 py-2 shadow-md outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 sm:top-[4.25rem] sm:px-4 [@media(max-height:26rem)]:static',
          dois && 'max-sm:flex-wrap',
        )}
      >
        {faixa.lendo ? (
          <Spinner size={5} className={`shrink-0 ${TEXTO.operacoes}`} />
        ) : faixa.alerta ? (
          <CircleAlert className="size-5 shrink-0 text-amber-600" aria-hidden />
        ) : (
          <Sparkles className={`size-5 shrink-0 max-sm:hidden ${TEXTO.operacoes}`} aria-hidden />
        )}
        <p
          role="status"
          className={cn(
            'min-w-0 flex-1 text-sm font-semibold text-neutral-900 sm:text-base',
            dois && 'max-sm:basis-3/4',
          )}
        >
          {faixa.texto}
        </p>
        {ler && (
          <Button
            key="ler"
            variant={salvar ? 'outline' : 'default'}
            className={cn('h-11 px-4 font-semibold', dois && 'max-sm:flex-1 max-sm:px-2')}
            disabled={salvando}
            onClick={() => onLer(ler)}
          >
            <Sparkles className="max-sm:hidden" />
            {ler === 'novos' ? 'Preencher com IA' : 'Trazer o que já leu'}
          </Button>
        )}
        {salvar && (
          <Button
            key="salvar"
            className={cn('h-11 px-4 font-semibold', dois && 'max-sm:flex-1 max-sm:px-2')}
            disabled={salvando}
            focusableWhenDisabled
            onClick={onSalvar}
          >
            {salvando ? <Spinner /> : <Save className={cn(dois && 'max-sm:hidden')} />}
            Salvar informações
          </Button>
        )}
      </section>

      {/* Sempre na página, mesmo vazio: é o que faz o leitor de tela falar o que chega. */}
      <div aria-live="polite" className={cn('space-y-3 not-empty:mb-5', ABAIXO_DA_FAIXA)}>
        {pergunta && (
          <div
            id="pergunta-ia"
            role="group"
            aria-labelledby="pergunta-ia-texto"
            tabIndex={-1}
            className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <p id="pergunta-ia-texto" className="text-base font-semibold text-neutral-900">
              {pergunta.texto}
            </p>
            {cobrarResposta && (
              <p className="mt-1 text-sm font-semibold text-red-700">Responda antes de salvar.</p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {pergunta.opcoes.map((o) => (
                <Button
                  key={o.valor}
                  // A resposta que o papel indica vem primeiro. Todas iguais: uma cheia
                  // parecia já escolhida.
                  variant="outline"
                  className="h-11 px-4 font-semibold"
                  disabled={salvando}
                  onClick={() => onResponder(o.valor)}
                >
                  {o.rotulo}
                </Button>
              ))}
              {botaoVer(pergunta.origem.documentoId)}
            </div>
          </div>
        )}

        {temAviso && (
          <ul className="divide-y divide-amber-200 rounded-xl border border-amber-300 bg-amber-50 px-4">
            {avisos.map((a) => {
              const duvida = a.campos ? textoConfira(a.campos, a.confira) : null;
              return (
                <ItemDeAviso key={`${a.documentoId} ${a.texto}`} texto={a.texto}>
                  {duvida && <SeloConfira texto={duvida} />}
                  {a.campos && (
                    <Button
                      variant="outline"
                      className="h-11 px-4 font-semibold"
                      disabled={salvando}
                      onClick={() => onUsarEndereco(a)}
                    >
                      Sim, usar o endereço
                    </Button>
                  )}
                  {botaoVer(a.documentoId)}
                </ItemDeAviso>
              );
            })}
            {falhas.map((f) => (
              <ItemDeAviso key={`${f.documentoId} ${f.texto}`} texto={f.texto}>
                {botaoVer(f.documentoId)}
              </ItemDeAviso>
            ))}
            {faixa.nota && <ItemDeAviso texto={faixa.nota} />}
          </ul>
        )}
      </div>
    </>
  );
}

function ItemDeAviso({ texto, children }: { texto: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3 py-3">
      <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-700" aria-hidden />
      <div className="min-w-0 flex-1 text-sm font-medium text-amber-950">
        <p className="break-words">{texto}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2 empty:hidden">{children}</div>
      </div>
    </li>
  );
}
