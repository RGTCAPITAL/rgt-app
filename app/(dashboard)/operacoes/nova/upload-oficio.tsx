'use client';

import { useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Check, FileUp, Sparkles, TriangleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  descartarOficio,
  extrairDoOficio,
  prepararLeituraOficio,
  type ExtrairResult,
} from './ia-actions';
import type { OficioDaFicha } from './rascunho';
import type { CampoRevisao, RevisaoOficio } from '@/lib/ia/resolver';
import type { Confianca } from '@/lib/ia/schema';
import {
  BUCKET_DOCUMENTOS,
  BYTES_PARA_CONFERIR,
  ERRO_ENVIO,
  tipoPelosBytes,
} from '@/lib/documentos/arquivo';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

type Props = {
  iaConfigurada: boolean;
  /** Merge no estado do passo correspondente. Devolve as chaves realmente aplicadas. */
  onAplicar: (passo: 1 | 2, patch: Record<string, string | boolean>) => void;
  /** O PDF guardado, que vai junto quando a operação for criada. */
  arquivo: OficioDaFicha | null;
  onArquivo: (arquivo: OficioDaFicha | null) => void;
};

/** O número do processo que a IA leu no ofício. */
const numeroLido = (r: RevisaoOficio) =>
  String(r.campos.find((c) => c.id === 'numero_processo')?.patch.numero_processo ?? '') || null;

/**
 * O PDF vai do navegador direto para o Storage (URL assinada) e a action lê de
 * lá: pela action ele não passaria (1 MB; na Vercel, ~4,5 MB). Nunca lança.
 */
async function lerOficio(file: File): Promise<ExtrairResult> {
  try {
    const inicio = new Uint8Array(await file.slice(0, BYTES_PARA_CONFERIR).arrayBuffer());
    if (tipoPelosBytes(inicio) !== 'application/pdf') {
      return { ok: false, error: 'Esse arquivo não é PDF. Envie o ofício em PDF.' };
    }
    const prep = await prepararLeituraOficio({ bytes: file.size });
    if (!prep.ok) return prep;
    const { error } = await createClient()
      .storage.from(BUCKET_DOCUMENTOS)
      .uploadToSignedUrl(prep.caminho, prep.token, file, { contentType: 'application/pdf' });
    if (error) {
      console.error('[oficio] envio:', error.message);
      return { ok: false, error: ERRO_ENVIO };
    }
    return await extrairDoOficio({ caminho: prep.caminho });
  } catch (e) {
    console.error('[oficio] envio:', e);
    return { ok: false, error: ERRO_ENVIO };
  }
}

const CONFIANCA_UI: Record<Confianca, { label: string; classe: string }> = {
  alta: { label: 'alta', classe: 'bg-green-50 text-green-700' },
  media: { label: 'média', classe: 'bg-amber-50 text-amber-800' },
  baixa: { label: 'baixa', classe: 'bg-red-50 text-red-700' },
};

export function UploadOficio({ iaConfigurada, onAplicar, arquivo, onArquivo }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [revisao, setRevisao] = useState<RevisaoOficio | null>(null);
  const [nomeArquivo, setNomeArquivo] = useState<string | null>(null);
  const [aplicados, setAplicados] = useState<Set<string>>(new Set());
  const [conferiuValores, setConferiuValores] = useState(false);

  function tirarArquivo() {
    if (!arquivo) return;
    onArquivo(null);
    // Não espera: se falhar, a limpeza diária apaga.
    void descartarOficio({ caminho: arquivo.caminho }).catch(() => undefined);
  }

  function enviar(file: File) {
    tirarArquivo();
    setRevisao(null);
    setAplicados(new Set());
    setConferiuValores(false);
    setNomeArquivo(file.name);

    startTransition(async () => {
      const res = await lerOficio(file);
      if (inputRef.current) inputRef.current.value = '';
      if (res.guardado) {
        onArquivo({
          caminho: res.guardado,
          nome: file.name.slice(-255),
          numero: res.ok ? numeroLido(res.revisao) : null,
        });
      }
      if (!res.ok) {
        toast.error(res.error, {
          description: res.guardado
            ? 'O ofício ficou guardado. Dá para preencher à mão.'
            : undefined,
        });
        setNomeArquivo(null);
        return;
      }
      setRevisao(res.revisao);
      toast.success(`${res.revisao.campos.length} campos encontrados no documento`, {
        description: 'Confira cada um antes de aplicar.',
      });
    });
  }

  function aplicar(campos: CampoRevisao[]) {
    if (campos.length === 0) return;
    // Aplica passo a passo, mas num merge só por passo: mudar a esfera limpa
    // tribunal e ente devedor no formulário, então patch fatiado se perderia.
    for (const passo of [1, 2] as const) {
      const doPasso = campos.filter((c) => c.passo === passo);
      if (doPasso.length === 0) continue;
      const patch = Object.assign({}, ...doPasso.map((c) => c.patch));
      onAplicar(passo, patch);
    }
    setAplicados((prev) => {
      const next = new Set(prev);
      for (const c of campos) next.add(c.id);
      return next;
    });
  }

  function descartar() {
    tirarArquivo();
    setRevisao(null);
    setNomeArquivo(null);
    setAplicados(new Set());
    setConferiuValores(false);
  }

  if (!iaConfigurada) {
    return (
      <div className="mb-6 rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-5 text-sm text-neutral-700">
        <div className="flex items-center gap-2 text-base font-semibold text-neutral-900">
          <Sparkles className="size-4" />
          Preenchimento automático pelo ofício
        </div>
        <p className="mt-1">Leitura do ofício indisponível agora. Preencha à mão.</p>
      </div>
    );
  }

  const dados = revisao?.campos.filter((c) => !c.monetario) ?? [];
  const valores = revisao?.campos.filter((c) => c.monetario) ?? [];
  const pendentes = (lista: CampoRevisao[]) => lista.filter((c) => !aplicados.has(c.id));

  return (
    <div className="mb-6 rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-base font-semibold text-neutral-900">
            <Sparkles className="size-4" />
            Preenchimento automático pelo ofício
          </div>
          <p className="mt-1 text-sm break-words text-neutral-700">
            {(!pending && (arquivo?.nome ?? nomeArquivo)) ||
              'Envie o PDF e confira os campos antes de aplicar.'}
          </p>
          {arquivo && !pending && (
            <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-green-700">
              <Check className="size-4 shrink-0" aria-hidden />
              Vai para Documentos quando a operação for criada.
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {(revisao || arquivo) && !pending && (
            <Button type="button" variant="ghost" onClick={descartar}>
              <X className="size-4" />
              {arquivo ? 'Tirar ofício' : 'Descartar leitura'}
            </Button>
          )}
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) enviar(f);
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => inputRef.current?.click()}
          >
            {pending ? <Spinner size={4} /> : <FileUp className="size-4" />}
            {pending
              ? 'Lendo o documento…'
              : revisao || arquivo
                ? 'Trocar arquivo'
                : 'Enviar ofício (PDF)'}
          </Button>
        </div>
      </div>

      {pending && (
        <p className="mt-3 text-sm text-neutral-700">
          Lendo o PDF. Ofício escaneado pode levar até um minuto.
        </p>
      )}

      {revisao && (
        <div className="mt-5 space-y-5">
          {revisao.avisos.length > 0 && (
            <ul className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              {revisao.avisos.map((a) => (
                <li key={a} className="flex gap-2">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                  <span>{a}</span>
                </li>
              ))}
            </ul>
          )}

          {dados.length > 0 && (
            <BlocoCampos
              titulo="Dados do processo e do cedente"
              campos={dados}
              aplicados={aplicados}
              onAplicarUm={(c) => aplicar([c])}
              acao={
                <Button
                  type="button"
                  size="sm"
                  disabled={pendentes(dados).length === 0}
                  onClick={() => aplicar(pendentes(dados))}
                >
                  Aplicar {pendentes(dados).length || ''} campos
                </Button>
              }
            />
          )}

          {valores.length > 0 && (
            <BlocoCampos
              titulo="Valores"
              destaque
              campos={valores}
              aplicados={aplicados}
              onAplicarUm={(c) => aplicar([c])}
              acao={
                <div className="flex flex-wrap items-center justify-end gap-3">
                  {/* Errar um valor aqui custa dinheiro. O botão em massa só
                      destrava depois que alguém afirma ter conferido no PDF. */}
                  <label className="flex items-center gap-2 text-sm font-medium text-neutral-900">
                    <input
                      type="checkbox"
                      checked={conferiuValores}
                      onChange={(e) => setConferiuValores(e.target.checked)}
                      className="size-4 accent-neutral-900"
                    />
                    Conferi os valores no PDF
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!conferiuValores || pendentes(valores).length === 0}
                    onClick={() => aplicar(pendentes(valores))}
                  >
                    Aplicar valores
                  </Button>
                </div>
              }
            />
          )}
        </div>
      )}
    </div>
  );
}

function BlocoCampos({
  titulo,
  campos,
  aplicados,
  onAplicarUm,
  acao,
  destaque,
}: {
  titulo: string;
  campos: CampoRevisao[];
  aplicados: Set<string>;
  onAplicarUm: (c: CampoRevisao) => void;
  acao: React.ReactNode;
  destaque?: boolean;
}) {
  return (
    <section
      className={cn(
        'overflow-hidden rounded-lg border bg-white',
        destaque ? 'border-amber-300' : 'border-neutral-200',
      )}
    >
      <header
        className={cn(
          'flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3',
          destaque ? 'border-amber-200 bg-amber-50' : 'border-neutral-100',
        )}
      >
        <h4 className="text-sm font-semibold text-neutral-900">{titulo}</h4>
        {acao}
      </header>
      <ul className="divide-y divide-neutral-100">
        {campos.map((c) => {
          const foiAplicado = aplicados.has(c.id);
          const conf = CONFIANCA_UI[c.confianca];
          return (
            <li key={c.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-neutral-500">{c.label}</span>
                  <strong className="text-neutral-900">{c.valorExibido}</strong>
                  <span className={cn('rounded px-1.5 py-0.5 text-xs font-medium', conf.classe)}>
                    confiança {conf.label}
                  </span>
                </div>
                {/* Trecho do PDF que sustenta o valor: escuro e sem cortar no meio da
                    linha (até 2 linhas), para dar para conferir. */}
                {c.trecho && (
                  <p className="mt-1 line-clamp-2 text-sm text-neutral-700 italic">“{c.trecho}”</p>
                )}
              </div>
              {foiAplicado ? (
                <span className="inline-flex items-center gap-1 rounded bg-green-50 px-2 py-1 text-xs font-medium text-green-700">
                  <Check className="size-3.5" aria-hidden />
                  aplicado
                </span>
              ) : (
                <Button type="button" variant="outline" size="sm" onClick={() => onAplicarUm(c)}>
                  Aplicar
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
