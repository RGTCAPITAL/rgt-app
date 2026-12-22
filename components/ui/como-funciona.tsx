'use client';

import { Popover } from '@base-ui/react/popover';
import { ChevronDown, CircleHelp, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type TopicoAjuda = {
  /** Nome curto do assunto, em negrito: "Pede sua atenção", "Equipe". */
  titulo: string;
  /** Uma ou duas frases explicando. */
  texto: React.ReactNode;
};

/**
 * Explicação que só aparece quando a pessoa clica (limpeza visual, 22/12/2026).
 *
 * Por que clique e não "passar o mouse": quem usa a plataforma nem sempre tem
 * intimidade com computador, e ninguém adivinha que um ícone esconde texto.
 * O botão diz o que é ("Como funciona") e a explicação abre num quadro por
 * cima da tela, preso ao botão: nada da página se mexe nem estica. Fecha no
 * "Fechar", com Esc ou clicando fora. Funciona igual no toque do celular.
 *
 * Mais de um assunto? Passe `topicos`: cada um vira um bloco separado, com o
 * nome em negrito e o texto embaixo. Um assunto só: texto curto em `children`.
 * O que a pessoa precisa saber para agir agora fica na tela, não aqui.
 */
export function ComoFunciona({
  titulo = 'Como funciona',
  sobreCor = false,
  topicos,
  className,
  children,
}: {
  /** Texto do botão e do quadro. Curto, dizendo o que abre: "Como funciona", "O que é PSS?". */
  titulo?: string;
  /** Em cima da faixa colorida do topo: botão branco. */
  sobreCor?: boolean;
  /** Assuntos separados, um bloco para cada. */
  topicos?: TopicoAjuda[];
  className?: string;
  /** Explicação de um assunto só (ou o que vem antes dos tópicos). */
  children?: React.ReactNode;
}) {
  const temTopicos = !!topicos && topicos.length > 0;
  return (
    <Popover.Root>
      <Popover.Trigger
        className={cn(
          'group flex w-fit items-center gap-1.5 rounded-md text-sm font-medium transition-colors outline-none focus-visible:ring-2',
          sobreCor
            ? 'text-white hover:text-white/90 focus-visible:ring-white/60'
            : 'text-neutral-700 hover:text-neutral-900 focus-visible:ring-neutral-400',
          className,
        )}
      >
        <CircleHelp className="size-4" aria-hidden />
        {titulo}
        <ChevronDown
          className="size-4 transition-transform group-data-[popup-open]:rotate-180"
          aria-hidden
        />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={16}
          // Sempre embaixo ou em cima do botão, nunca do lado: sem espaço, o
          // quadro rola por dentro (a altura máxima é o espaço disponível).
          collisionAvoidance={{ side: 'flip', align: 'shift', fallbackAxisSide: 'none' }}
          className="z-50"
        >
          <Popover.Popup
            className={cn(
              'flex max-h-[min(34rem,var(--available-height))] w-[min(30rem,var(--available-width))] flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white text-left shadow-xl outline-none',
              'origin-(--transform-origin) data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
            )}
          >
            <div className="flex items-center justify-between gap-3 border-b border-neutral-100 px-5 py-3">
              <Popover.Title className="flex items-center gap-2 text-base font-semibold text-neutral-900">
                <CircleHelp className="size-4 text-neutral-500" aria-hidden />
                {titulo}
              </Popover.Title>
              <Popover.Close className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-900">
                <X className="size-4" aria-hidden />
                Fechar
              </Popover.Close>
            </div>
            {/* Texto livre: parágrafos e listas ganham espaço entre si. */}
            <div className="overflow-y-auto px-5 py-4 text-sm leading-relaxed text-neutral-700 [&_b]:font-semibold [&_b]:text-neutral-900 [&_strong]:font-semibold [&_strong]:text-neutral-900">
              {children && (
                <div
                  className={cn(
                    '[&_li+li]:mt-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-3 [&_ul]:list-disc [&_ul]:pl-5',
                    temTopicos && 'mb-4',
                  )}
                >
                  {children}
                </div>
              )}
              {temTopicos && (
                <div className="divide-y divide-neutral-100">
                  {topicos.map((t) => (
                    <div key={t.titulo} className="py-3 first:pt-0 last:pb-0">
                      <div className="font-semibold text-neutral-900">{t.titulo}</div>
                      <div className="mt-0.5">{t.texto}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
