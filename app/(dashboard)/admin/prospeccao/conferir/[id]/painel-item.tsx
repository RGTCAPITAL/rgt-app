'use client';

import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { toast } from 'sonner';
import { Copy, ExternalLink, X } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { SITUACAO_TEXTO, type ItemConferencia, type QuemVendeu } from '@/lib/conferencia/tipos';
import { mascararCnj } from '@/lib/djen/mappers';
import { caixaTitulo } from '@/lib/prospeccao/devedor-curto';
import { cn } from '@/lib/utils';
import { Avisos, Etiqueta } from '../etiqueta';
import {
  chaveDe,
  fmtBRL,
  fmtDia,
  fmtNum,
  fmtPct,
  linkDoDiario,
  maisNovaPrimeiro,
  nomeDoCredor,
  umaVenda,
} from '../textos';

const QUEM: Record<QuemVendeu, string> = {
  credor: 'Parte do credor',
  advogado: 'Honorários do advogado',
  outro: 'Parte de outra pessoa',
  nao_diz: 'O texto não diz de quem é a parte',
};

/** O que o Diário disse de um precatório, para a pessoa conferir com os próprios olhos. */
export function PainelItem({
  item: i,
  hoje,
  onFechar,
}: {
  item: ItemConferencia;
  hoje: string;
  onFechar: () => void;
}) {
  const chave = chaveDe(i);
  const deAlagoas = i.situacao !== 'outro_tribunal';
  return (
    <DialogPrimitive.Root
      open
      modal={false}
      // Clicar em outra linha troca o precatório; não fecha o painel.
      disablePointerDismissal
      onOpenChange={(aberto) => !aberto && onFechar()}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Popup
          initialFocus={false}
          className="data-open:animate-in data-open:slide-in-from-right-8 data-open:fade-in-0 fixed inset-y-0 right-0 z-40 flex w-full max-w-[520px] flex-col border-l border-neutral-200 bg-white shadow-2xl outline-none"
        >
          <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-neutral-200 px-5">
            <Etiqueta situacao={chave} />
            <DialogPrimitive.Close render={<Button variant="ghost" />}>
              <X className="size-4" />
              Fechar
            </DialogPrimitive.Close>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-neutral-200 overflow-y-auto [overflow-wrap:anywhere]">
            <section className="px-5 py-5">
              <DialogPrimitive.Title className="text-xl font-semibold text-neutral-900">
                {nomeDoCredor(i)}
              </DialogPrimitive.Title>
              <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-sm text-neutral-800">
                {mascararCnj(i.numero)}
                <Button
                  variant="outline"
                  size="sm"
                  className="font-sans"
                  onClick={() => copiarNumero(i.numero)}
                >
                  <Copy />
                  Copiar
                </Button>
              </div>
              <dl className="mt-5 grid grid-cols-[140px_1fr] gap-y-2.5 text-sm">
                <Dado nome="Valor">{i.valor === null ? 'sem valor' : fmtBRL(i.valor)}</Dado>
                {i.orcamento && <Dado nome="Orçamento">{i.orcamento}</Dado>}
                {i.natureza && <Dado nome="Natureza">{i.natureza}</Dado>}
                {i.devedor && <Dado nome="Quem deve">{caixaTitulo(i.devedor)}</Dado>}
                {i.origem && <Dado nome="Processo de origem">{mascararCnj(i.origem)}</Dado>}
              </dl>
              <div className="mt-4 empty:hidden">
                <Avisos item={i} />
              </div>
            </section>

            <section className="space-y-3 px-5 py-5 text-sm">
              <h3 className="font-semibold text-neutral-900">O que o Diário diz</h3>
              <p className="text-neutral-800">{fraseDe(i)}</p>
              {i.pctCredor !== null && i.pctCredor > 0 && (
                <p className="font-medium text-neutral-900">
                  {i.situacao === 'em_analise' ? 'O pedido é de' : 'O credor já vendeu'}{' '}
                  {fmtPct(i.pctCredor)} do precatório.
                </p>
              )}
              {i.vendas.length > 0 && (
                <ul className="space-y-2">
                  {maisNovaPrimeiro(i.vendas).map((v, n) => (
                    <li key={n} className="rounded-lg border border-neutral-200 p-3">
                      <div className="font-medium text-neutral-900">{umaVenda(v)}</div>
                      <div className="mt-0.5 text-neutral-700">
                        {QUEM[v.quem]}
                        {v.vendedor && `, de ${caixaTitulo(v.vendedor)}`}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {i.trecho && (
                <figure>
                  <blockquote
                    className={cn(
                      'rounded-lg border-l-4 border-neutral-300 bg-neutral-50 px-4 py-3',
                      'leading-relaxed whitespace-pre-line text-neutral-800',
                    )}
                  >
                    {i.trecho}
                  </blockquote>
                  {i.trechoEm && (
                    <figcaption className="mt-1.5 text-neutral-600">
                      Publicado em {fmtDia(i.trechoEm)}
                    </figcaption>
                  )}
                </figure>
              )}
              {!!i.publicacoes && (
                <p className="text-neutral-700">
                  {fmtNum(i.publicacoes)} {i.publicacoes === 1 ? 'publicação' : 'publicações'} com
                  este número
                  {i.ultimaPublicacao && `, a última em ${fmtDia(i.ultimaPublicacao)}`}.
                </p>
              )}
            </section>
          </div>

          {deAlagoas && (
            <div className="shrink-0 border-t border-neutral-200 px-5 py-3">
              <a
                href={linkDoDiario(i.numero, hoje)}
                target="_blank"
                rel="noreferrer"
                className={cn(buttonVariants({ variant: 'outline' }), 'h-11 w-full font-semibold')}
              >
                Conferir no site do Diário
                <ExternalLink className="size-4" />
              </a>
              <p className="mt-2 text-center text-xs text-neutral-600">
                Se o site abrir vazio, cole o número na busca.
              </p>
            </div>
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function fraseDe(i: ItemConferencia): string {
  if (i.motivo) return i.motivo;
  if (i.situacao) return SITUACAO_TEXTO[i.situacao].explica;
  return i.status === 'erro'
    ? 'O Diário não respondeu. Clique em “Tentar de novo”, no topo.'
    : 'Ainda não chegou a vez deste.';
}

function Dado({ nome, children }: { nome: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-neutral-600">{nome}</dt>
      <dd className="text-neutral-900 tabular-nums">{children}</dd>
    </>
  );
}

export function copiarNumero(numero: string) {
  navigator.clipboard.writeText(mascararCnj(numero)).then(
    () => toast.success('Número copiado.'),
    () => toast.error('Não deu para copiar.'),
  );
}
