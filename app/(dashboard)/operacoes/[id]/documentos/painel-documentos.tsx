'use client';

import { useRef, useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Download,
  FileText,
  Info,
  ListChecks,
  Trash2,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import type { BlocoDocumentos, ItemDocumento, SituacaoBloco } from '@/lib/documentos/blocos';
import { deletarDocumento, getSignedUrl } from '../documentos-actions';
import { enviarDocumento } from '../enviar-documento';

export type ArquivoDoc = {
  id: string;
  tipo: string;
  nome_original: string;
  storage_path: string;
  uploaded_at: string;
  uploaded_by: string | null;
};

export type BlocoView = {
  key: BlocoDocumentos;
  numero: number;
  titulo: string;
  subtitulo: string;
  descricao: string;
  itens: ItemDocumento[];
  situacao: SituacaoBloco;
};

const DICAS: Record<BlocoDocumentos, string[]> = {
  processo: [
    'O ofício requisitório é o documento mais importante',
    'Confira se todas as páginas estão no arquivo',
    'Com o ofício, a IA preenche o cadastro sozinha',
  ],
  cedente: [
    'Documentos legíveis e dentro da validade',
    'Comprovante bancário oficial: print do app ou do banco, nunca dados digitados',
    'Casado: certidão de casamento e documento do cônjuge',
  ],
  certidoes: [
    'Federais (1º e 2º grau) e trabalhista dá pra puxar on-line',
    'As dos TJs precisam dos dados pessoais preenchidos à mão',
    'Serasa com restrição: a compra vai pro Renato decidir',
  ],
};

const fmtData = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function PainelDocumentos({
  operacaoId,
  blocos,
  blocoInicial,
  documentos,
  usuarioAtualId,
  isAdmin,
  formularioCedente,
  rodapeCertidoes,
}: {
  operacaoId: string;
  blocos: BlocoView[];
  blocoInicial: BlocoDocumentos;
  documentos: ArquivoDoc[];
  usuarioAtualId: string;
  isAdmin: boolean;
  /** Formulário "Informações do cedente", mostrado no bloco 2. */
  formularioCedente: ReactNode;
  /** Consulta da Judit, mostrada no bloco 3. */
  rodapeCertidoes: ReactNode;
}) {
  const [atual, setAtual] = useState<BlocoDocumentos>(blocoInicial);
  const bloco = blocos.find((b) => b.key === atual)!;
  const porTipo = (tipo: string) => documentos.filter((d) => d.tipo === tipo);

  async function baixar(doc: ArquivoDoc) {
    const r = await getSignedUrl(doc.storage_path);
    if (!r.ok || !r.data) {
      toast.error(r.ok ? 'Falha ao gerar o link.' : r.error);
      return;
    }
    window.open(r.data.url, '_blank', 'noopener');
  }

  async function baixarTudo() {
    const docs = bloco.itens.flatMap((i) => porTipo(i.tipo));
    if (docs.length === 0) {
      toast.info('Nenhum documento enviado neste bloco ainda.');
      return;
    }
    for (const d of docs) await baixar(d);
  }

  return (
    <div className="space-y-6">
      {/* Fluxo de documentação */}
      <div className="rounded-xl border border-neutral-200 bg-white p-5">
        <h2 className="mb-4 text-base font-semibold text-neutral-900">Fluxo de documentação</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {blocos.map((b) => {
            const selecionado = b.key === atual;
            const completo = b.situacao.completo;
            return (
              <button
                key={b.key}
                type="button"
                onClick={() => setAtual(b.key)}
                className={`flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left transition-colors ${
                  completo
                    ? 'border-green-300 bg-green-50'
                    : selecionado
                      ? 'border-sky-400 bg-sky-50'
                      : 'border-neutral-200 bg-white hover:border-neutral-300'
                } ${selecionado ? 'ring-2 ring-sky-300 ring-offset-1' : ''}`}
              >
                {completo ? (
                  <CheckCircle2 className="size-6 shrink-0 text-green-600" />
                ) : (
                  <Circle
                    className={`size-6 shrink-0 ${selecionado ? 'text-sky-600' : 'text-neutral-400'}`}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div
                    className={`font-semibold ${completo ? 'text-green-700' : selecionado ? 'text-sky-700' : 'text-neutral-700'}`}
                  >
                    Etapa {b.numero}
                  </div>
                  <div className="truncate text-xs text-neutral-600">{b.titulo}</div>
                </div>
                <span
                  className={`text-xs font-medium ${completo ? 'text-green-700' : 'text-neutral-500'}`}
                >
                  {completo ? 'Concluída' : `${b.situacao.enviados}/${b.situacao.total}`}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-sky-50 px-2 py-0.5 text-sm font-medium text-sky-700">
                  Etapa {bloco.numero}
                </span>
                <h2 className="text-xl font-semibold text-neutral-900">{bloco.titulo}</h2>
              </div>
              <p className="mt-1 text-sm text-neutral-600">{bloco.descricao}</p>
            </div>
            <Button variant="outline" size="sm" onClick={baixarTudo}>
              <Download className="size-4" />
              Baixar tudo
            </Button>
          </div>

          {atual === 'cedente' && formularioCedente}

          <div className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4">
            {bloco.itens.map((item) => (
              <LinhaDocumento
                key={item.tipo}
                operacaoId={operacaoId}
                item={item}
                arquivos={porTipo(item.tipo)}
                podeApagar={(d) => isAdmin || d.uploaded_by === usuarioAtualId}
                onBaixar={baixar}
              />
            ))}
          </div>

          {atual === 'certidoes' && rodapeCertidoes}
        </div>

        <aside className="space-y-4">
          <div className="rounded-xl border border-neutral-200 bg-white p-5">
            <div className="flex items-center gap-2 font-semibold text-neutral-900">
              <ListChecks className="size-5 text-sky-700" />
              Checklist desta etapa
            </div>
            <div className="mt-2 flex justify-between text-xs text-neutral-500">
              <span>
                {bloco.situacao.enviados}/{bloco.situacao.total} enviados
              </span>
              <span>
                Obrigatórios: {bloco.situacao.obrigatoriosEnviados}/
                {bloco.situacao.obrigatoriosTotal}
              </span>
            </div>
            <ul className="mt-3 space-y-2 text-sm">
              {bloco.itens.map((i) => {
                const ok = porTipo(i.tipo).length > 0;
                return (
                  <li key={i.tipo} className="flex items-start gap-2">
                    {ok ? (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-600" />
                    ) : (
                      <Circle className="mt-0.5 size-4 shrink-0 text-neutral-300" />
                    )}
                    <span className="text-neutral-700">
                      {i.label}
                      {i.obrigatorio && !ok && (
                        <span className="ml-1 text-xs font-medium text-red-600">Obrigatório</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="space-y-3 rounded-xl border border-neutral-200 bg-white p-5">
            <div className="flex items-center gap-2 font-semibold text-neutral-900">
              <AlertCircle className="size-5 text-amber-600" />
              Avisos importantes
            </div>
            <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
              <div className="mb-1 font-semibold">Qualidade dos documentos</div>
              Documentos legíveis e completos. Arquivo ilegível é devolvido.
            </div>
            <div className="rounded-lg bg-sky-50 p-3 text-xs text-sky-800">
              <div className="mb-1 font-semibold">Formatos aceitos</div>
              PDF, JPG, PNG · até 20 MB por arquivo
            </div>
          </div>

          <div className="rounded-xl border border-neutral-200 bg-white p-5">
            <div className="flex items-center gap-2 font-semibold text-neutral-900">
              <Info className="size-5 text-sky-700" />
              Dicas — etapa {bloco.numero}
            </div>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-neutral-600">
              {DICAS[atual].map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}

function LinhaDocumento({
  operacaoId,
  item,
  arquivos,
  podeApagar,
  onBaixar,
}: {
  operacaoId: string;
  item: ItemDocumento;
  arquivos: ArquivoDoc[];
  podeApagar: (d: ArquivoDoc) => boolean;
  onBaixar: (d: ArquivoDoc) => void;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const enviado = arquivos.length > 0;

  function enviar(files: FileList | null) {
    if (!files || files.length === 0) return;
    startTransition(async () => {
      for (const file of Array.from(files)) {
        const r = await enviarDocumento(file, operacaoId, item.tipo);
        if (!r.ok) {
          toast.error(`${file.name}: ${r.error}`);
          // Os anteriores desta leva já entraram: a lista precisa mostrá-los.
          router.refresh();
          return;
        }
      }
      toast.success(`${item.label}: enviado`);
      router.refresh();
    });
  }

  function apagar(d: ArquivoDoc) {
    if (!confirm(`Apagar "${d.nome_original}"?`)) return;
    startTransition(async () => {
      const r = await deletarDocumento(operacaoId, d.id);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success('Documento apagado');
      router.refresh();
    });
  }

  return (
    <div
      className={`rounded-lg border p-4 ${enviado ? 'border-green-200 bg-green-50/40' : 'border-neutral-200'}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {enviado ? (
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-green-600" />
          ) : (
            <Circle className="mt-0.5 size-5 shrink-0 text-neutral-300" />
          )}
          <div className="min-w-0">
            <div className="font-medium text-neutral-900">{item.label}</div>
            <div className="text-xs text-neutral-500">{item.descricao}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {item.obrigatorio && !enviado && (
            <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">
              Obrigatório
            </span>
          )}
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
              enviado ? 'bg-green-100 text-green-700' : 'bg-neutral-100 text-neutral-600'
            }`}
          >
            {enviado ? 'Enviado' : 'Pendente'}
          </span>
          <input
            ref={input}
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png"
            className="hidden"
            onChange={(e) => {
              enviar(e.target.files);
              e.target.value = '';
            }}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => input.current?.click()}
          >
            {pending ? <Spinner /> : <Upload className="size-4" />}
            {enviado ? 'Adicionar' : 'Enviar'}
          </Button>
        </div>
      </div>

      {arquivos.length > 0 && (
        <ul className="mt-3 space-y-2">
          {arquivos.map((d) => (
            <li
              key={d.id}
              className="flex items-center justify-between gap-3 rounded-md border border-neutral-200 bg-white px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="size-4 shrink-0 text-neutral-400" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-neutral-800">
                    {d.nome_original}
                  </div>
                  <div className="text-xs text-neutral-500">
                    Enviado em {fmtData(d.uploaded_at)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button size="icon-sm" variant="ghost" onClick={() => onBaixar(d)} title="Baixar">
                  <Download className="size-4 text-sky-700" />
                </Button>
                {podeApagar(d) && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => apagar(d)}
                    title="Apagar"
                  >
                    <Trash2 className="size-4 text-red-600" />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
