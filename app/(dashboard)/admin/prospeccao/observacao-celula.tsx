'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Pencil, Plus } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { salvarObservacao } from './actions';

/**
 * Coluna "Observação" do Banco de processos: anotação livre da gestão,
 * editada ali mesmo na linha (pedido do Renato em 03/12/2026).
 */
export function ObservacaoCelula({
  id,
  texto,
  podeEditar,
}: {
  id: string;
  texto: string | null;
  podeEditar: boolean;
}) {
  const router = useRouter();
  const [editando, setEditando] = useState(false);
  // O texto salvo aparece na hora, sem esperar a tela recarregar.
  const [atual, setAtual] = useState(texto);
  const [valor, setValor] = useState(texto ?? '');
  const [pending, startTransition] = useTransition();

  function salvar() {
    if (valor.trim() === (atual ?? '').trim()) {
      setEditando(false);
      return;
    }
    startTransition(async () => {
      const r = await salvarObservacao(id, valor);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setAtual(valor.trim() || null);
      setEditando(false);
      router.refresh();
    });
  }

  if (editando) {
    return (
      <div className="flex min-w-48 flex-col gap-1.5">
        <textarea
          autoFocus
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) salvar();
            if (e.key === 'Escape') {
              setValor(atual ?? '');
              setEditando(false);
            }
          }}
          rows={3}
          disabled={pending}
          placeholder="Ex.: credor já foi contatado por outro escritório"
          className="w-full rounded-md border border-neutral-300 bg-white p-2 text-xs outline-none focus:border-sky-600"
        />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={salvar}
            disabled={pending}
            className="flex items-center gap-1 rounded bg-sky-600 px-2 py-1 text-xs font-medium text-white hover:bg-sky-700"
          >
            {pending && <Spinner size={3} />}
            Salvar
          </button>
          <button
            type="button"
            onClick={() => {
              setValor(atual ?? '');
              setEditando(false);
            }}
            disabled={pending}
            className="px-1 text-xs text-neutral-500 hover:underline"
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  if (!atual) {
    return podeEditar ? (
      <button
        type="button"
        onClick={() => setEditando(true)}
        className="flex items-center gap-1 text-xs text-neutral-400 hover:text-sky-700"
      >
        <Plus className="size-3" />
        Anotar
      </button>
    ) : (
      <span className="text-xs text-neutral-300">—</span>
    );
  }

  return (
    <div className="group flex max-w-56 items-start gap-1.5">
      <p className="text-xs whitespace-pre-wrap text-neutral-700">{atual}</p>
      {podeEditar && (
        <button
          type="button"
          onClick={() => setEditando(true)}
          aria-label="Editar observação"
          className="shrink-0 text-neutral-300 hover:text-sky-700"
        >
          <Pencil className="size-3" />
        </button>
      )}
    </div>
  );
}
