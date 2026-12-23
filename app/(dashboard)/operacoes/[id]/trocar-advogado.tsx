'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { UserRoundCog } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { trocarAdvogado } from './fluxo-actions';

/**
 * "Trocar advogado", no canto do cartão da DD Jurídica, só para gestão e admin
 * (achado 1b de 22/12): o jurídico vê apenas as operações dele, então alguém
 * precisa conseguir passar a operação para outro.
 */
export function TrocarAdvogado({
  operacaoId,
  opcoes,
  comEstagiario,
}: {
  operacaoId: string;
  /** Os outros advogados ativos (sem o de agora). */
  opcoes: { id: string; nome: string }[];
  /** Devolvida: o novo só recebe quando o estagiário responder. */
  comEstagiario: boolean;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [novo, setNovo] = useState('');
  const [pending, startTransition] = useTransition();

  function fechar() {
    setAberto(false);
    setNovo('');
  }

  function confirmar() {
    startTransition(async () => {
      const r = await trocarAdvogado(operacaoId, novo);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success('Advogado trocado');
      fechar();
      router.refresh();
    });
  }

  if (!aberto)
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setAberto(true)}
        className="text-neutral-700"
      >
        <UserRoundCog />
        Trocar advogado
      </Button>
    );

  return (
    <div className="w-full space-y-3 rounded-lg border border-neutral-200 p-4">
      <p className="text-sm text-neutral-800">
        {comEstagiario
          ? 'O novo advogado recebe a operação quando o estagiário responder.'
          : 'O novo advogado recebe a operação agora, para dar o parecer.'}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-60 flex-col gap-1.5">
          <span className="text-sm font-medium text-neutral-700">Novo advogado</span>
          <select
            autoFocus
            value={novo}
            onChange={(e) => setNovo(e.target.value)}
            disabled={pending}
            className="h-10 rounded-md border border-neutral-200 bg-white px-2 text-sm"
          >
            <option value="" disabled>
              Escolha…
            </option>
            {opcoes.map((o) => (
              <option key={o.id} value={o.id}>
                {o.nome}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={pending || !novo} onClick={confirmar} className="h-10 px-4">
          {pending && <Spinner />}
          Confirmar
        </Button>
        <Button variant="outline" disabled={pending} onClick={fechar} className="h-10 px-4">
          Cancelar
        </Button>
      </div>
    </div>
  );
}
