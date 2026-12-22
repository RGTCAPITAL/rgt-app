'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
      <div className="flex min-w-48 flex-col gap-2">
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
          className="w-full rounded-lg border border-neutral-300 bg-white p-3 text-sm outline-none placeholder:text-neutral-400 focus:border-sky-600"
        />
        <div className="flex gap-2">
          <Button type="button" size="sm" onClick={salvar} disabled={pending}>
            {pending && <Spinner size={3} />}
            Salvar
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setValor(atual ?? '');
              setEditando(false);
            }}
            disabled={pending}
          >
            Cancelar
          </Button>
        </div>
      </div>
    );
  }

  if (!atual) {
    return podeEditar ? (
      <button
        type="button"
        onClick={() => setEditando(true)}
        className="flex items-center gap-1.5 text-sm font-medium text-sky-700 hover:underline"
      >
        <Plus className="size-4" />
        Anotar
      </button>
    ) : (
      <span className="text-sm text-neutral-500">—</span>
    );
  }

  return (
    <div className="group flex items-start gap-3">
      <p className="flex-1 text-sm whitespace-pre-wrap text-neutral-800">{atual}</p>
      {podeEditar && (
        <button
          type="button"
          onClick={() => setEditando(true)}
          aria-label="Editar observação"
          className="flex shrink-0 items-center gap-1 text-sm font-medium text-sky-700 hover:underline"
        >
          <Pencil className="size-3.5" />
          Editar
        </button>
      )}
    </div>
  );
}
