'use client';

import { useState, useTransition, type ReactNode } from 'react';
import { toast } from 'sonner';
import { FileText } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import type { RespostaEstagiario } from '@/lib/fluxo/resposta-estagiario';
import { getSignedUrl } from './documentos-actions';

/**
 * A volta do estagiário, no topo da análise do advogado: o pedido que ele fez,
 * o que o estagiário respondeu e os arquivos que chegaram desde o pedido, com
 * o arquivo abrindo direto dali. Some quando o advogado decide ou pede de novo.
 */
export function CaixaRespostaEstagiario({
  r,
  verDocs,
}: {
  r: RespostaEstagiario;
  verDocs: ReactNode;
}) {
  const [abrindo, startAbrir] = useTransition();
  const [qual, setQual] = useState<string | null>(null);

  function abrir(id: string, storagePath: string) {
    // A aba abre já no clique: aberta depois de esperar o link, o navegador
    // trata como popup e barra.
    const aba = window.open('', '_blank');
    if (aba) aba.opener = null;
    setQual(id);
    startAbrir(async () => {
      const res = await getSignedUrl(storagePath);
      if (!res.ok || !res.data?.url) {
        aba?.close();
        toast.error('Não foi possível abrir o arquivo. Tente de novo.');
        return;
      }
      if (aba) aba.location.href = res.data.url;
      else
        toast.error('O navegador bloqueou a janela. Libere popups para este site e tente de novo.');
    });
  }

  return (
    <div className="space-y-2">
      {r.pedido && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="text-xs font-semibold tracking-wide uppercase">
            {r.pedido.ehSeu ? 'Seu pedido' : 'Pedido do jurídico'}
          </div>
          <p className="mt-1 whitespace-pre-wrap">{r.pedido.texto}</p>
          <div className="mt-1 text-xs text-amber-800">
            {r.pedido.autor ?? '—'} · {r.pedido.quando}
          </div>
        </div>
      )}
      <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-neutral-900">
        <div className="text-xs font-semibold tracking-wide text-green-700 uppercase">
          Resposta do estagiário
        </div>
        <p className="mt-1 whitespace-pre-wrap">{r.resposta.texto}</p>
        <div className="mt-1 text-xs text-neutral-500">
          {r.resposta.autor ?? '—'} · {r.resposta.quando}
        </div>
        <div className="mt-3 space-y-2 border-t border-green-200 pt-3">
          <div className="text-xs font-semibold tracking-wide text-neutral-500 uppercase">
            Arquivos desde o pedido
          </div>
          {r.arquivos.length > 0 ? (
            <ul className="space-y-2">
              {r.arquivos.map((a) => (
                <li key={a.id} className="flex items-start gap-2">
                  {abrindo && qual === a.id ? (
                    <Spinner className="mt-0.5 shrink-0 text-sky-700" />
                  ) : (
                    <FileText className="mt-0.5 size-4 shrink-0 text-sky-700" />
                  )}
                  <div className="min-w-0">
                    <button
                      type="button"
                      disabled={abrindo}
                      onClick={() => abrir(a.id, a.storagePath)}
                      className="text-left font-medium break-all text-sky-700 underline underline-offset-2 disabled:opacity-60"
                    >
                      {a.nome}
                    </button>
                    <div className="text-xs text-neutral-500">
                      {a.tipo} · {a.autor ?? '—'} · {a.quando}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-neutral-700">Nenhum arquivo anexado desde o pedido.</p>
              {verDocs}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
