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
  /**
   * Na precificação: "Enviei a proposta ao credor" como botão principal
   * (preto) ou secundário (contorno), conforme o passo da vez (achado 11).
   */
  destaque?: boolean;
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
  destaque = true,
}: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [novaEtapa, setNovaEtapa] = useState<Etapa | ''>('');
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const opcoes = transicoesPermitidas(etapaAtual);
  const terminal = opcoes.length === 0;
  const emAceite = etapaAtual === 'aceite';
  const cancelando = novaEtapa === 'cancelada';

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
      toast.success(cancelando ? 'Operação cancelada' : `Operação movida para ${destino}`);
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
      const res = await registrarAceite(operacaoId, false, precoProposto);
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
          <p className="text-center text-sm text-neutral-700">Defina o preço primeiro.</p>
        )}
        <Button
          variant={destaque ? 'default' : 'outline'}
          disabled={pending || !temPreco}
          onClick={marcarEnviada}
          className="h-12 w-full text-base font-semibold"
        >
          {pending ? <Spinner /> : <Send className="size-5" />}
          Enviei a proposta ao credor
        </Button>
        {erro && <div className="text-sm text-red-700">{erro}</div>}
      </div>
    );
  }

  // Resposta do credor: dentro do cartão da proposta, até ele aceitar. Depois
  // da recusa sobra o aceite, para quando ele volta atrás no mesmo valor.
  if (variante === 'resposta') {
    if (!podeResponder || !emAceite || precoAceito === true) return null;
    const recusou = precoAceito === false;
    return (
      <div className="space-y-2">
        {!temPreco && (
          <p className="text-center text-sm text-neutral-700">Defina o preço primeiro.</p>
        )}
        {/* Sim em verde, não em vermelho (achado 10 do teste de 22/12). */}
        <div className={cn('grid gap-3', !recusou && 'grid-cols-2')}>
          {/* Aceitar confirma o valor que já está salvo. */}
          <AlertDialog>
            <AlertDialogTrigger
              disabled={pending || !temPreco}
              render={
                <button
                  type="button"
                  className={cn(
                    buttonVariants({ variant: recusou ? 'outline' : 'sim' }),
                    'h-12 text-base disabled:opacity-40',
                  )}
                />
              }
            >
              {pending ? <Spinner /> : <Check className="size-5" />}
              {recusou ? 'O credor voltou atrás e aceitou' : 'Aceitar proposta'}
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Registrar o aceite do credor?</AlertDialogTitle>
                <AlertDialogDescription>
                  Confirma que o credor aceitou{' '}
                  <strong className="text-neutral-900">
                    {temPreco ? fmtBRL(precoProposto) : ''}
                  </strong>
                  . A operação segue para a due diligence.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction variant="sim" onClick={aceitarValorAtual}>
                  Confirmar aceite
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          {!recusou && (
            <AlertDialog>
              <AlertDialogTrigger
                disabled={pending}
                render={
                  <button
                    type="button"
                    className={cn(
                      buttonVariants({ variant: 'nao' }),
                      'h-12 text-base disabled:opacity-40',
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
                    A operação fica marcada como <strong>recusada pelo credor</strong>. Depois você
                    pode negociar outro valor.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Voltar</AlertDialogCancel>
                  <AlertDialogAction variant="nao" onClick={registrarRecusa}>
                    Sim, registrar recusa
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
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
                className="h-10 rounded-md border border-neutral-200 bg-white px-3 text-sm text-neutral-900 outline-none focus:border-neutral-900"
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
              <Label htmlFor="observacao">
                {cancelando ? 'Motivo do cancelamento *' : 'Observação para o histórico (opcional)'}
              </Label>
              <textarea
                id="observacao"
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                rows={3}
                disabled={pending}
                placeholder={
                  cancelando
                    ? 'Ex.: o credor desistiu da venda'
                    : 'Ex.: cliente aprovou por telefone, aguardar assinatura'
                }
                className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-900"
              />
              {cancelando && (
                <p className="text-sm text-neutral-700">
                  A operação é encerrada. Depois, só um admin consegue reabrir.
                </p>
              )}
            </div>

            {erro && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                {erro}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={pending}>
              {cancelando ? 'Voltar' : 'Cancelar'}
            </Button>
            <Button
              variant={cancelando ? 'nao' : 'default'}
              onClick={confirmar}
              disabled={pending || !novaEtapa || (cancelando && !observacao.trim())}
            >
              {pending && <Spinner />}
              {pending ? 'Salvando…' : cancelando ? 'Cancelar operação' : 'Confirmar mudança'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
