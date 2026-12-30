'use client';

import { useRef, useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowLeftRight,
  Check,
  CircleAlert,
  CircleCheck,
  FileUp,
  FolderOpen,
  Gavel,
  Send,
  X,
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ComoFunciona } from '@/components/ui/como-funciona';
import { TEXTO } from '@/components/ui/tons';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { blocoAtual, destaqueDaEtapa } from '@/lib/fluxo/acao-principal';
import {
  faltaPuxar,
  juntarRascunho,
  rascunhoRestricao,
  travaDaEspera,
  travaDaRestricao,
} from '@/lib/certidoes/situacao';
import { pedirExplicacao, travaDaConferencia, type Conferencia } from '@/lib/certidoes/conferencia';
import { analistaPadrao } from '@/lib/fluxo/mudar-etapa';
import type { Acao, AcaoDisponivel } from '@/lib/fluxo/passagens';
import {
  juntarPedido,
  labelDocumentoPedido,
  opcoesDocumentoPedido,
  rotuloSubir,
  separarPedido,
} from '@/lib/fluxo/pedido-documento';
import type { BlocoResumo, Situacao } from '@/lib/fluxo/resumo-investimento';
import type { RespostaEstagiario } from '@/lib/fluxo/resposta-estagiario';
import type { AnaliseBanco } from '@/lib/triagem/para-operacao';
import { AutosSecao } from '../../_autos/autos-secao';
import { enviarDocumento } from './enviar-documento';
import { AgendaCartorio, type CartorioMarcado } from './agenda-cartorio';
import { CaixaRespostaEstagiario } from './caixa-resposta-estagiario';
import { CartaoAnaliseBanco } from './cartao-analise-banco';
import { ConferenciaArquivos, respostaDeAgora, type ConferirView } from './conferencia-arquivos';
import { AcompanharCertidoes, PuxarCertidoes, type CertidoesView } from './puxar-certidoes';
import { TrocarAdvogado } from './trocar-advogado';
import {
  decidirCompra,
  decidirJuridico,
  devolverAoEstagiario,
  devolverAoJuridico,
  enviarParaAnalise,
  enviarParaJuridico,
  enviarParaPagamento,
  finalizarOperacao,
} from './fluxo-actions';

/**
 * O que a etapa pede, no topo da operação (mesmo molde do painel da proposta).
 *
 * Cada pessoa vê só o que é dela agora: o advogado vê o parecer, o estagiário
 * vê o pedido devolvido, o Renato vê a decisão da compra. Quem não tem nada a
 * fazer vê com quem a operação está e o que se espera.
 */

export type Pessoa = { id: string; nome: string };
export type ParecerView = {
  id: string;
  tipo: 'juridico' | 'fiscal' | 'investimento';
  decisao: 'aprovado' | 'reprovado';
  texto: string;
  autor: string | null;
  created_at: string;
  documento: { id: string; nome: string } | null;
};

type Props = {
  operacaoId: string;
  numeroProcesso: string;
  etapa: string;
  comQuem: { nome: string; perfil: string; ehVoce: boolean };
  /** Na DD Jurídica: está com o advogado (false = o jurídico devolveu). */
  comAdvogado: boolean;
  acoes: AcaoDisponivel[];
  advogados: Pessoa[];
  analistas: Pessoa[];
  juridicoAtualId: string | null;
  pareceres: ParecerView[];
  /** O último pedido do jurídico ao estagiário (quando a bola voltou). */
  pedidoAberto: string | null;
  /** A volta do estagiário ao advogado: pedido, resposta e arquivos (achado 17). */
  respostaEstagiario?: RespostaEstagiario | null;
  /** O que a IA viu no Banco, acima dos autos de quem dá o parecer. */
  analise?: AnaliseBanco | null;
  documentos: { cedenteCompleto: boolean; certidoesCompletas: boolean; certidoesFaltando: number };
  /** O que a plataforma puxou dos órgãos (null = ainda não dá para puxar). */
  certidoes?: CertidoesView | null;
  /** DD fiscal: os arquivos que só uma pessoa lê (o parceiro externo não recebe). */
  conferir?: ConferirView[];
  /** Cartório e Pagamento: o que piorou depois da compra e o que não vale no dia marcado. */
  certidoesDepoisDaCompra?: {
    compraAprovada: boolean;
    novidades: string[];
    puxando: string[];
    refazer: string[];
    esperar: string[];
  } | null;
  /** Só na análise de investimento: o resumo pronto da operação. */
  resumo?: { blocos: BlocoResumo[]; texto: string } | null;
  /** Etapa Cartório: o que já foi marcado. */
  cartorio?: CartorioMarcado | null;
};

const TITULO: Record<string, string> = {
  aceite: 'Próximo passo: jurídico',
  due_diligence_juridica: 'Análise jurídica',
  due_diligence_fiscal: 'Análise fiscal',
  analise_investimento: 'Análise de investimento',
  cartorio: 'Cartório',
  pagamento: 'Pagamento',
  finalizada: 'Operação finalizada',
  cancelada: 'Operação encerrada',
};

const ESPERA: Record<string, string> = {
  due_diligence_juridica: 'está com o parecer jurídico.',
  due_diligence_fiscal: 'está juntando as certidões e o Serasa.',
  analise_investimento: 'vai decidir a compra.',
  cartorio: 'está marcando o cartório.',
  pagamento: 'está cuidando do pagamento ao cedente.',
};

/** Os documentos que o jurídico pode pedir, um grupo por bloco da tela de documentos. */
const GRUPOS_DOC = opcoesDocumentoPedido();

const opcoesDoc = GRUPOS_DOC.map((g) => (
  <optgroup key={g.titulo} label={g.titulo}>
    {g.itens.map((i) => (
      <option key={i.tipo} value={i.tipo}>
        {i.label}
      </option>
    ))}
  </optgroup>
));

export function PainelEtapa(p: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Na análise de investimento a caixa já abre com o resumo, como rascunho que
  // o Renato edita (achado 19: o atalho era um link fácil de não ver).
  // Na DD fiscal, já abre com a pendência que o órgão respondeu.
  const rascunho =
    p.etapa === 'due_diligence_fiscal' ? rascunhoRestricao(p.certidoes?.lista ?? []) : '';
  const textoInicial =
    p.acoes.some((a) => a.acao === 'aprovar_compra') && p.resumo ? p.resumo.texto : rascunho;
  const [texto, setTexto] = useState(textoInicial);
  const [restricao, setRestricao] = useState(rascunho !== '');
  // Onde apareceu dívida ou processo, nos arquivos que a plataforma não lê.
  const [respondido, setRespondido] = useState<Conferencia | null>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  // "Falta algo para decidir?": caixa e documento próprios, longe da decisão (achado 14).
  const [pedido, setPedido] = useState('');
  const [tipoPedido, setTipoPedido] = useState('');
  // "Não aprovo" / "Não aprovar" encerram a operação: pedem confirmação.
  const [confirmarNao, setConfirmarNao] = useState<null | 'juridico' | 'compra'>(null);
  // Pedido do jurídico, na tela do estagiário (achado 16): o documento escolhido
  // quando o pedido não diz qual é, e o nome do último arquivo subido aqui.
  const [tipoSubir, setTipoSubir] = useState('');
  const [subiu, setSubiu] = useState<string | null>(null);

  // As certidões chegam com a tela aberta: a pendência marca "Com restrição" e
  // se escreve sozinha, sem apagar o que a pessoa já digitou.
  const [rascunhoVisto, setRascunhoVisto] = useState(rascunho);
  if (rascunhoVisto !== rascunho) {
    setRascunhoVisto(rascunho);
    const intocado = !texto.trim() || texto.trim() === rascunhoVisto.trim();
    setTexto(intocado ? rascunho : juntarRascunho(texto, rascunho, rascunhoVisto));
    if (rascunho || intocado) setRestricao(rascunho !== '');
  }

  // Quem fica na página quando a etapa anda (o admin faz várias seguidas): a
  // caixa recomeça como a etapa nova pede. Um pedido novo do jurídico recomeça
  // o "Anexado".
  const [etapaVista, setEtapaVista] = useState(p.etapa);
  if (etapaVista !== p.etapa) {
    setEtapaVista(p.etapa);
    setTexto(textoInicial);
    setRestricao(rascunho !== '');
    setRespondido(null);
    setConfirmarNao(null);
  }
  const [pedidoVisto, setPedidoVisto] = useState(p.pedidoAberto);
  if (pedidoVisto !== p.pedidoAberto) {
    setPedidoVisto(p.pedidoAberto);
    setSubiu(null);
    setTipoSubir('');
  }
  // Começa em branco: vir com o primeiro da lista marcado mandou a operação para
  // o advogado errado no reteste de 21/12 (o botão fica travado até escolher).
  const [advogado, setAdvogado] = useState(p.juridicoAtualId ?? '');
  // Trocaram o advogado com a página aberta: o campo não pode ficar no antigo.
  const [juridicoVisto, setJuridicoVisto] = useState(p.juridicoAtualId);
  if (juridicoVisto !== p.juridicoAtualId) {
    setJuridicoVisto(p.juridicoAtualId);
    setAdvogado(p.juridicoAtualId ?? '');
  }
  const [analista, setAnalista] = useState(analistaPadrao(p.analistas) ?? '');
  const inputArquivo = useRef<HTMLInputElement>(null);
  const inputPedido = useRef<HTMLInputElement>(null);

  const tem = (a: Acao) => p.acoes.find((x) => x.acao === a);
  const atual = blocoAtual(p.acoes);
  // No Aceite, quem não tem o que enviar só vê os pareceres já dados.
  const soPareceres = p.etapa === 'aceite' && !atual;
  const outrosAdvogados = p.advogados.filter((a) => a.id !== p.juridicoAtualId);
  const ped = separarPedido(p.pedidoAberto);
  // Uma ação principal em destaque em cada etapa (achado 11).
  const destaque = destaqueDaEtapa({
    acao: atual?.acao ?? null,
    trava: atual?.trava ?? null,
    advogadoEscolhido: !!advogado,
    // Sem pedido aberto não há o que subir: o principal já é devolver.
    subiuArquivo: !!subiu || !p.pedidoAberto,
    cartorioMarcado: !!p.cartorio?.em,
    temCertidaoPraPuxar:
      !!p.certidoes?.podePuxar &&
      !p.certidoes.impede &&
      !p.certidoes.lista.some((c) => c.estado === 'puxando') &&
      faltaPuxar(p.certidoes.lista, p.certidoes.uf).length > 0,
  });

  function rodar(
    fn: () => Promise<{ ok: true } | { ok: false; error: string }>,
    ok: string,
    limpar = () => {
      setTexto('');
      setArquivo(null);
    },
  ) {
    startTransition(async () => {
      const r = await fn();
      if (!r.ok) {
        toast.error(r.error);
        // A tela podia estar velha: mostra o que mudou, sem perder o que foi escrito.
        router.refresh();
        return;
      }
      toast.success(ok);
      limpar();
      router.refresh();
    });
  }

  /** Sobe o PDF (se houver) antes da decisão e devolve o id do documento. */
  async function subir(
    tipo: string,
  ): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
    if (!arquivo) return { ok: true, id: null };
    return enviarDocumento(arquivo, p.operacaoId, tipo);
  }

  function decidir(
    acao: (
      id: string,
      d: 'aprovado' | 'reprovado',
      t: string,
      doc: string | null,
    ) => ReturnType<typeof decidirJuridico>,
    tipoDoc: string,
    decisao: 'aprovado' | 'reprovado',
    ok: string,
  ) {
    if (!texto.trim()) {
      toast.error(decisao === 'aprovado' ? 'Escreva o parecer.' : 'Escreva o motivo.');
      return;
    }
    rodar(async () => {
      const up = await subir(tipoDoc);
      if (!up.ok) return up;
      return acao(p.operacaoId, decisao, texto, up.id);
    }, ok);
  }

  /**
   * "Não aprovo" / "Não aprovar": confere o motivo e abre a confirmação. Na
   * compra, o resumo intocado não serve de motivo (o estagiário vai repassar
   * o motivo ao credor).
   */
  function pedirNao(qual: 'juridico' | 'compra') {
    const t = texto.trim();
    if (!t || (qual === 'compra' && p.resumo && t === p.resumo.texto.trim())) {
      toast.error('Escreva o motivo.');
      return;
    }
    setConfirmarNao(qual);
  }

  function anexar(tipo: string, file: File, aviso = 'Arquivo anexado', depois?: () => void) {
    startTransition(async () => {
      const r = await enviarDocumento(file, p.operacaoId, tipo);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(aviso);
      depois?.();
      router.refresh();
    });
  }

  /** Sobe o documento que o jurídico pediu, direto no item certo (achado 16). */
  function subirPedido(tipo: string, file: File) {
    const label = labelDocumentoPedido(tipo) ?? 'Documento';
    anexar(tipo, file, `${label}: arquivo anexado`, () => setSubiu(file.name));
  }

  const caixaTexto = (placeholder: string) => (
    <textarea
      value={texto}
      onChange={(e) => setTexto(e.target.value)}
      placeholder={placeholder}
      rows={texto.length > 600 ? 14 : 4}
      disabled={pending}
      className="w-full rounded-md border border-neutral-200 bg-white p-3 text-sm outline-none focus:border-neutral-900"
    />
  );

  const campoPdf = (rotulo: string) => (
    <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-700">
      <FileUp className="size-4" />
      {arquivo ? (
        <span className="font-medium text-neutral-900">{arquivo.name}</span>
      ) : (
        <span className="underline underline-offset-2">{rotulo}</span>
      )}
      <input
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        className="hidden"
        disabled={pending}
        onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
      />
    </label>
  );

  const selecao = (
    valor: string,
    set: (v: string) => void,
    opcoes: Pessoa[],
    label: string,
    destacar = false,
  ) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-neutral-700">{label}</span>
      <select
        value={valor}
        onChange={(e) => set(e.target.value)}
        disabled={pending}
        className={cn(
          'h-10 rounded-md border bg-white px-2 text-sm',
          destacar ? 'border-neutral-900 ring-2 ring-neutral-900/10' : 'border-neutral-200',
        )}
      >
        {valor === '' && (
          <option value="" disabled>
            Escolha…
          </option>
        )}
        {opcoes.map((o) => (
          <option key={o.id} value={o.id}>
            {o.nome}
          </option>
        ))}
      </select>
    </label>
  );

  const travado = (a: AcaoDisponivel | undefined) =>
    a?.trava ? (
      <p className="flex items-center gap-2 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
        <CircleAlert className="size-4 shrink-0" />
        {a.trava}
      </p>
    ) : null;

  const verDocs = (
    <Link
      href={`/operacoes/${p.operacaoId}/documentos`}
      className="inline-flex items-center gap-1.5 text-sm font-medium text-sky-700 underline-offset-2 hover:underline"
    >
      <FolderOpen className="size-4" />
      Ver documentos
    </Link>
  );

  // Botão (e não link) para a tela de documentos, quando ir lá é o próximo passo.
  const verDocsBotao = (
    <Link
      href={`/operacoes/${p.operacaoId}/documentos`}
      className={cn(buttonVariants(), 'h-10 px-4 font-semibold')}
    >
      <FolderOpen className="size-4" />
      Ver documentos
    </Link>
  );

  const rotulo = (t: string) => <div className="text-sm font-semibold text-neutral-900">{t}</div>;

  /** Confirmação do "Não aprovo" / "Não aprovar": os dois encerram a operação. */
  const confirmacaoNao = (
    qual: 'juridico' | 'compra',
    titulo: string,
    botao: string,
    confirmar: () => void,
  ) => (
    <AlertDialog
      open={confirmarNao === qual}
      onOpenChange={(aberto) => !aberto && setConfirmarNao(null)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{titulo}</AlertDialogTitle>
          <AlertDialogDescription>
            A operação será encerrada e o estagiário vai avisar o credor. Depois, só um admin
            consegue reabrir.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Voltar</AlertDialogCancel>
          <AlertDialogAction
            variant="nao"
            disabled={pending}
            onClick={() => {
              setConfirmarNao(null);
              confirmar();
            }}
          >
            {botao}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  let corpo: ReactNode = null;

  if (atual?.acao === 'enviar_juridico') {
    corpo = (
      <div className="flex flex-wrap items-end gap-4">
        {/* No Aceite, a frase "O credor aceitou…" já está em cima do cartão. */}
        {p.etapa !== 'aceite' && (
          <p className="w-full text-sm text-neutral-800">Esta operação ainda não tem advogado.</p>
        )}
        <div className="min-w-60">
          {selecao(
            advogado,
            setAdvogado,
            p.advogados,
            'Advogado',
            destaque === 'escolher_advogado',
          )}
        </div>
        <Button
          variant={destaque === 'enviar_juridico' ? 'default' : 'outline'}
          disabled={pending || !advogado || !!atual.trava}
          onClick={() =>
            rodar(() => enviarParaJuridico(p.operacaoId, advogado), 'Enviado para o jurídico')
          }
          className="h-10 px-4 font-semibold"
        >
          {pending ? <Spinner /> : <Send className="size-4" />}
          Enviar para o jurídico
        </Button>
      </div>
    );
  } else if (atual?.acao === 'aprovar_juridico') {
    corpo = (
      <div className="space-y-4">
        {p.respostaEstagiario && (
          <CaixaRespostaEstagiario r={p.respostaEstagiario} verDocs={verDocs} />
        )}
        {p.analise && <CartaoAnaliseBanco a={p.analise} />}
        <AutosSecao
          numero={p.numeroProcesso}
          className="rounded-lg border border-neutral-200 p-5"
          aoUsarRascunho={(t) => {
            const usar = () => {
              setTexto(t);
              toast.success('O texto está na caixa do parecer. Corrija e decida.');
            };
            if (!texto.trim() || texto === t) usar();
            else
              toast('A caixa do parecer já tem texto.', {
                action: { label: 'Trocar', onClick: usar },
              });
          }}
        />
        {/* Achado 14: a decisão de um lado, o "falta algo" do outro, cada um com
            a sua caixa. Escrever um pedido e clicar "Não aprovo" por engano
            encerrava a operação. */}
        <div className="space-y-3">
          {rotulo('Sua decisão')}
          {caixaTexto('Parecer: o que foi analisado e a conclusão')}
          {campoPdf('Anexar o parecer assinado (PDF, opcional)')}
          <div className="flex flex-wrap gap-3">
            <Button
              variant="sim"
              disabled={pending}
              onClick={() =>
                decidir(decidirJuridico, 'parecer_juridico', 'aprovado', 'Parecer aprovado')
              }
              className="h-11 flex-1 font-semibold"
            >
              <Check className="size-4" />
              Aprovo
            </Button>
            <Button
              variant="nao"
              disabled={pending}
              onClick={() => pedirNao('juridico')}
              className="h-11 flex-1 font-semibold"
            >
              <X className="size-4" />
              Não aprovo
            </Button>
          </div>
        </div>
        <div className="space-y-3 border-t border-neutral-100 pt-5">
          {rotulo('Falta algo para decidir?')}
          <textarea
            value={pedido}
            onChange={(e) => setPedido(e.target.value)}
            placeholder="O que falta (ex.: a decisão da folha 183)"
            rows={3}
            disabled={pending}
            className="w-full rounded-md border border-neutral-200 bg-white p-3 text-sm outline-none focus:border-neutral-900"
          />
          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="flex max-w-full min-w-60 flex-col gap-1.5">
              <span className="text-sm font-medium text-neutral-700">Documento que falta</span>
              <select
                value={tipoPedido}
                onChange={(e) => setTipoPedido(e.target.value)}
                disabled={pending}
                className="h-10 max-w-full rounded-md border border-neutral-200 bg-white px-2 text-sm"
              >
                <option value="">Nenhum documento específico</option>
                {opcoesDoc}
              </select>
            </label>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => {
                if (!pedido.trim()) {
                  toast.error('Diga o que falta pro estagiário resolver.');
                  return;
                }
                rodar(
                  () =>
                    devolverAoEstagiario(p.operacaoId, juntarPedido(pedido, tipoPedido || null)),
                  'Devolvido ao estagiário',
                  () => {
                    setPedido('');
                    setTipoPedido('');
                  },
                );
              }}
              className="h-10 px-4"
            >
              <ArrowLeftRight className="size-4" />
              Devolver ao estagiário
            </Button>
          </div>
        </div>
        <ComoFunciona
          titulo="O que cada botão faz"
          topicos={[
            { titulo: 'Aprovo', texto: 'Decisão final. A operação vai para a análise fiscal.' },
            {
              titulo: 'Não aprovo',
              texto: 'Decisão final. A operação é encerrada e o estagiário avisa o credor.',
            },
            {
              titulo: 'Devolver ao estagiário',
              texto:
                'Ainda não dá para decidir. O estagiário resolve o que falta e a operação volta para você.',
            },
          ]}
        />
        {confirmacaoNao('juridico', 'Não aprovar e encerrar a operação?', 'Sim, não aprovo', () =>
          decidir(decidirJuridico, 'parecer_juridico', 'reprovado', 'Operação encerrada'),
        )}
      </div>
    );
  } else if (atual?.acao === 'devolver_juridico') {
    // Achado 16: o jurídico diz qual documento falta e o arquivo sobe direto no
    // item certo. Pedido sem documento (ou "Outro"): a pessoa escolhe o item.
    const tipoFixo = ped.tipo && ped.tipo !== 'outro' ? ped.tipo : null;
    const tipoAlvo = tipoFixo ?? tipoSubir;
    corpo = (
      <div className="space-y-4">
        {p.pedidoAberto && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <div className="text-xs font-semibold tracking-wide uppercase">Pedido do jurídico</div>
            {ped.texto && <p className="mt-1 whitespace-pre-wrap">{ped.texto}</p>}
            {!ped.tipo && ped.label && (
              <p className="mt-1 font-medium">Documento pedido: {ped.label}</p>
            )}
            <div className="mt-3 flex flex-wrap items-end gap-3">
              {!tipoFixo && (
                <label className="flex max-w-full flex-col gap-1.5">
                  <span className="text-sm font-medium text-neutral-800">Que documento é?</span>
                  <select
                    value={tipoSubir}
                    onChange={(e) => setTipoSubir(e.target.value)}
                    disabled={pending}
                    className="h-10 max-w-full rounded-md border border-neutral-200 bg-white px-2 text-sm text-neutral-900"
                  >
                    <option value="" disabled>
                      Escolha…
                    </option>
                    {opcoesDoc}
                  </select>
                </label>
              )}
              <Button
                variant={destaque === 'subir_pedido' ? 'default' : 'outline'}
                disabled={pending || !tipoAlvo}
                onClick={() => inputPedido.current?.click()}
                className="h-10 px-4 font-semibold"
              >
                {pending ? <Spinner /> : <FileUp className="size-4" />}
                {subiu ? 'Subir outro' : tipoFixo ? rotuloSubir(ped.label) : 'Subir documento'}
              </Button>
              <input
                ref={inputPedido}
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f && tipoAlvo) subirPedido(tipoAlvo, f);
                  e.target.value = '';
                }}
              />
            </div>
            {subiu && (
              <p className="mt-2 text-sm text-neutral-800">
                Anexado: <span className="font-medium break-all">{subiu}</span>
              </p>
            )}
          </div>
        )}
        {travado(atual)}
        {caixaTexto('O que foi feito (ex.: anexei a decisão da folha 183)')}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {/* Sem pedido aberto não há botão de subir: o atalho para os documentos fica. */}
          {!p.pedidoAberto && <div className="mr-auto">{verDocs}</div>}
          <Button
            variant={destaque === 'devolver_juridico' ? 'default' : 'outline'}
            disabled={pending || !!atual.trava}
            onClick={() =>
              rodar(() => devolverAoJuridico(p.operacaoId, texto), 'Devolvido ao jurídico')
            }
            className="h-10 px-4 font-semibold"
          >
            {pending ? <Spinner /> : <ArrowLeftRight className="size-4" />}
            Devolver ao jurídico
          </Button>
        </div>
      </div>
    );
  } else if (atual?.acao === 'enviar_analise') {
    const a = atual;
    const irAosDocs = destaque === 'ver_documentos';
    // Certidão com pendência não segue como "Sem restrição" (o servidor confere igual).
    const lista = p.certidoes?.lista ?? [];
    const travaRestricao = travaDaRestricao(lista, restricao, texto);
    // O que a plataforma não lê, quem envia responde (o servidor confere igual).
    const conferir = p.conferir ?? [];
    const conferencia = respostaDeAgora(conferir, respondido);
    const falta =
      travaRestricao ?? travaDaConferencia(conferir, respondido, restricao, texto, lista);
    corpo = (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Item ok={p.documentos.cedenteCompleto} texto="Documentos do cedente" />
          <Item
            ok={p.documentos.certidoesCompletas}
            texto="Certidões e Serasa"
            faltam={p.documentos.certidoesFaltando}
          />
        </div>
        {p.certidoes && (
          <PuxarCertidoes
            operacaoId={p.operacaoId}
            certidoes={p.certidoes}
            destaque={destaque === 'puxar_certidoes'}
          />
        )}
        {travado(a)}
        {!a.trava && conferir.length > 0 && (
          <ConferenciaArquivos
            lista={conferir}
            resposta={conferencia}
            antes={respondido?.comProblema ?? []}
            disabled={pending}
            onResponder={(r) => {
              setRespondido(r);
              setTexto(pedirExplicacao(texto, conferir, r, lista));
              // Só liga: voltar para "Sem restrição" é escolha de quem envia.
              if (r?.comProblema.length) setRestricao(true);
            }}
          />
        )}
        <div className="flex gap-2">
          {(
            [
              [false, 'Sem restrição'],
              [true, 'Com restrição'],
            ] as const
          ).map(([v, l]) => (
            <button
              key={l}
              type="button"
              aria-pressed={restricao === v}
              onClick={() => setRestricao(v)}
              className={`rounded-lg border px-4 py-2 text-sm font-medium ${
                restricao === v
                  ? v
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : 'border-green-300 bg-green-50 text-green-700'
                  : 'border-neutral-200 text-neutral-700'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
        <div>
          {caixaTexto(
            restricao
              ? 'Qual restrição (ex.: Serasa: dívida no banco X)'
              : (travaRestricao || conferir.some((c) => c.avisos.length > 0)) &&
                  !a.trava &&
                  !travaDaEspera(lista)
                ? 'O que você conferiu.'
                : 'Observação (opcional).',
          )}
          <div role="status">
            {!a.trava && falta && (
              <div className="mt-3">{travado({ acao: a.acao, trava: falta })}</div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-52">
              {selecao(analista, setAnalista, p.analistas, 'Quem decide a compra')}
            </div>
            {/* Faltando documento, ir aos documentos é o passo da vez (achado 11). */}
            {irAosDocs ? verDocsBotao : <div className="pb-2">{verDocs}</div>}
          </div>
          <Button
            variant={destaque === 'enviar_analise' ? 'default' : 'outline'}
            disabled={pending || !!a.trava || !!falta || !analista}
            onClick={() =>
              rodar(
                () => enviarParaAnalise(p.operacaoId, restricao, texto, analista, conferencia),
                'Enviado para análise',
                // A etapa nova recomeça a caixa. Esvaziar antes pediria o texto de novo.
                () => {},
              )
            }
            className="h-10 px-4 font-semibold"
          >
            {pending ? <Spinner /> : <Send className="size-4" />}
            Enviar para análise
          </Button>
        </div>
      </div>
    );
  } else if (atual?.acao === 'aprovar_compra') {
    // A caixa já abre com o resumo dos 4 blocos (achado 19): é rascunho, o
    // Renato corrige e decide.
    corpo = (
      <div className="space-y-4">
        {caixaTexto('Parecer de investimento: por que comprar (ou não).')}
        {campoPdf('Anexar o parecer de investimento (PDF, opcional)')}
        <div className="flex flex-wrap gap-3">
          <Button
            variant="sim"
            disabled={pending}
            onClick={() =>
              decidir(decidirCompra, 'parecer_investimento', 'aprovado', 'Compra aprovada')
            }
            className="h-11 flex-1 font-semibold"
          >
            <Check className="size-4" />
            Aprovar a compra
          </Button>
          <Button
            variant="nao"
            disabled={pending}
            onClick={() => pedirNao('compra')}
            className="h-11 flex-1 font-semibold"
          >
            <X className="size-4" />
            Não aprovar
          </Button>
        </div>
        {confirmacaoNao(
          'compra',
          'Não aprovar a compra e encerrar a operação?',
          'Sim, não aprovar',
          () => decidir(decidirCompra, 'parecer_investimento', 'reprovado', 'Operação encerrada'),
        )}
      </div>
    );
  } else if (atual?.acao === 'enviar_pagamento' || atual?.acao === 'finalizar') {
    const a = atual;
    const pagar = a.acao === 'finalizar';
    const tipo = pagar ? 'comprovante_pagamento' : 'escritura_cessao';
    const c = p.certidoesDepoisDaCompra;
    const avisosDoCartorio = [
      !!c?.puxando.length && `Puxando de novo: ${c.puxando.join(', ')}. Espere chegar.`,
      !!c?.refazer.length &&
        `No dia do cartório não vale mais: ${c.refazer.join(', ')}. Puxe de novo em Documentos.`,
      !!c?.esperar.length &&
        `Vence antes do cartório. Puxe de novo mais perto do dia: ${c.esperar.join('; ')}.`,
    ].filter((x): x is string => !!x);
    const chegando = c?.puxando.length ?? 0;
    corpo = (
      <div className="space-y-4">
        <AcompanharCertidoes operacaoId={p.operacaoId} puxando={chegando} />
        {tem('agendar_cartorio') && (
          <AgendaCartorio operacaoId={p.operacaoId} atual={p.cartorio ?? null} />
        )}
        {!!c?.novidades.length && (
          <div className="space-y-2 rounded-lg bg-red-50 p-4 text-sm text-red-800">
            <p className="flex items-start gap-2 font-semibold">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              {c.compraAprovada
                ? 'Mudou depois da compra aprovada. Fale com quem aprovou antes de pagar.'
                : 'Tem certidão com pendência. Fale com quem decide a compra antes de pagar.'}
            </p>
            <ul className="space-y-1 pl-6">
              {c.novidades.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            <div className="pl-6">{verDocs}</div>
          </div>
        )}
        {avisosDoCartorio.length > 0 && (
          <div className="space-y-2 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
            {avisosDoCartorio.map((aviso) => (
              <p key={aviso} className="flex items-start gap-2">
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                <span>{aviso}</span>
              </p>
            ))}
            <div className="pl-6">{verDocs}</div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Item
            ok={!a.trava}
            texto={pagar ? 'Comprovante do pagamento ao cedente' : 'Escritura de cessão assinada'}
          />
          <Button
            variant={destaque === 'anexar' ? 'default' : 'outline'}
            disabled={pending}
            onClick={() => inputArquivo.current?.click()}
          >
            <FileUp className="size-4" />
            {a.trava ? (pagar ? 'Anexar o comprovante' : 'Anexar a escritura') : 'Anexar outro'}
          </Button>
          <input
            ref={inputArquivo}
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) anexar(tipo, f);
              e.target.value = '';
            }}
          />
        </div>
        <div className="flex justify-end">
          <Button
            variant={
              !chegando && (destaque === 'enviar_pagamento' || destaque === 'finalizar')
                ? 'default'
                : 'outline'
            }
            disabled={pending || !!a.trava || chegando > 0}
            onClick={() =>
              rodar(
                () => (pagar ? finalizarOperacao(p.operacaoId) : enviarParaPagamento(p.operacaoId)),
                pagar ? 'Operação finalizada' : 'Enviado para pagamento',
              )
            }
            className="h-10 px-4 font-semibold"
          >
            {pending ? <Spinner /> : <Send className="size-4" />}
            {pagar ? 'Finalizar operação' : 'Enviar para pagamento'}
          </Button>
        </div>
      </div>
    );
  } else if (!atual && ESPERA[p.etapa]) {
    corpo = (
      <p className="text-sm text-neutral-800">
        <strong className="text-neutral-900">{p.comQuem.ehVoce ? 'Você' : p.comQuem.nome}</strong>{' '}
        {p.etapa === 'due_diligence_juridica' && !p.comAdvogado
          ? p.pedidoAberto
            ? 'vai responder ao jurídico.'
            : 'vai devolver a operação ao jurídico.'
          : ESPERA[p.etapa]}
      </p>
    );
  }

  return (
    <Card>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-neutral-900">
            <Gavel className={`size-5 ${TEXTO.operacoes}`} />
            {soPareceres ? 'Pareceres' : (TITULO[p.etapa] ?? 'Etapa')}
          </h2>
          {tem('trocar_juridico') && outrosAdvogados.length > 0 && (
            <TrocarAdvogado
              operacaoId={p.operacaoId}
              opcoes={outrosAdvogados}
              comEstagiario={!p.comAdvogado}
            />
          )}
        </div>

        {p.resumo && <ResumoInvestimento blocos={p.resumo.blocos} />}

        {corpo}

        {p.pareceres.length > 0 && (
          <div className="space-y-3 border-t border-neutral-100 pt-5">
            {!soPareceres && (
              <div className="text-xs font-semibold tracking-wide text-neutral-500 uppercase">
                Pareceres
              </div>
            )}
            {p.pareceres.map((x) => (
              <div key={x.id} className="rounded-lg border border-neutral-200 p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      x.decisao === 'aprovado'
                        ? 'bg-green-50 text-green-700'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {ROTULO_PARECER[x.tipo][x.decisao]}
                  </span>
                  <span className="text-xs text-neutral-500">
                    {x.autor ?? '—'} ·{' '}
                    {new Date(x.created_at).toLocaleDateString('pt-BR', {
                      timeZone: 'America/Sao_Paulo',
                    })}
                  </span>
                  {x.documento && (
                    <span className="text-xs text-neutral-500">· PDF: {x.documento.nome}</span>
                  )}
                </div>
                <p className="mt-2 whitespace-pre-wrap text-neutral-800">{x.texto}</p>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const ROTULO_PARECER: Record<ParecerView['tipo'], Record<ParecerView['decisao'], string>> = {
  juridico: { aprovado: 'Jurídico aprovou', reprovado: 'Jurídico não aprovou' },
  fiscal: { aprovado: 'Fiscal sem restrição', reprovado: 'Fiscal com restrição' },
  investimento: { aprovado: 'Compra aprovada', reprovado: 'Compra não aprovada' },
};

function Item({ ok, texto, faltam }: { ok: boolean; texto: string; faltam?: number }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      {ok ? (
        <CircleCheck className="size-4 text-green-600" />
      ) : (
        <CircleAlert className="size-4 text-amber-600" />
      )}
      <span className="text-neutral-900">{texto}</span>
      <span className={`text-xs ${ok ? 'text-green-700' : 'text-amber-700'}`}>
        {ok ? 'completo' : faltam ? (faltam === 1 ? 'falta 1' : `faltam ${faltam}`) : 'faltando'}
      </span>
    </div>
  );
}

const SITUACAO: Record<Situacao, { cls: string; rotulo: string }> = {
  ok: { cls: 'border-green-200 bg-green-50/60', rotulo: 'text-green-700' },
  atencao: { cls: 'border-amber-200 bg-amber-50/60', rotulo: 'text-amber-700' },
  falta: { cls: 'border-red-200 bg-red-50/60', rotulo: 'text-red-700' },
};
const ROTULO_SITUACAO: Record<Situacao, string> = {
  ok: 'em ordem',
  atencao: 'atenção',
  falta: 'falta',
};

/** Os quatro blocos do resumo pra análise de investimento. */
function ResumoInvestimento({ blocos }: { blocos: BlocoResumo[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {blocos.map((b) => (
        <div key={b.titulo} className={`rounded-lg border p-4 ${SITUACAO[b.situacao].cls}`}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-neutral-900">{b.titulo}</span>
            <span className={`text-xs font-medium ${SITUACAO[b.situacao].rotulo}`}>
              {ROTULO_SITUACAO[b.situacao]}
            </span>
          </div>
          <ul className="space-y-1.5 text-sm text-neutral-800">
            {b.linhas.map((l, i) => (
              <li key={i} className="whitespace-pre-wrap">
                {l}
              </li>
            ))}
          </ul>
          {b.avisos?.map((a) => (
            <p key={a} className="mt-3 text-sm font-semibold whitespace-pre-line text-amber-900">
              {a}
            </p>
          ))}
        </div>
      ))}
    </div>
  );
}
