'use client';

import { useRef, useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CheckCircle2, Circle, Download, FileText, ListChecks, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ComoFunciona, type TopicoAjuda } from '@/components/ui/como-funciona';
import { TEXTO } from '@/components/ui/tons';
import { Spinner } from '@/components/ui/spinner';
import type { BlocoDocumentos, ItemDocumento, SituacaoBloco } from '@/lib/documentos/blocos';
import { deletarDocumento, getSignedUrl } from '../documentos-actions';
import { enviarDocumento } from '../enviar-documento';
import { EnviarVarios } from './enviar-varios';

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

const DICAS: Record<BlocoDocumentos, TopicoAjuda[]> = {
  processo: [
    {
      titulo: 'Ofício requisitório',
      texto: 'É o documento mais importante. Com ele, a IA preenche o cadastro sozinha.',
    },
    { titulo: 'Todas as páginas', texto: 'Confira se todas as páginas estão no arquivo.' },
  ],
  cedente: [
    { titulo: 'Legíveis e válidos', texto: 'Documentos legíveis e dentro da validade.' },
    {
      titulo: 'Comprovante bancário',
      texto: 'Tem que ser o oficial: print do app ou do banco, nunca dados digitados.',
    },
    { titulo: 'Casado', texto: 'Certidão de casamento e documento do cônjuge.' },
  ],
  certidoes: [
    {
      titulo: 'Federais e trabalhista',
      texto: 'As federais (1º e 2º grau) e a trabalhista dá pra puxar on-line.',
    },
    { titulo: 'Certidões dos TJs', texto: 'Precisam dos dados pessoais preenchidos à mão.' },
    { titulo: 'Serasa com restrição', texto: 'A compra vai pro Renato decidir.' },
  ],
};

/** Vale para as três etapas. */
const DICA_DEVOLUCAO: TopicoAjuda = {
  titulo: 'Devolução',
  texto: 'Documento ilegível ou incompleto é devolvido.',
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
  const tiposComArquivo = new Set(documentos.map((d) => d.tipo));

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
        <div className="grid gap-4 md:grid-cols-3">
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
                  <div className="truncate text-sm text-neutral-700">{b.titulo}</div>
                </div>
                <span
                  className={`text-sm font-medium ${completo ? 'text-green-700' : 'text-neutral-500'}`}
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
                <h2 className="text-lg font-semibold text-neutral-900">{bloco.titulo}</h2>
              </div>
              <p className="mt-1 text-sm text-neutral-700">{bloco.descricao}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={baixarTudo}>
                <Download className="size-4" />
                Baixar tudo
              </Button>
              <EnviarVarios
                operacaoId={operacaoId}
                blocos={blocos}
                blocoAtual={bloco}
                tiposComArquivo={tiposComArquivo}
              />
            </div>
          </div>

          {atual === 'cedente' && formularioCedente}

          <div className="space-y-3 rounded-xl border border-neutral-200 bg-white p-5">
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
            {/* Antes num cartão "Avisos importantes" ao lado (limpeza visual, 22/12). */}
            <p className="pt-1 text-sm text-neutral-600">PDF, JPG ou PNG, até 20 MB</p>
          </div>

          {atual === 'certidoes' && rodapeCertidoes}
        </div>

        <aside className="space-y-4">
          <div className="rounded-xl border border-neutral-200 bg-white p-5">
            <div className="flex items-center gap-2 text-base font-semibold text-neutral-900">
              <ListChecks className={`size-5 ${TEXTO.operacoes}`} />
              Checklist desta etapa
            </div>
            <div className="mt-2 flex justify-between text-sm text-neutral-500">
              <span>
                {bloco.situacao.enviados}/{bloco.situacao.total} enviados
              </span>
              <span>
                Obrigatórios: {bloco.situacao.obrigatoriosEnviados}/
                {bloco.situacao.obrigatoriosTotal}
              </span>
            </div>
            <ul className="mt-4 space-y-2.5 text-sm">
              {bloco.itens.map((i) => {
                const ok = porTipo(i.tipo).length > 0;
                return (
                  <li key={i.tipo} className="flex items-start gap-2">
                    {ok ? (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-600" />
                    ) : (
                      <Circle className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                    )}
                    <span className="text-neutral-800">
                      {i.label}
                      {i.obrigatorio && !ok && (
                        <span className="ml-1.5 text-xs font-medium text-red-700">Obrigatório</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* "Avisos importantes" e "Dicas" viraram uma explicação que abre no
              clique (limpeza visual, 22/12): o formato aceito ficou embaixo da lista. */}
          <ComoFunciona
            titulo={`Dicas da etapa ${bloco.numero}`}
            className="px-1"
            topicos={[...DICAS[atual], DICA_DEVOLUCAO]}
          />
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
            <Circle className="mt-0.5 size-5 shrink-0 text-neutral-500" />
          )}
          <div className="min-w-0">
            <div className="text-base font-medium text-neutral-900">{item.label}</div>
            <div className="mt-0.5 text-sm text-neutral-700">{item.descricao}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {item.obrigatorio && !enviado && (
            <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">
              Obrigatório
            </span>
          )}
          {/* Sem selo "Pendente": o círculo vazio e o botão Enviar já dizem isso. */}
          {enviado && (
            <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-700">
              Enviado
            </span>
          )}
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
        <ul className="mt-4 space-y-2">
          {arquivos.map((d) => (
            <li
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-neutral-200 bg-white px-4 py-3"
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
              {/* Ícone + palavra: quem não conhece o ícone não precisa passar o mouse. */}
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onBaixar(d)}
                  className="text-sky-700"
                >
                  <Download className="size-4" />
                  Baixar
                </Button>
                {podeApagar(d) && (
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={pending}
                    onClick={() => apagar(d)}
                  >
                    <Trash2 className="size-4" />
                    Apagar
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
