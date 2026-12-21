'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { ArrowRight, Check, Send, X } from 'lucide-react';
import { enviarProposta, mudarEtapa, registrarAceite } from './actions';
import { labelEtapa, transicoesPermitidas, type Etapa } from '@/lib/workflow';
import { Button, buttonVariants } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

type Props = {
  operacaoId: string;
  etapaAtual: string;
  podeAvancar: boolean;
  precoAceito: boolean | null;
  precoProposto: number | null;
  /** 'botao': o botão Mudar etapa (cabeçalho). 'resposta': aceitou/recusou (cartão da proposta). */
  variante?: 'botao' | 'resposta';
  /** Na variante 'resposta': quem toca a proposta (o jurídico só lê). */
  podeResponder?: boolean;
};

function fmtBRL(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function AcoesEtapa({
  operacaoId,
  etapaAtual,
  podeAvancar,
  precoAceito,
  precoProposto,
  variante = 'botao',
  podeResponder = true,
}: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [novaEtapa, setNovaEtapa] = useState<Etapa | ''>('');
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const opcoes = transicoesPermitidas(etapaAtual);
  const terminal = opcoes.length === 0;
  const emAceite = etapaAtual === 'aceite';

  function abrir() {
    setNovaEtapa(opcoes[0] ?? '');
    setObservacao('');
    setErro(null);
    setModalOpen(true);
  }

  function confirmar() {
    if (!novaEtapa) return;
    setErro(null);
    const destino = labelEtapa(novaEtapa);
    startTransition(async () => {
      const res = await mudarEtapa(operacaoId, novaEtapa, observacao);
      if (!res.ok) {
        setErro(res.error);
        toast.error(res.error);
        return;
      }
      setModalOpen(false);
      toast.success(`Operação movida para ${destino}`);
    });
  }

  /** Aceita o valor que já está na tela, sem repedir o número. */
  function aceitarValorAtual() {
    setErro(null);
    startTransition(async () => {
      const res = await registrarAceite(operacaoId, true, precoProposto);
      if (!res.ok) {
        setErro(res.error);
        toast.error(res.error);
        return;
      }
      toast.success('Aceite do credor registrado');
    });
  }

  function registrarRecusa() {
    setErro(null);
    startTransition(async () => {
      const res = await registrarAceite(operacaoId, false, null);
      if (!res.ok) {
        setErro(res.error);
        toast.error(res.error);
        return;
      }
      toast.success('Recusa registrada');
    });
  }

  const temPreco = precoProposto !== null && precoProposto > 0;

  function marcarEnviada() {
    setErro(null);
    startTransition(async () => {
      const res = await enviarProposta(operacaoId);
      if (!res.ok) {
        setErro(res.error);
        toast.error(res.error);
        return;
      }
      toast.success('Proposta enviada. Agora é esperar a resposta do credor.');
    });
  }

  // Precificação: o estagiário manda a proposta e marca aqui (antes só a
  // gestão conseguia passar pra Aceite, pelo "Mudar etapa").
  if (variante === 'resposta' && etapaAtual === 'precificacao') {
    if (!podeResponder) return null;
    return (
      <div className="space-y-2">
        {!temPreco && (
          <p className="text-center text-xs text-neutral-500">
            Defina o pagamento ao cedente antes de mandar a proposta.
          </p>
        )}
        <Button
          disabled={pending || !temPreco}
          onClick={marcarEnviada}
          className="h-12 w-full bg-sky-600 text-base font-semibold text-white hover:bg-sky-700"
        >
          {pending ? <Spinner /> : <Send className="size-5" />}
          Enviei a proposta ao credor
        </Button>
        {erro && <div className="text-sm text-red-700">{erro}</div>}
      </div>
    );
  }

  // Resposta do credor: dentro do cartão da proposta, só enquanto ninguém respondeu.
  if (variante === 'resposta') {
    if (!podeResponder || !emAceite || precoAceito !== null) return null;
    return (
      <div className="space-y-2">
        {!temPreco && (
          <p className="text-center text-xs text-neutral-500">
            Defina o pagamento ao cedente antes de registrar a resposta.
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          {/* Aceitar confirma o valor que já está salvo. */}
          <AlertDialog>
            <AlertDialogTrigger
              disabled={pending || !temPreco}
              render={
                <button
                  type="button"
                  className={cn(
                    buttonVariants(),
                    'h-12 bg-emerald-600 text-base text-white hover:bg-emerald-700 disabled:opacity-40',
                  )}
                />
              }
            >
              {pending ? <Spinner /> : <Check className="size-5" />}
              Aceitar proposta
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Registrar o aceite do credor?</AlertDialogTitle>
                <AlertDialogDescription>
                  Confirma que o credor aceitou{' '}
                  <strong className="text-neutral-900">
                    {temPreco ? fmtBRL(precoProposto) : ''}
                  </strong>
                  . A operação segue para a due diligence. Se o valor está errado, cancele e ajuste
                  o preço.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={aceitarValorAtual}
                  className="bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  Confirmar aceite
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          {/* Recusa não tem desfazer pela tela: pede confirmação. */}
          <AlertDialog>
            <AlertDialogTrigger
              disabled={pending}
              render={
                <button
                  type="button"
                  className={cn(
                    buttonVariants({ variant: 'destructive' }),
                    'h-12 bg-red-600 text-base text-white hover:bg-red-700 disabled:opacity-40',
                  )}
                />
              }
            >
              {pending ? <Spinner /> : <X className="size-5" />}
              Recusar proposta
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Registrar recusa do credor?</AlertDialogTitle>
                <AlertDialogDescription>
                  A operação fica marcada como <strong>recusada pelo credor</strong>. Não há botão
                  pra desfazer — reverter exige mudar a etapa manualmente.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Voltar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={registrarRecusa}
                  className="bg-red-600 text-white hover:bg-red-700"
                >
                  Sim, registrar recusa
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
        {erro && <div className="text-sm text-red-700">{erro}</div>}
      </div>
    );
  }

  if (!podeAvancar || terminal) return null;

  return (
    <>
      <Button onClick={abrir} className="h-10 px-4 text-sm">
        Mudar etapa
        <ArrowRight className="size-4" />
      </Button>

      {erro && !modalOpen && (
        <div className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {erro}
        </div>
      )}

      <Dialog open={modalOpen} onOpenChange={(open) => !pending && setModalOpen(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mudar etapa</DialogTitle>
            <DialogDescription>
              Etapa atual: <strong className="text-neutral-900">{labelEtapa(etapaAtual)}</strong>
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="nova-etapa">Nova etapa *</Label>
              <select
                id="nova-etapa"
                value={novaEtapa}
                onChange={(e) => setNovaEtapa(e.target.value as Etapa)}
                disabled={pending}
                className="h-9 rounded-md border border-neutral-200 bg-white px-3 text-sm text-neutral-900 outline-none focus:border-neutral-900"
              >
                {opcoes.map((et) => (
                  <option key={et} value={et}>
                    {labelEtapa(et)}
                    {et === 'cancelada' ? ' (cancelar operação)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="observacao">Observação (opcional)</Label>
              <textarea
                id="observacao"
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                rows={3}
                disabled={pending}
                placeholder="Ex: cliente aprovou por telefone, aguardar assinatura"
                className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-900"
              />
              <span className="text-xs text-neutral-500">
                Fica gravada no histórico junto com a mudança.
              </span>
            </div>

            {erro && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                {erro}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button onClick={confirmar} disabled={pending || !novaEtapa}>
              {pending && <Spinner />}
              {pending ? 'Salvando…' : 'Confirmar mudança'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
