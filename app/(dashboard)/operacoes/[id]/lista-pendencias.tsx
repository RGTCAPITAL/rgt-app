'use client';

import { Fragment, startTransition, useState } from 'react';
import { toast } from 'sonner';
import { Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fmtDataBR } from '@/lib/formatters';
import { cn } from '@/lib/utils';
import type { CorPrazo, ItemPendencia, ResumoOutros } from '@/lib/tarefas/pendencias';
import { atualizarStatusTarefa } from './tarefas-actions';

/** Quantas aparecem no cartão; o resto fica na aba Tarefas. */
const LIMITE = 6;

const BORDA_MINHA: Record<CorPrazo, string> = {
  vermelho: 'border-red-600',
  amarelo: 'border-amber-500',
  neutro: 'border-neutral-900',
};

/**
 * Lista do cartão "Pendências" (achado 15 de 22/12): as tarefas de quem está
 * vendo vêm primeiro, com a barra à esquerda na cor do prazo; as dos outros
 * ficam sem barra. "Marcar feita" fecha a tarefa ali mesmo.
 */
export function ListaPendencias({ itens }: { itens: ItemPendencia[] }) {
  // Os ids que estão sendo marcados: o carregando aparece só no item clicado.
  const [marcando, setMarcando] = useState<ReadonlySet<string>>(() => new Set());

  function marcarFeita(id: string) {
    setMarcando((s) => new Set(s).add(id));
    startTransition(async () => {
      // A action já atualiza a página (revalidatePath) na mesma resposta.
      const res = await atualizarStatusTarefa(id, 'concluida');
      setMarcando((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success('Tarefa marcada como feita.');
    });
  }

  const visiveis = itens.slice(0, LIMITE);

  return (
    <ul className="space-y-3">
      {visiveis.map((t) => {
        const ocupado = marcando.has(t.id);
        return (
          <li
            key={t.id}
            className={cn(
              'border-l-2 py-1 pl-3 leading-snug',
              t.minha ? BORDA_MINHA[t.cor] : 'border-transparent',
            )}
          >
            <div
              className={cn(
                'text-sm',
                t.minha ? 'font-medium text-neutral-900' : 'text-neutral-700',
              )}
            >
              {t.titulo}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-neutral-500">
              <span>{t.quem}</span>
              {t.prazo && (
                <>
                  <span aria-hidden>·</span>
                  <SeloPrazo prazo={t.prazo} cor={t.cor} />
                </>
              )}
              {t.prontaParaFechar && (
                <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                  pronta para fechar
                </span>
              )}
            </div>
            {t.podeMarcar && (
              <Button
                size="xs"
                variant="outline"
                className="mt-2"
                disabled={ocupado}
                onClick={() => marcarFeita(t.id)}
              >
                {ocupado ? <Loader2 className="animate-spin" /> : <Check />}
                Marcar feita
              </Button>
            )}
          </li>
        );
      })}
      {itens.length > LIMITE && (
        <li className="text-sm text-neutral-700">e mais {itens.length - LIMITE} na aba Tarefas</li>
      )}
    </ul>
  );
}

/** As tarefas dos outros em uma linha, para o jurídico (achado 13 de 22/12). */
export function PendenciasDosOutros({ grupos }: { grupos: ResumoOutros[] }) {
  if (grupos.length === 0) return null;
  return (
    <p className="text-sm text-neutral-700">
      {grupos.map((g, i) => (
        <Fragment key={g.rotulo}>
          {i > 0 && ' · '}
          {g.rotulo}: {g.total}
          {g.atrasadas > 0 && (
            <span className="font-medium text-red-700">
              {' '}
              ({g.atrasadas} {g.atrasadas === 1 ? 'atrasada' : 'atrasadas'})
            </span>
          )}
        </Fragment>
      ))}
    </p>
  );
}

function SeloPrazo({ prazo, cor }: { prazo: string; cor: CorPrazo }) {
  if (cor === 'vermelho')
    return (
      <span className="rounded bg-red-50 px-1.5 font-medium text-red-700">
        venceu {fmtDataBR(prazo)}
      </span>
    );
  if (cor === 'amarelo')
    return (
      <span className="rounded bg-amber-50 px-1.5 font-medium text-amber-800">vence hoje</span>
    );
  return <span>vence {fmtDataBR(prazo)}</span>;
}
