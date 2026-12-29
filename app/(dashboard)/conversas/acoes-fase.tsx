'use client';

import { useRouter } from 'next/navigation';
import { FilePenLine } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ID_RESPOSTA, useRascunho } from './rascunho';

/**
 * Leva para o cadastro da operação com o credor preenchido. Antes do "quer a
 * proposta" o botão é discreto e leva à pergunta que falta.
 */
export function BotaoVirarOperacao({
  href,
  pronto,
  roboAtendendo,
  desligado,
}: {
  href: string;
  pronto: boolean;
  roboAtendendo: boolean;
  desligado: boolean;
}) {
  const router = useRouter();
  return (
    <Button
      variant={pronto ? 'default' : 'outline'}
      disabled={desligado}
      className={cn('grow', pronto && 'h-11 text-base font-semibold')}
      onClick={(e) => {
        if (pronto) {
          router.push(href);
          return;
        }
        if (roboAtendendo) {
          toast.info('O robô ainda está perguntando. Assuma a conversa para responder por ele.');
          return;
        }
        toast.info('Antes, marque se o credor quer receber a proposta.');
        const pergunta = e.currentTarget
          .closest('[data-fases]')
          ?.querySelector<HTMLElement>('[data-pergunta="interesse_em_vender"]');
        pergunta?.scrollIntoView({ block: 'nearest' });
        pergunta?.querySelector('button')?.focus();
        pergunta?.animate(
          [{ backgroundColor: '#fef3c7' }, { backgroundColor: 'transparent' }],
          1600,
        );
      }}
    >
      Virar operação
    </Button>
  );
}

/**
 * Escreve a mensagem na caixa de resposta; quem lê, ajusta e envia é a pessoa.
 * Some quando não dá para escrever agora: a caixa já diz o motivo.
 */
export function BotaoEscrever({ rotulo, mensagem }: { rotulo: string; mensagem: string }) {
  const { texto, setTexto, podeEscrever } = useRascunho();
  if (!podeEscrever) return null;
  return (
    <Button
      className="basis-full"
      onClick={(e) => {
        // Na tela estreita o checklist aberto esconderia a caixa de resposta.
        e.currentTarget.closest('details')?.removeAttribute('open');
        // Não apaga o que a pessoa já tinha escrito, nem repete o pedido.
        if (!texto.includes(mensagem))
          setTexto(texto.trim() ? `${texto.trim()}\n\n${mensagem}` : mensagem);
        document.getElementById(ID_RESPOSTA)?.focus();
      }}
    >
      <FilePenLine className="size-4" />
      {rotulo}
    </Button>
  );
}
