'use client';

import { useRef, useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Circle,
  CircleAlert,
  Download,
  FileText,
  ListChecks,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ComoFunciona, type TopicoAjuda } from '@/components/ui/como-funciona';
import { TEXTO } from '@/components/ui/tons';
import { Spinner } from '@/components/ui/spinner';
import {
  dataBR,
  documentosSemPapel,
  precisaDeGente,
  type SituacaoCertidao,
} from '@/lib/certidoes/situacao';
import type { Papel } from '@/lib/certidoes/papel';
import { consultaDoDocumento } from '@/lib/certidoes/tipos';
import { hojeEmSaoPaulo } from '@/lib/datas';
import {
  doItem,
  type BlocoDocumentos,
  type ItemDocumento,
  type SituacaoBloco,
} from '@/lib/documentos/blocos';
import { labelTipoDoc } from '@/lib/documentos-checklist';
import { cn } from '@/lib/utils';
import { deletarDocumento, getSignedUrl } from '../documentos-actions';
import { enviarDocumento } from '../enviar-documento';
import { AbrirSite, PuxarCertidoes, usePuxar, type CertidoesView } from '../puxar-certidoes';
import { EnviarVarios } from './enviar-varios';
import { ABAIXO_DA_FAIXA } from './faixa-ia';

export type ArquivoDoc = {
  id: string;
  tipo: string;
  nome_original: string;
  storage_path: string;
  /** Diz ao "Ver" se é foto ou PDF. */
  mime_type: string | null;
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

/** Com a busca ligada, a dica diz o que o botão faz. */
const DICA_PUXAR: TopicoAjuda = {
  titulo: 'Puxar certidões',
  texto: 'Federais, trabalhista e impostos vêm sozinhas. As dos TJs e o Serasa são à mão.',
};

/** Só para quem usa a IA. */
const DICA_IA: TopicoAjuda = {
  titulo: 'Preencher com IA',
  texto:
    'Ela lê o documento, a certidão, a conta de luz e o comprovante do banco. Você confere e salva.',
};

/** Linhas que nenhum botão preenche (o "diversos" é livre, não conta). */
const A_MAO = new Set([
  'certidao_civel_tj_estadual',
  'certidao_fiscal_tj',
  'certidao_criminal_tj',
  'serasa',
]);

/** Vale para as três etapas. */
const DICA_DEVOLUCAO: TopicoAjuda = {
  titulo: 'Devolução',
  texto: 'Documento ilegível ou incompleto é devolvido.',
};

const fmtData = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

const CERTIDOES_DE_ESTADO_CIVIL = ['certidao_nascimento', 'certidao_casamento'];

export function PainelDocumentos({
  operacaoId,
  blocos,
  blocoInicial,
  pedido,
  documentos,
  certidoes,
  papeis,
  naDdFiscal,
  certidoesSemLer,
  usuarioAtualId,
  isAdmin,
  usaIa,
  semEstadoCivil,
  formularioCedente,
  rodapeCertidoes,
}: {
  operacaoId: string;
  blocos: BlocoView[];
  blocoInicial: BlocoDocumentos;
  /** Muda quando o "Abrir" de um aviso traz para cá: vai para o `blocoInicial`. */
  pedido: string;
  documentos: ArquivoDoc[];
  /** O que os órgãos responderam (null = a busca ainda não existe no banco). */
  certidoes: CertidoesView | null;
  /** O que a plataforma viu no papel de cada certidão anexada à mão, pelo id. */
  papeis: Record<string, Papel>;
  /** Deu erro ao ler as respostas: as linhas não podem parecer em ordem. */
  certidoesSemLer: boolean;
  naDdFiscal: boolean;
  usuarioAtualId: string;
  isAdmin: boolean;
  /** A IA lê os documentos do credor para esta pessoa. */
  usaIa: boolean;
  /** O estado civil não está no cadastro. */
  semEstadoCivil: boolean;
  /** Formulário "Informações do cedente", mostrado no bloco 2. */
  formularioCedente: ReactNode;
  /** Consulta da Judit, mostrada no bloco 3. */
  rodapeCertidoes: ReactNode;
}) {
  const [atual, setAtual] = useState<BlocoDocumentos>(blocoInicial);
  const [pedidoVisto, setPedidoVisto] = useState(pedido);
  if (pedido !== pedidoVisto) {
    setPedidoVisto(pedido);
    setAtual(blocoInicial);
  }
  const bloco = blocos.find((b) => b.key === atual)!;
  const porTipo = (tipo: string) => documentos.filter((d) => d.tipo === tipo);
  /**
   * O que a linha mostra. O estado civil escolhe se a linha é a de nascimento ou a
   * de casamento, e o arquivo da outra sumia da tela. O que conta como entregue
   * continua sendo só `doItem`.
   */
  const naLinha = (item: ItemDocumento) =>
    usaIa && CERTIDOES_DE_ESTADO_CIVIL.includes(item.tipo)
      ? documentos.filter((d) => CERTIDOES_DE_ESTADO_CIVIL.includes(d.tipo))
      : documentos.filter((d) => doItem(item, d.tipo));
  const tiposComArquivo = new Set(documentos.map((d) => d.tipo));
  const { puxar, pending: pedindo, pergunta } = usePuxar(operacaoId, certidoes?.uf ?? null);
  const certidaoDe = (tipo: string) => {
    const consulta = consultaDoDocumento(tipo);
    return certidoes?.lista.find((c) => c.consulta === consulta) ?? null;
  };
  const comPendencia = (certidoes?.lista ?? []).some((c) => c.estado === 'pendencia');
  // O órgão recusou e não deu papel: não há o que anexar nesta linha.
  const semPapel = new Set(documentosSemPapel(certidoes?.lista ?? []));
  /** Todo arquivo da linha tem algo estranho. O errado ao lado do certo não conta. */
  const papelRuim = (tipo: string) =>
    porTipo(tipo).length > 0 && porTipo(tipo).every((d) => papeis[d.id]?.avisos.length);
  const aConferir =
    certidoesSemLer ||
    (certidoes?.lista ?? []).some(precisaDeGente) ||
    documentos.some((d) => papelRuim(d.tipo));

  async function baixar(doc: ArquivoDoc) {
    const r = await getSignedUrl(doc.storage_path);
    if (!r.ok || !r.data) {
      toast.error(r.ok ? 'Falha ao gerar o link.' : r.error);
      return;
    }
    window.open(r.data.url, '_blank', 'noopener');
  }

  async function baixarTudo() {
    const docs = bloco.itens.flatMap(naLinha);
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
            // Arquivo no lugar não basta: sem a resposta em ordem a etapa não fica verde.
            const falta = b.key === 'certidoes' && aConferir;
            const completo = b.situacao.completo && !falta;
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
                  className={`shrink-0 text-right text-sm font-medium ${completo ? 'text-green-700' : 'text-neutral-500'}`}
                >
                  {completo ? 'Concluída' : `${b.situacao.enviados}/${b.situacao.total}`}
                  {falta &&
                    (comPendencia ? (
                      <span className="block text-red-700">Tem pendência</span>
                    ) : (
                      <span className="block text-amber-800">Conferir</span>
                    ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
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
                casamentoNaDeNascimento={usaIa && semEstadoCivil}
              />
            </div>
          </div>

          {/* Com a IA, trocar de etapa só esconde o formulário: o que está escrito
              e a leitura que está andando continuam. `contents` deixa a faixa da IA
              acompanhar a rolagem também sobre a lista de baixo. */}
          {(usaIa || atual === 'cedente') && (
            <div className={atual === 'cedente' ? 'contents' : 'hidden'}>{formularioCedente}</div>
          )}

          {atual === 'certidoes' && certidoesSemLer && (
            <p className="flex items-center gap-2 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
              <CircleAlert className="size-4 shrink-0" />
              Não deu para ler as respostas das certidões. Atualize a página.
            </p>
          )}
          {atual === 'certidoes' && certidoes && (
            <PuxarCertidoes operacaoId={operacaoId} certidoes={certidoes} destaque />
          )}

          <div
            className={cn(
              'space-y-3 rounded-xl border border-neutral-200 bg-white p-5',
              usaIa && atual === 'cedente' && ABAIXO_DA_FAIXA,
            )}
          >
            {bloco.itens.map((item) => (
              <LinhaDocumento
                key={item.tipo}
                operacaoId={operacaoId}
                item={item}
                arquivos={naLinha(item)}
                podeApagar={(d) => isAdmin || d.uploaded_by === usuarioAtualId}
                onBaixar={baixar}
                certidao={certidaoDe(item.tipo)}
                aMao={certidoes?.podePuxar === true && A_MAO.has(item.tipo)}
                semPapel={semPapel.has(item.tipo)}
                papeis={papeis}
                papelRuim={papelRuim(item.tipo)}
                naDdFiscal={naDdFiscal}
                onPuxar={certidoes?.podePuxar && !certidoes.impede && !pedindo ? puxar : undefined}
              />
            ))}
            {/* Antes num cartão "Avisos importantes" ao lado (limpeza visual, 22/12). */}
            <p className="pt-1 text-sm text-neutral-600">PDF, JPG ou PNG, até 20 MB</p>
          </div>
          {pergunta}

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
                const c = certidaoDe(i.tipo);
                return (
                  <li key={i.tipo} className="flex items-start gap-2">
                    {(c && precisaDeGente(c)) || papelRuim(i.tipo) ? (
                      <CircleAlert
                        className={`mt-0.5 size-4 shrink-0 ${c?.estado === 'pendencia' ? 'text-red-600' : 'text-amber-600'}`}
                      />
                    ) : ok ? (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-600" />
                    ) : (
                      <Circle className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                    )}
                    <span className="text-neutral-800">
                      {i.label}
                      {i.obrigatorio && !ok && !semPapel.has(i.tipo) && (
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
            topicos={[
              ...(atual === 'certidoes' && certidoes?.podePuxar
                ? [DICA_PUXAR, ...DICAS[atual].slice(1)]
                : DICAS[atual]),
              ...(atual === 'cedente' && usaIa ? [DICA_IA] : []),
              DICA_DEVOLUCAO,
            ]}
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
  certidao,
  aMao,
  semPapel,
  papeis,
  papelRuim,
  naDdFiscal,
  onPuxar,
}: {
  operacaoId: string;
  item: ItemDocumento;
  arquivos: ArquivoDoc[];
  podeApagar: (d: ArquivoDoc) => boolean;
  onBaixar: (d: ArquivoDoc) => void;
  /** A certidão puxada que preenche esta linha (null = linha comum). */
  certidao: SituacaoCertidao | null;
  /** Só sai no site do órgão: diz isso antes de a pessoa procurar o botão. */
  aMao: boolean;
  /** O órgão recusou a certidão: não cobra arquivo. */
  semPapel: boolean;
  papeis: Record<string, Papel>;
  /** Nenhum arquivo desta linha serve como está. */
  papelRuim: boolean;
  naDdFiscal: boolean;
  onPuxar?: (consulta: string) => void;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const enviado = arquivos.some((d) => doItem(item, d.tipo));
  const selo = (certidao && seloDa(certidao)) ?? (papelRuim ? PAPEL_RUIM : null);
  const jaTem = certidao?.estado === 'anexada' || certidao?.estado === 'limpa';
  const site = certidao?.falta?.site ?? (jaTem ? null : certidao?.site);
  const cor = selo?.cor ?? (enviado ? 'verde' : 'nenhuma');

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
    <div className={`rounded-lg border p-4 ${COR_LINHA[cor].caixa}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-64 flex-1 items-start gap-3">
          {cor === 'verde' ? (
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-green-600" />
          ) : certidao?.estado === 'puxando' ? (
            <Spinner size={5} className="mt-0.5 shrink-0 text-amber-600" />
          ) : cor === 'nenhuma' ? (
            <Circle className="mt-0.5 size-5 shrink-0 text-neutral-500" />
          ) : (
            <CircleAlert className={`mt-0.5 size-5 shrink-0 ${COR_LINHA[cor].icone}`} />
          )}
          <div className="min-w-0">
            <div className="text-base font-medium text-neutral-900">{item.label}</div>
            <div className="mt-0.5 text-sm text-neutral-700">{item.descricao}</div>
            {selo?.texto && (
              <p className={`mt-1.5 text-sm font-medium ${COR_LINHA[selo.cor].texto}`}>
                {selo.texto}
              </p>
            )}
            {semPapel && !enviado && (
              <p className="mt-1 text-sm text-neutral-800">
                Não precisa anexar.
                {naDdFiscal && ' Marque “Com restrição” ao enviar para análise.'}
              </p>
            )}
            {certidao && selo && cor !== 'verde' && certidao.detalhes.length > 0 && (
              <ul className="mt-1.5 space-y-1 text-sm text-neutral-800">
                {certidao.detalhes.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {aMao && !enviado && (
            <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700">
              À mão
            </span>
          )}
          {selo && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${COR_LINHA[selo.cor].selo}`}
            >
              {selo.rotulo}
            </span>
          )}
          {site && <AbrirSite site={site} />}
          {selo?.puxarDeNovo && certidao && onPuxar && (
            <Button size="sm" variant="outline" onClick={() => onPuxar(certidao.consulta)}>
              <RefreshCw className="size-4" />
              {selo.puxarDeNovo}
            </Button>
          )}
          {item.obrigatorio && !enviado && !selo && (
            <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">
              Obrigatório
            </span>
          )}
          {/* Sem selo "Pendente": o círculo vazio e o botão Enviar já dizem isso. */}
          {enviado && !selo && (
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
                  {d.tipo !== item.tipo && (
                    <div className="text-sm text-neutral-700">{labelTipoDoc(d.tipo)}</div>
                  )}
                  <div className="text-xs text-neutral-500">
                    Enviado em {fmtData(d.uploaded_at)}
                  </div>
                  <NoPapel papel={papeis[d.id]} />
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

/** O que a plataforma viu no papel que a pessoa anexou. */
function NoPapel({ papel }: { papel: Papel | undefined }) {
  if (!papel) return null;
  if (!papel.lido)
    return <p className="mt-1 text-sm text-neutral-700">É foto: a plataforma não leu.</p>;
  if (papel.avisos.length > 0)
    return (
      <ul className="mt-1 text-sm font-medium text-amber-800">
        {papel.avisos.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
    );
  return (
    <p className="mt-1 text-sm font-medium text-green-700">
      É do credor{papel.validaAte && ` e vale até ${dataBR(papel.validaAte)}`}.
    </p>
  );
}

const PAPEL_RUIM: NonNullable<ReturnType<typeof seloDa>> = {
  cor: 'ambar',
  rotulo: 'Conferir',
  texto: null,
};

type Cor = 'verde' | 'ambar' | 'vermelha' | 'nenhuma';

const COR_LINHA: Record<Cor, { caixa: string; icone: string; texto: string; selo: string }> = {
  verde: {
    caixa: 'border-green-200 bg-green-50/40',
    icone: 'text-green-600',
    texto: 'text-green-700',
    selo: 'bg-green-100 text-green-700',
  },
  ambar: {
    caixa: 'border-amber-200 bg-amber-50/40',
    icone: 'text-amber-600',
    texto: 'text-amber-800',
    selo: 'bg-amber-100 text-amber-800',
  },
  vermelha: {
    caixa: 'border-red-200 bg-red-50/40',
    icone: 'text-red-600',
    texto: 'text-red-700',
    selo: 'bg-red-100 text-red-700',
  },
  nenhuma: { caixa: 'border-neutral-200', icone: '', texto: '', selo: '' },
};

/** O selo da linha pela resposta do órgão. null = linha comum (à mão ou vazia). */
function seloDa(c: SituacaoCertidao): {
  cor: Exclude<Cor, 'nenhuma'>;
  rotulo: string;
  texto: string | null;
  puxarDeNovo?: string;
} | null {
  // A tentativa que falhou não esconde o que o órgão já tinha respondido.
  const comFalha = (texto: string | null) =>
    [texto, c.falha && `A última tentativa não veio. ${c.falha}`].filter(Boolean).join(' ') || null;
  switch (c.estado) {
    case 'puxando':
      return { cor: 'ambar', rotulo: 'Puxando', texto: null };
    case 'limpa':
      return {
        cor: 'verde',
        rotulo: 'Nada consta',
        texto: c.validaAte ? `Vale até ${dataBR(c.validaAte)}` : null,
      };
    case 'pendencia':
      return {
        cor: 'vermelha',
        rotulo: 'Tem pendência',
        texto: comFalha(c.motivo),
        puxarDeNovo: 'Puxar de novo',
      };
    case 'conferir':
      return {
        cor: 'ambar',
        rotulo: c.falta ? c.falta.selo : 'Conferir',
        texto: comFalha(c.motivo),
        // A nova viria igual, e cada pedido é pago.
        puxarDeNovo: c.falta ? undefined : 'Puxar de novo',
      };
    case 'outro_estado':
      return {
        cor: 'ambar',
        rotulo: 'Outro estado',
        texto: comFalha(c.motivo),
        puxarDeNovo: c.soNoSite ? undefined : 'Puxar de novo',
      };
    case 'vencida': {
      // Ainda vale hoje, mas não no dia marcado no cartório.
      const antesDoCartorio = !!c.validaAte && c.validaAte >= hojeEmSaoPaulo();
      return {
        cor: 'ambar',
        rotulo: antesDoCartorio ? 'Vence antes do cartório' : 'Venceu',
        texto: comFalha(
          [
            c.validaAte && `${antesDoCartorio ? 'Vale' : 'Valeu'} até ${dataBR(c.validaAte)}.`,
            c.puxarDesde && `Puxe de novo a partir de ${dataBR(c.puxarDesde)}.`,
            c.motivo,
          ]
            .filter(Boolean)
            .join(' '),
        ),
        puxarDeNovo: c.esperar || c.soNoSite ? undefined : 'Puxar de novo',
      };
    }
    case 'vazia':
      if (c.soNoSite) return { cor: 'ambar', rotulo: 'À mão', texto: c.falha };
      return c.falha
        ? { cor: 'ambar', rotulo: 'Não veio', texto: c.falha, puxarDeNovo: 'Tentar de novo' }
        : null;
    case 'anexada':
      return null;
  }
}
