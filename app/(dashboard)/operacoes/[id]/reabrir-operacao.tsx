'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { RotateCcw } from 'lucide-react';
import { labelEtapa, type EtapaFluxo } from '@/lib/workflow';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { reabrirOperacao } from './actions';

/** Desfaz um cancelamento. A página só mostra para admin; o servidor confere de novo. */
export function ReabrirOperacao({ operacaoId, etapa }: { operacaoId: string; etapa: EtapaFluxo }) {
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function reabrir() {
    setErro(null);
    startTransition(async () => {
      const r = await reabrirOperacao(operacaoId, motivo);
      if (!r.ok) return setErro(r.error);
      setAberto(false);
      toast.success(`Operação reaberta em ${labelEtapa(etapa)}`);
    });
  }

  return (
    <>
      <Button
        variant="outline"
        className="h-10 px-4 text-sm"
        onClick={() => {
          setMotivo('');
          setErro(null);
          setAberto(true);
        }}
      >
        <RotateCcw className="size-4" />
        Reabrir operação
      </Button>

      <Dialog open={aberto} onOpenChange={(open) => !pending && setAberto(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reabrir operação</DialogTitle>
            <DialogDescription>
              Ela volta para <strong className="text-neutral-900">{labelEtapa(etapa)}</strong>, a
              etapa em que estava. O preço, os documentos e os pareceres continuam como ficaram.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="motivo-reabrir">Motivo *</Label>
            <textarea
              id="motivo-reabrir"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              rows={3}
              disabled={pending}
              placeholder="Ex.: a penhora foi retirada"
              className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-900"
            />
            {erro && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                {erro}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAberto(false)} disabled={pending}>
              Voltar
            </Button>
            <Button onClick={reabrir} disabled={pending || !motivo.trim()}>
              {pending && <Spinner />}
              {pending ? 'Reabrindo…' : 'Reabrir operação'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
