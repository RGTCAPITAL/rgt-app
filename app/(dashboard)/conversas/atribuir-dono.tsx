'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { atribuirDono } from './actions';

/**
 * Admin e gestão distribuem a conversa ali mesmo. Com ~15 contatos novos por
 * dia chegando sem dono (dado do Renato, 28/10), abrir o CRM pra cada um não
 * escala. O dono é o do lead: é ele que faz a conversa aparecer pro broker.
 *
 * Tirar de quem já era dono pede motivo (a comissão depende do dono; vai pro
 * histórico do credor). Dar dono a quem não tem segue com um clique.
 */
export function AtribuirDono({
  leadId,
  donoId,
  donos,
  desligado,
}: {
  leadId: string;
  donoId: string | null;
  donos: { id: string; nome: string | null }[];
  desligado?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [trocaPara, setTrocaPara] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');

  function atribuir(novo: string, motivoTroca?: string) {
    startTransition(async () => {
      const r = await atribuirDono(leadId, novo, motivoTroca);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setTrocaPara(null);
      setMotivo('');
      toast.success('Conversa atribuída. O broker foi avisado.');
      router.refresh();
    });
  }

  const nomeDe = (id: string | null) => donos.find((d) => d.id === id)?.nome ?? 'Sem nome';

  return (
    <>
      <label className="flex items-center gap-1.5 text-xs text-neutral-600">
        <span className="shrink-0">Dono:</span>
        <select
          value={donoId ?? ''}
          disabled={pending || desligado}
          onChange={(e) => {
            const novo = e.target.value;
            if (!novo || novo === donoId) return;
            if (donoId) setTrocaPara(novo);
            else atribuir(novo);
          }}
          className={`max-w-[11rem] truncate rounded-md border px-2 py-1 text-xs ${
            donoId
              ? 'border-neutral-200 bg-white'
              : 'border-amber-300 bg-amber-50 font-medium text-amber-900'
          }`}
        >
          {!donoId && <option value="">Sem dono — escolher</option>}
          {donos.map((d) => (
            <option key={d.id} value={d.id}>
              {d.nome ?? 'Sem nome'}
            </option>
          ))}
        </select>
        {pending && <Spinner />}
      </label>

      <Dialog
        open={trocaPara !== null}
        onOpenChange={(open) => {
          if (!open && !pending) {
            setTrocaPara(null);
            setMotivo('');
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Trocar o dono do credor?</DialogTitle>
            <DialogDescription>
              Sai de <strong>{nomeDe(donoId)}</strong> e vai pra{' '}
              <strong>{nomeDe(trocaPara)}</strong>. A comissão segue o dono, então o motivo fica
              guardado no histórico do credor.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Motivo (ex.: saiu da empresa, pediu pra passar)"
            maxLength={300}
            disabled={pending}
            autoFocus
          />
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setTrocaPara(null);
                setMotivo('');
              }}
              disabled={pending}
            >
              Cancelar
            </Button>
            <Button
              onClick={() => trocaPara && atribuir(trocaPara, motivo)}
              disabled={pending || !motivo.trim()}
            >
              {pending && <Spinner />}
              Trocar dono
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
