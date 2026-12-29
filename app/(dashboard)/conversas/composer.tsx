'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { LIMITE_TEXTO_WHATSAPP } from '@/lib/whatsapp/conversas';
import { responderConversa } from './actions';
import { ID_RESPOSTA, useRascunho } from './rascunho';

/**
 * Caixa de resposta do broker. `bloqueio` vem do servidor já com o motivo em
 * português — a tela mostra o porquê em vez de um botão cinza mudo. A action
 * confere tudo de novo: o bloqueio aqui é conforto, não segurança.
 */
export function Composer({
  conversaId,
  bloqueio,
}: {
  conversaId: string;
  bloqueio: string | null;
}) {
  const router = useRouter();
  const { texto, setTexto } = useRascunho();
  const [pending, startTransition] = useTransition();

  function enviar() {
    if (!texto.trim() || pending) return;
    startTransition(async () => {
      const r = await responderConversa(conversaId, texto);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setTexto('');
      router.refresh();
    });
  }

  if (bloqueio) {
    return (
      <p className="border-t border-neutral-200 bg-white px-4 py-4 text-sm text-neutral-700">
        {bloqueio}
      </p>
    );
  }

  return (
    <form
      className="flex items-end gap-3 border-t border-neutral-200 bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault();
        enviar();
      }}
    >
      <Textarea
        id={ID_RESPOSTA}
        aria-label="Resposta ao credor"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          // Enter puro quebra linha, como no WhatsApp Web com mensagem longa.
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            enviar();
          }
        }}
        maxLength={LIMITE_TEXTO_WHATSAPP}
        rows={2}
        placeholder="Escreva a resposta… (Ctrl+Enter envia)"
        // O pedido de documentos tem várias linhas: cresce até aqui e depois rola.
        className="max-h-72 min-h-0 flex-1 resize-none"
        disabled={pending}
      />
      {/* Ícone e palavra: quem não conhece o aviãozinho sabe o que o botão faz. */}
      <Button type="submit" disabled={pending || !texto.trim()}>
        {pending ? <Spinner /> : <Send className="size-4" />}
        Enviar
      </Button>
    </form>
  );
}
