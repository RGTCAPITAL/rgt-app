'use client';

import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Eye, ZoomIn, ZoomOut } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { getSignedUrl } from '../documentos-actions';
import type { ArquivoDoc } from './painel-documentos';

/** O link do arquivo vale 60 segundos: o do PDF é trocado antes, com o quadro aberto. */
const RENOVAR_MS = 45_000;
const ZOOMS = [1, 1.5, 2, 3, 4];

/** O "Ver": a foto por cima da tela, com zoom, ou o PDF com o botão que abre. */
export function VerArquivo({
  arquivo,
  onFechar,
}: {
  arquivo: ArquivoDoc | null;
  onFechar: () => void;
}) {
  // O último continua desenhado enquanto o quadro some.
  const [ultimo, setUltimo] = useState(arquivo);
  if (arquivo && arquivo !== ultimo) setUltimo(arquivo);

  return (
    <Dialog open={arquivo !== null} onOpenChange={(abrir) => !abrir && onFechar()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[94dvh] max-w-[calc(100%-1rem)] flex-col gap-3 p-3 sm:max-w-3xl sm:p-4"
      >
        {ultimo && <Quadro key={ultimo.id} arquivo={ultimo} onFechar={onFechar} />}
      </DialogContent>
    </Dialog>
  );
}

/** Abre o quadro. Sempre fora de um <label>: clicar no nome do campo abriria a foto. */
export function BotaoVer({ arquivo, onVer }: { arquivo: ArquivoDoc; onVer: () => void }) {
  return (
    <button
      type="button"
      onClick={onVer}
      className="-my-2 inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-md px-2 text-sm font-semibold text-sky-700 underline underline-offset-4 outline-none hover:text-sky-900 focus-visible:ring-2 focus-visible:ring-sky-400"
    >
      <Eye className="size-4" aria-hidden />
      Ver
      <span className="sr-only">o arquivo {arquivo.nome_original}</span>
    </button>
  );
}

const ehFoto = (a: ArquivoDoc) =>
  a.mime_type ? a.mime_type.startsWith('image/') : /\.(jpe?g|png)$/i.test(a.nome_original);

function Quadro({ arquivo, onFechar }: { arquivo: ArquivoDoc; onFechar: () => void }) {
  const foto = ehFoto(arquivo);
  const { storage_path: caminho } = arquivo;
  const caixa = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [zoom, setZoom] = useState(0);

  useEffect(() => {
    let vivo = true;
    const buscar = async () => {
      const r = await getSignedUrl(caminho).catch(() => null);
      if (!vivo) return;
      if (r?.ok && r.data) setUrl(r.data.url);
      setFalhou(!r?.ok);
    };
    void buscar();
    if (foto) return () => void (vivo = false);
    const aoVoltar = () => void (document.hidden || buscar());
    const t = setInterval(aoVoltar, RENOVAR_MS);
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      vivo = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, [caminho, foto]);

  /** O meio do que a pessoa está vendo continua no meio. */
  function mudarZoom(novo: number) {
    const c = caixa.current;
    const x = c ? (c.scrollLeft + c.clientWidth / 2) / c.scrollWidth : 0.5;
    const y = c ? (c.scrollTop + c.clientHeight / 2) / c.scrollHeight : 0.5;
    setZoom(novo);
    requestAnimationFrame(() =>
      c?.scrollTo(x * c.scrollWidth - c.clientWidth / 2, y * c.scrollHeight - c.clientHeight / 2),
    );
  }

  return (
    <>
      <DialogTitle className="line-clamp-2 shrink-0 text-base leading-snug font-semibold break-words">
        {arquivo.nome_original}
      </DialogTitle>

      {falhou && !url ? (
        <p role="alert" className="py-6 text-base text-neutral-900">
          Não deu para abrir este arquivo. Feche e tente de novo.
        </p>
      ) : !url ? (
        <p role="status" className="flex items-center gap-2 py-6 text-base text-neutral-900">
          <Spinner />
          Abrindo…
        </p>
      ) : foto ? (
        <div
          ref={caixa}
          tabIndex={0}
          role="region"
          aria-label="Foto do documento"
          className="min-h-0 flex-1 overflow-auto overscroll-contain rounded-lg bg-neutral-100 outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
        >
          {/* Sem o otimizador do Next: ele guardaria uma cópia do documento. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={arquivo.nome_original}
            onError={() => {
              setUrl(null);
              setFalhou(true);
            }}
            className="block h-auto max-w-none"
            style={{ width: `${ZOOMS[zoom] * 100}%` }}
          />
        </div>
      ) : (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants(), 'my-3 h-12 px-5 text-base font-semibold')}
        >
          <ExternalLink className="size-5" />
          Abrir PDF
        </a>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {foto && url && (
          <>
            <Button
              variant="outline"
              className="h-11 px-3"
              disabled={zoom === 0}
              focusableWhenDisabled
              onClick={() => mudarZoom(zoom - 1)}
            >
              <ZoomOut />
              Diminuir
            </Button>
            <Button
              variant="outline"
              className="h-11 px-3"
              disabled={zoom === ZOOMS.length - 1}
              focusableWhenDisabled
              onClick={() => mudarZoom(zoom + 1)}
            >
              <ZoomIn />
              Aumentar
            </Button>
          </>
        )}
        <Button variant="outline" className="ml-auto h-11 px-4 font-semibold" onClick={onFechar}>
          Fechar
        </Button>
      </div>
    </>
  );
}
