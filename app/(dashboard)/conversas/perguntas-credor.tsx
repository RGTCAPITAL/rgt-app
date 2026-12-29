'use client';

import { useOptimistic, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, CircleAlert, Clock3 } from 'lucide-react';
import { toast } from 'sonner';
import { escolhida, type Pergunta, type ValorResposta } from '@/lib/crm/qualificacao';
import { cn } from '@/lib/utils';
import { responderQualificacao } from './actions';
import { Marca, PARADA } from './parada';

/**
 * As perguntas que qualificam o credor. Quem está na conversa responde com um
 * clique; respondida, a pergunta vira uma linha com ✓ e "Mudar". Enquanto o
 * robô conversa, é ele quem marca, e aqui só se lê.
 */
export function PerguntasCredor({
  conversaId,
  perguntas,
  podeResponder,
}: {
  conversaId: string;
  perguntas: Pergunta[];
  podeResponder: boolean;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [atuais, marcar] = useOptimistic(
    perguntas,
    (lista, nova: { campo: string; valor: ValorResposta }) =>
      lista.map((p) => (p.campo === nova.campo ? { ...p, resposta: nova.valor } : p)),
  );
  const [mudando, setMudando] = useState<string | null>(null);

  function responder(campo: string, valor: ValorResposta) {
    setMudando(null);
    startTransition(async () => {
      marcar({ campo, valor });
      const r = await responderQualificacao(conversaId, campo, valor);
      if (!r.ok) toast.error(r.error);
      router.refresh();
    });
  }

  return atuais.map((p) => {
    const resposta = escolhida(p);
    if (resposta && mudando !== p.campo) {
      const ruim = resposta.tom === 'ruim';
      return (
        <li key={p.campo} data-pergunta={p.campo} className={PARADA}>
          <Marca>
            {ruim ? (
              <CircleAlert className="text-red-700" />
            ) : resposta.tom === 'espera' ? (
              <Clock3 className="text-neutral-500" />
            ) : (
              <Check className="text-green-700" strokeWidth={3} />
            )}
          </Marca>
          <span
            className={cn('min-w-0 flex-1', ruim ? 'font-medium text-red-700' : 'text-neutral-600')}
          >
            {resposta.dito}
          </span>
          {podeResponder && (
            <button
              type="button"
              aria-label={`Mudar a resposta: ${resposta.dito}`}
              onClick={() => setMudando(p.campo)}
              className="-mr-2 h-8 shrink-0 rounded-md px-2 text-neutral-600 underline-offset-2 hover:text-neutral-900 hover:underline"
            >
              Mudar
            </button>
          )}
        </li>
      );
    }

    const larga = p.opcoes.length === 3;
    return (
      <li
        key={p.campo}
        data-pergunta={p.campo}
        className={cn(
          PARADA,
          podeResponder && (larga ? 'flex-col items-stretch gap-1.5 py-1.5' : 'py-0.5'),
        )}
      >
        <Marca className={larga && podeResponder ? 'top-2 translate-y-0' : undefined}>
          <span className="size-4 rounded-full border-2 border-amber-600" />
        </Marca>
        <span className="min-w-0 flex-1 font-medium text-neutral-900">{p.pergunta}</span>
        {!podeResponder ? null : p.opcoes.length > 3 ? (
          <select
            aria-label={p.pergunta}
            value={resposta ? String(resposta.valor) : ''}
            onChange={(e) => responder(p.campo, e.target.value)}
            className="h-8 shrink-0 cursor-pointer rounded-lg border border-neutral-300 bg-white px-2 text-sm text-neutral-900 hover:bg-neutral-50"
          >
            <option value="" disabled>
              Escolher
            </option>
            {p.opcoes.map((o) => (
              <option key={String(o.valor)} value={String(o.valor)}>
                {o.rotulo}
              </option>
            ))}
          </select>
        ) : (
          <span role="group" aria-label={p.pergunta} className="flex shrink-0 gap-1">
            {p.opcoes.map((o) => {
              const atual = o.valor === p.resposta;
              return (
                <button
                  key={String(o.valor)}
                  type="button"
                  aria-pressed={atual}
                  onClick={() => responder(p.campo, o.valor)}
                  className={cn(
                    'h-8 min-w-11 cursor-pointer rounded-lg border px-2 font-medium whitespace-nowrap',
                    larga && 'flex-auto',
                    atual
                      ? 'border-neutral-900 bg-neutral-100 text-neutral-900'
                      : 'border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-100',
                  )}
                >
                  {o.rotulo}
                </button>
              );
            })}
          </span>
        )}
      </li>
    );
  });
}
