'use client';

import { useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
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
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { deletarDocumento, getSignedUrl } from './documentos-actions';
import { enviarDocumento } from './enviar-documento';
import {
  GRUPOS,
  TIPOS_DOCUMENTO,
  labelTipoDoc,
  tiposObrigatorios,
  avisosCedente,
  type TipoDocumento,
  type ContextoCedente,
} from '@/lib/documentos-checklist';

export type Documento = {
  id: string;
  tipo: string;
  nome_original: string;
  storage_path: string;
  tamanho_bytes: number | null;
  uploaded_at: string;
  uploaded_by: string | null;
  uploader: { nome: string | null } | null;
};

import { JuditCard } from './judit-card';
import type { RedFlag } from '@/lib/judit/types';

type Props = {
  operacaoId: string;
  tipoAtivo: string;
  ctxCedente?: ContextoCedente;
  usuarioAtualId: string;
  isAdmin: boolean;
  documentos: Documento[];
  juditProps: {
    numeroProcesso: string;
    atualizadoEm: string | null;
    redFlags: RedFlag[];
    juditConfigurada: boolean;
  };
};

function fmtTamanho(b: number | null): string {
  if (!b) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

export function TabDocumentos({
  operacaoId,
  tipoAtivo,
  ctxCedente,
  usuarioAtualId,
  isAdmin,
  documentos,
  juditProps,
}: Props) {
  const obrigatorios = new Set(tiposObrigatorios(tipoAtivo, ctxCedente));
  const avisos = avisosCedente(ctxCedente);
  const [erro, setErro] = useState<string | null>(null);

  // Agrupa documentos existentes por tipo (várias versões possíveis do mesmo tipo)
  const porTipo = new Map<string, Documento[]>();
  for (const doc of documentos) {
    const arr = porTipo.get(doc.tipo) ?? [];
    arr.push(doc);
    porTipo.set(doc.tipo, arr);
  }

  const enviados = documentos.length;
  const totalObrig = obrigatorios.size;
  const enviadosObrig = [...obrigatorios].filter((t) => porTipo.has(t)).length;

  return (
    <div className="space-y-6">
      <JuditCard operacaoId={operacaoId} {...juditProps} />

      <div className="flex items-center justify-between rounded-lg bg-neutral-50 p-4 text-sm">
        <div>
          <strong className="text-neutral-900">{enviados}</strong>
          <span className="text-neutral-700">
            {' '}
            documento{enviados === 1 ? '' : 's'} enviado{enviados === 1 ? '' : 's'}
          </span>
          <span className="mx-2 text-neutral-500">·</span>
          <strong className="text-neutral-900">
            {enviadosObrig}/{totalObrig}
          </strong>
          <span className="text-neutral-700"> obrigatórios completos</span>
        </div>
        {enviadosObrig === totalObrig && totalObrig > 0 && (
          <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
            ✓ Checklist completo
          </span>
        )}
      </div>

      {avisos.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <ul className="space-y-1">
            {avisos.map((a) => (
              <li key={a}>⚠️ {a}</li>
            ))}
          </ul>
        </div>
      )}

      {erro && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {erro}
        </div>
      )}

      {GRUPOS.map((grupo) => (
        <section key={grupo.key}>
          <h3 className="mb-3 text-xs font-semibold tracking-wide text-neutral-500 uppercase">
            {grupo.label}
          </h3>
          <ul className="divide-y divide-neutral-100 rounded-md border border-neutral-200">
            {TIPOS_DOCUMENTO.filter((t) => t.grupo === grupo.key).map((td) => (
              <ItemChecklist
                key={td.value}
                operacaoId={operacaoId}
                tipo={td.value}
                label={td.label}
                obrigatorio={obrigatorios.has(td.value)}
                docsExistentes={porTipo.get(td.value) ?? []}
                usuarioAtualId={usuarioAtualId}
                isAdmin={isAdmin}
                onErro={setErro}
              />
            ))}
          </ul>
        </section>
      ))}

      <p className="text-sm text-neutral-600">PDF, PNG ou JPG, até 20 MB</p>
    </div>
  );
}

function ItemChecklist({
  operacaoId,
  tipo,
  label,
  obrigatorio,
  docsExistentes,
  usuarioAtualId,
  isAdmin,
  onErro,
}: {
  operacaoId: string;
  tipo: TipoDocumento;
  label: string;
  obrigatorio: boolean;
  docsExistentes: Documento[];
  usuarioAtualId: string;
  isAdmin: boolean;
  onErro: (msg: string | null) => void;
}) {
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const temDoc = docsExistentes.length > 0;

  function abrirSeletor() {
    inputRef.current?.click();
  }

  function enviar(file: File) {
    onErro(null);
    startTransition(async () => {
      const res = await enviarDocumento(file, operacaoId, tipo);
      if (inputRef.current) inputRef.current.value = '';
      if (!res.ok) {
        onErro(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`${file.name} enviado`);
    });
  }

  function baixar(storagePath: string) {
    onErro(null);
    startTransition(async () => {
      const res = await getSignedUrl(storagePath);
      if (!res.ok) {
        onErro(res.error);
        toast.error(res.error);
        return;
      }
      if (!res.data?.url) {
        toast.error('Não foi possível gerar o link do arquivo.');
        return;
      }
      // window.open volta null quando o bloqueador de popup barra — comum no
      // Chrome quando a chamada sai de dentro de um transition. Antes disso
      // simplesmente não acontecia nada e o botão parecia quebrado.
      const aba = window.open(res.data.url, '_blank');
      if (!aba) {
        toast.error('O navegador bloqueou a janela. Libere popups para este site e tente de novo.');
      }
    });
  }

  function apagar(id: string) {
    onErro(null);
    startTransition(async () => {
      const res = await deletarDocumento(operacaoId, id);
      if (!res.ok) {
        onErro(res.error);
        toast.error(res.error);
        return;
      }
      toast.success('Documento apagado');
    });
  }

  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm">
            <span
              className={`h-2 w-2 rounded-full ${
                temDoc ? 'bg-green-600' : obrigatorio ? 'bg-amber-500' : 'bg-neutral-300'
              }`}
            />
            <span className="font-medium text-neutral-900">{label}</span>
            {obrigatorio && !temDoc && (
              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                obrigatório
              </span>
            )}
            {temDoc && (
              <span className="rounded bg-green-50 px-1.5 py-0.5 text-xs font-medium text-green-700">
                enviado
              </span>
            )}
          </div>
          {docsExistentes.length > 0 && (
            <ul className="mt-2 space-y-1 pl-4">
              {docsExistentes.map((d) => {
                const podeApagar = isAdmin || d.uploaded_by === usuarioAtualId;
                return (
                  <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <button
                      type="button"
                      onClick={() => baixar(d.storage_path)}
                      disabled={pending}
                      className="text-sky-700 underline underline-offset-2 hover:text-sky-800 disabled:opacity-40"
                    >
                      {d.nome_original}
                    </button>
                    <span className="text-neutral-500">{fmtTamanho(d.tamanho_bytes)}</span>
                    <span className="text-neutral-500">
                      · por {d.uploader?.nome ?? 'usuário removido'}
                    </span>
                    {podeApagar && (
                      <AlertDialog>
                        <AlertDialogTrigger
                          disabled={pending}
                          render={
                            <button
                              type="button"
                              className="font-medium text-red-700 hover:underline disabled:opacity-40"
                            />
                          }
                        >
                          apagar
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Apagar este documento?</AlertDialogTitle>
                            <AlertDialogDescription>
                              {/* O prompt nativo não dizia QUAL arquivo — com várias
                                  versões do mesmo tipo, dava pra apagar a errada. */}
                              <strong className="text-neutral-900">{d.nome_original}</strong>, de{' '}
                              {label.toLowerCase()}, enviado por{' '}
                              {d.uploader?.nome ?? 'usuário removido'}. A remoção é definitiva.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction variant="destructive" onClick={() => apagar(d.id)}>
                              Apagar
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          <input
            ref={inputRef}
            type="file"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) enviar(f);
            }}
            accept=".pdf,.png,.jpg,.jpeg"
          />
          <Button size="sm" variant="outline" onClick={abrirSeletor} disabled={pending}>
            {/* Arquivo pode ter até 20MB: sem spinner o botão só ficava apagado
                por segundos e parecia travado. */}
            {pending && <Spinner size={3} />}
            {pending ? 'Enviando…' : temDoc ? 'Enviar outra versão' : 'Enviar'}
          </Button>
        </div>
      </div>
    </li>
  );
}
