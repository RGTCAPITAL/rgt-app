'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Copy, FileText, MessageCircle } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { linkWhatsApp } from '@/lib/precificacao/proposta';

/**
 * "Gerar proposta": abre o texto pronto (resumo do processo, valores e preço),
 * deixa ajustar uma palavra se precisar, e manda pro WhatsApp ou copia.
 *
 * Abre o WhatsApp do aparelho de quem clica (wa.me). Enviar pelo número da RGT
 * dentro da plataforma depende do chip e dos modelos aprovados pela Meta.
 */
export function GerarProposta({
  texto,
  telefone,
  motivoBloqueio,
}: {
  /** null quando ainda não dá pra gerar (sem preço, sem conta). */
  texto: string | null;
  telefone: string | null;
  motivoBloqueio: string | null;
}) {
  const [aberto, setAberto] = useState(false);
  const [rascunho, setRascunho] = useState(texto ?? '');

  async function copiar() {
    try {
      await navigator.clipboard.writeText(rascunho);
      toast.success('Proposta copiada');
    } catch {
      toast.error('Não consegui copiar. Selecione o texto e copie à mão.');
    }
  }

  return (
    <>
      {/* O motivo do botão travado fica escrito, não escondido no "passar o mouse". */}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {!texto && motivoBloqueio && (
          <span className="text-sm text-neutral-700">{motivoBloqueio}</span>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={!texto}
          onClick={() => {
            setRascunho(texto ?? '');
            setAberto(true);
          }}
        >
          <FileText className="size-4" />
          Gerar proposta
        </Button>
      </div>

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Proposta ao credor</DialogTitle>
            <DialogDescription>Confira e ajuste o texto antes de mandar.</DialogDescription>
          </DialogHeader>
          <Textarea
            value={rascunho}
            onChange={(e) => setRascunho(e.target.value)}
            rows={18}
            className="font-mono text-sm"
          />
          <DialogFooter className="gap-2 sm:justify-between">
            <span className="self-center text-sm text-neutral-700">
              {telefone
                ? `Vai abrir a conversa com ${telefone}.`
                : 'Sem telefone cadastrado: você escolhe o contato.'}
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={copiar}>
                <Copy className="size-4" />
                Copiar
              </Button>
              <a
                href={linkWhatsApp(rascunho, telefone)}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ size: 'sm' })}
              >
                <MessageCircle className="size-4" />
                Abrir no WhatsApp
              </a>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
