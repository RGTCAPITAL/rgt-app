'use client';

import { Fragment, useState } from 'react';
import { toast } from 'sonner';
import { Copy, Eye, FileText, MessageCircle, Pencil } from 'lucide-react';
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
import { partesWhatsApp } from '@/lib/whatsapp/formatacao';

/**
 * "Gerar proposta": abre o texto pronto (resumo do processo, valores e preço),
 * deixa ajustar uma palavra se precisar, e manda pro WhatsApp ou copia.
 *
 * O texto aparece como um balão de WhatsApp, igual ao da tela Hoje, com
 * negrito de verdade no lugar dos asteriscos (achado 12 do teste de 22/12:
 * o texto cru, em letra de máquina, parecia código). "Editar texto" abre a
 * caixa para ajustar. O que vai para o WhatsApp, ou é copiado, continua com
 * os asteriscos, que é o formato do WhatsApp.
 *
 * Abre o WhatsApp do aparelho de quem clica (wa.me). Enviar pelo número da RGT
 * dentro da plataforma depende do chip e dos modelos aprovados pela Meta.
 */
export function GerarProposta({
  texto,
  telefone,
  motivoBloqueio,
  destaque = false,
  aoGerar,
  alinhamento = 'direita',
}: {
  /** null quando ainda não dá pra gerar (sem preço, sem conta). */
  texto: string | null;
  telefone: string | null;
  motivoBloqueio: string | null;
  /** Botão principal (preto, maior): quando gerar a proposta é o passo da vez. */
  destaque?: boolean;
  /** Chamado ao copiar ou abrir no WhatsApp: a proposta saiu daqui. */
  aoGerar?: () => void;
  /** 'direita': no canto do cabeçalho. 'esquerda': dentro dos passos. */
  alinhamento?: 'direita' | 'esquerda';
}) {
  const [aberto, setAberto] = useState(false);
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState(texto ?? '');

  async function copiar() {
    aoGerar?.();
    try {
      await navigator.clipboard.writeText(rascunho);
      toast.success('Proposta copiada');
    } catch {
      // Na caixa de texto dá para selecionar com os asteriscos do WhatsApp.
      setEditando(true);
      toast.error('Não consegui copiar. Selecione o texto e copie à mão.');
    }
  }

  const botao = (
    <Button
      size={destaque ? 'lg' : 'sm'}
      variant={destaque ? 'default' : 'outline'}
      disabled={!texto}
      onClick={() => {
        setRascunho(texto ?? '');
        setEditando(false);
        setAberto(true);
      }}
    >
      <FileText className="size-4" />
      Gerar proposta
    </Button>
  );
  // O motivo do botão travado fica escrito, não escondido no "passar o mouse".
  const motivo =
    !texto && motivoBloqueio ? (
      <span className="text-sm text-neutral-700">{motivoBloqueio}</span>
    ) : null;

  const partes = partesWhatsApp(rascunho);

  return (
    <>
      {alinhamento === 'esquerda' ? (
        <div className="flex flex-wrap items-center gap-3">
          {botao}
          {motivo}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {motivo}
          {botao}
        </div>
      )}

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Proposta ao credor</DialogTitle>
            <DialogDescription>Confira o texto antes de mandar.</DialogDescription>
          </DialogHeader>

          {editando ? (
            <Textarea
              aria-label="Texto da proposta"
              value={rascunho}
              onChange={(e) => setRascunho(e.target.value)}
              rows={18}
              className="max-h-[60vh] text-sm"
            />
          ) : (
            // Mesmo fundo e mesmo balão da tela Hoje.
            <div className="max-h-[60vh] overflow-y-auto rounded-xl bg-[#efeae2] p-3 sm:p-4">
              <div className="ml-auto max-w-[92%] rounded-lg rounded-tr-sm bg-[#d9fdd3] px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-neutral-900 shadow-sm">
                {partes.length > 0
                  ? partes.map((p, i) =>
                      p.negrito ? (
                        <strong key={i} className="font-semibold">
                          {p.texto}
                        </strong>
                      ) : (
                        <Fragment key={i}>{p.texto}</Fragment>
                      ),
                    )
                  : 'Texto vazio. Use Editar texto.'}
              </div>
            </div>
          )}

          <DialogFooter className="flex-col gap-3 sm:flex-col sm:items-stretch">
            <span className="text-sm text-neutral-700">
              {telefone
                ? `Vai abrir a conversa com ${telefone}.`
                : 'Sem telefone cadastrado: você escolhe o contato.'}
            </span>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditando((v) => !v)}>
                {editando ? <Eye className="size-4" /> : <Pencil className="size-4" />}
                {editando ? 'Ver como fica' : 'Editar texto'}
              </Button>
              <Button variant="outline" size="sm" onClick={copiar}>
                <Copy className="size-4" />
                Copiar
              </Button>
              <a
                href={linkWhatsApp(rascunho, telefone)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => aoGerar?.()}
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
