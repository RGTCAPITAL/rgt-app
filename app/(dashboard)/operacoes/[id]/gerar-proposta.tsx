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
import { cn } from '@/lib/utils';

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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-neutral-200 p-3">
        <div className="flex items-start gap-2 text-xs text-neutral-600">
          <FileText className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong className="text-neutral-900">Gerar proposta</strong>: resumo com os dados do
            processo, os valores e o preço, pronto pra mandar no WhatsApp.
            {motivoBloqueio && <span className="block text-amber-700">{motivoBloqueio}</span>}
          </span>
        </div>
        <Button
          size="sm"
          disabled={!texto}
          onClick={() => {
            setRascunho(texto ?? '');
            setAberto(true);
          }}
        >
          <FileText className="size-3.5" />
          Gerar proposta
        </Button>
      </div>

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Proposta ao credor</DialogTitle>
            <DialogDescription>
              Confira antes de mandar. Dá pra ajustar o texto aqui; os valores vêm da conta da
              operação.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={rascunho}
            onChange={(e) => setRascunho(e.target.value)}
            rows={18}
            className="font-mono text-xs"
          />
          <DialogFooter className="gap-2 sm:justify-between">
            <span className="self-center text-[11px] text-neutral-500">
              {telefone
                ? `Vai abrir a conversa com ${telefone}.`
                : 'Sem telefone no lead: você escolhe o contato.'}
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={copiar}>
                <Copy className="size-3.5" />
                Copiar
              </Button>
              <a
                href={linkWhatsApp(rascunho, telefone)}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ size: 'sm' }),
                  'bg-emerald-600 text-white hover:bg-emerald-700',
                )}
              >
                <MessageCircle className="size-3.5" />
                Abrir no WhatsApp
              </a>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
