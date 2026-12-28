'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  Inbox,
  Sparkles,
  UserPlus,
  XCircle,
  CheckCircle,
  Clock,
  AlertTriangle,
  Send,
  ListChecks,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Card } from '@/components/ui/card';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { infoRedFlag, ordenarFlagsParaExibir, temAlertaGrave } from '@/lib/djen/red-flags';
import { emQuePe, type TomSituacao } from '@/lib/prospeccao/em-que-pe';
import {
  ehVisaoIA,
  GRUPO_TEXTO,
  grupoFila,
  ordenarParaFila,
  resumoGrupos,
  type GrupoFila,
  type VisaoIA,
  type VisaoProspeccao,
} from '@/lib/prospeccao/fila';
import { faixaNota, notaProcesso, type Ordem } from '@/lib/prospeccao/nota';
import { avisoDaMeta, META_DIARIA } from '@/lib/prospeccao/distribuir';
import type { ItemIA } from '@/lib/prospeccao/listas-ia';
import { formatarTelefone } from '@/lib/contato/normalizar';
import { SITUACAO_TEXTO, type Situacao } from '@/lib/conferencia/tipos';
import { cn } from '@/lib/utils';
import { enriquecerLoteDjen } from './djen-batch-action';
import { DistribuirDialog, type DiasDistribuir, type PessoaEquipe } from './distribuir-dialog';
import { SEM_QUEM_RECEBA } from './quem-recebe';
import { VirarLeadDialog } from './virar-lead-dialog';
import { DescartarDialog } from './descartar-dialog';
import { ProcessoPainel, VENDA_CLS } from './processo-painel';
import { NOTA_CLS } from './nota-cls';
import { ArrowRight, MessageSquare, MoreHorizontal, Phone } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { caixaTitulo, devedorCurto } from '@/lib/prospeccao/devedor-curto';
import { FiltrosBarra, Paginacao, ResumoRecorte, VisoesBanco } from './filtros-barra';
import { devedorEValor } from '@/lib/triagem/devedor-e-valor';
import { DECISAO_TEXTO, ESFERA_TEXTO, type TriagemDaTela } from '@/lib/triagem/schema';
import { filtrosAtivos, lerFiltros } from '@/lib/prospeccao/filtros-banco';

type Row = {
  id: string;
  numero_processo: string;
  tribunal: string;
  ente_devedor_nome: string | null;
  valor_face: number | null;
  vencimento_ano: number | null;
  vara_origem: string | null;
  judit_status: string;
  cedente_nome_provavel: string | null;
  advogado_nome: string | null;
  advogado_oab: string | null;
  red_flags: string[];
  status: string;
  fonte_lote: string;
  lead_id: string | null;
  responsavel_id: string | null;
  qtd_rps: number;
  created_at: string;
  observacao: string | null;
  tipo_requisicao: string | null;
  natureza_credito: string | null;
  esfera: string | null;
  /** Nota 0-100 calculada no banco (nota_processo, migration 060). */
  nota: number | null;
  numero_precatorio?: string | null;
  /** O que "Conferir planilha" achou no Diário. Só vem para admin e gestão. */
  venda_situacao?: Situacao | null;
  venda_resumo?: string | null;
  venda_conferida_em?: string | null;
};

/** A linha do Banco, também usada pelo painel lateral. */
export type LinhaBanco = Row;

type Props = {
  rows: Row[];
  /** Última leitura da IA por processo; null = não mostra a análise. */
  triagens: Record<string, TriagemDaTela> | null;
  /** Telefone, valor e motivo das linhas, nas listas da IA (vazio nas outras). */
  itensIA: Record<string, ItemIA>;
  /** Não deu pra ler as listas da IA: diz isso em vez de "nenhum pronto". */
  erroIA: boolean;
  qtdProntos: number;
  ordem: Ordem;
  anoAtual: number;
  /** Quem pode receber credores (só vem pra admin e gestão). */
  equipe: PessoaEquipe[];
  /** Opções do filtro "Distribuído para": mais gente do que recebe hoje. */
  donosFiltro: { id: string; nome: string }[];
  /** id → nome, pra mostrar "Foi pro CRM · Fulana". */
  nomes: Record<string, string>;
  dias: DiasDistribuir;
  /** Opções do "+ Filtro", com a contagem do banco inteiro. */
  tribunais: { nome: string; qtd: number }[];
  devedores: { nome: string; qtd: number }[];
  filtros: {
    lote: string;
    status: string;
    q: string;
    visao: VisaoProspeccao;
    tribunal: string;
    faixa: string;
    devedor: string;
    tipo: string;
    natureza: string;
    esfera: string;
    origem: string;
    chegou: string;
  };
  role: string;
  juditOn: boolean;
  /** Abas (visões) com a contagem de cada uma. */
  visoes: { key: VisaoProspeccao; qtd: number | null }[];
  /** Total do recorte inteiro (visão + filtros), não só da página. */
  total: number;
  resumoRecorte: { comValor: number; soma: number } | null;
  pagina: number;
  porPagina: number;
};

const STATUS_LABEL: Record<string, { label: string; color: string; icon: typeof Clock }> = {
  importado: { label: 'Importado', color: 'bg-neutral-100 text-neutral-700', icon: Clock },
  // No banco o status do robô ainda se chama `enriquecido`, mas na tela é
  // "Disponível": ainda não foi pra ninguém. "Enriquecido" ficou sem sentido
  // (tudo chega do Diário com credor e advogado) e "Localizado" fica pra
  // quando entrarem os dados de contato (combinado em 07/12).
  // Cor só com significado (limpeza visual, 22/12/2026): disponível é o normal
  // (cinza), em prospecção é informação (azul-céu), foi pro CRM é concluído
  // (verde) e descartado é vermelho.
  enriquecido: { label: 'Disponível', color: 'bg-neutral-100 text-neutral-700', icon: Inbox },
  em_prospeccao: {
    label: 'Em prospecção',
    color: 'bg-sky-50 text-sky-700',
    icon: UserPlus,
  },
  lead_criado: {
    label: 'Foi pro CRM',
    color: 'bg-green-50 text-green-700',
    icon: CheckCircle,
  },
  descartado: { label: 'Descartado', color: 'bg-red-50 text-red-700', icon: XCircle },
};

const jaVendido = (r: Row) => r.venda_situacao === 'credor_vendeu';

/**
 * O que mostrar na célula do cedente quando não há nome. As três situações
 * pedem ações diferentes do broker: esperar o enriquecimento, buscar o
 * processo por outro caminho, ou ir pelo advogado.
 */
function textoSemCedente(djenStatus: string): string {
  if (djenStatus === 'not_found') return '(Sem publicação no DJEN)';
  if (djenStatus === 'ok') return '(Credor não identificado)';
  return '(Ainda sem dados do Diário)';
}

// Cabeçalho de bloco da fila: cinza nos blocos que dá pra ligar, amarelo no
// "conferir antes de ligar". O hover fixo evita a linha-título piscar como se
// fosse clicável.
const GRUPO_CLS: Record<GrupoFila, string> = {
  oficio: 'bg-neutral-50 text-neutral-900 hover:bg-neutral-50',
  outros: 'bg-neutral-50 text-neutral-900 hover:bg-neutral-50',
  conferir: 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-50',
};

function fmtBRL(v: number | null): string {
  if (v === null) return '—';
  return Number(v).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    // Com centavos: o Renato pediu a vírgula nos valores (03/12/2026).
    minimumFractionDigits: 2,
  });
}

export function ProspeccaoTable({
  rows,
  triagens,
  itensIA,
  erroIA,
  qtdProntos,
  ordem,
  anoAtual,
  equipe,
  donosFiltro,
  nomes,
  dias,
  tribunais,
  devedores,
  filtros,
  role,
  juditOn,
  visoes,
  total,
  resumoRecorte,
  pagina,
  porPagina,
}: Props) {
  const router = useRouter();
  const sp = useSearchParams();
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();
  const [dialogLead, setDialogLead] = useState<Row | null>(null);
  const [dialogDescarte, setDialogDescarte] = useState<Row | null>(null);
  // Distribuir pode vir da barra (a seleção) ou do painel (um processo só).
  const [distribuir, setDistribuir] = useState<{
    ids: string[];
    foraSemNome: number;
    foraVendidos: number;
    daSelecao: boolean;
  } | null>(null);
  // Quantos o "Marcar os N primeiros" pega. Começa na meta de um dia de uma
  // pessoa, mas nem sempre é ela (pedido do Mateo, 07/12): a gestão digita.
  // Texto e não número pra deixar apagar e redigitar sem pular pra 1.
  const [qtdMarcar, setQtdMarcar] = useState(String(META_DIARIA));
  const qtd = Math.min(Math.max(Number.parseInt(qtdMarcar, 10) || 0, 0), 500);

  const canWrite = ['admin', 'gestao', 'broker'].includes(role);
  // Broker não enriquece. A seleção de linhas só existe pra alimentar esse
  // lote e o Distribuir, e some junto.
  const canEnriquecer = role === 'admin' || role === 'gestao';
  // Distribuir pra equipe é da gestão (pedido do Renato em 03/12/2026).
  const podeDistribuir = role === 'admin' || role === 'gestao';
  const semQuemReceba = equipe.length === 0;
  const naFila = filtros.visao === 'fila';
  const naIA = ehVisaoIA(filtros.visao);
  const comTelefone = filtros.visao === 'prontos' || filtros.visao === 'sem-telefone';
  // Marcar vários pra distribuir só onde isso faz sentido. As listas de
  // consulta e "Todos" misturam o que a IA ainda não leu ou não aprovou: ali se
  // distribui um por um, com o processo aberto (decisão de 17/12/2026).
  const canSelecionar = podeDistribuir && podeMarcar(filtros.visao);
  // A nota é feita antes da leitura, só com regras; a gestão vê a decisão da IA.
  const mostraNota = !podeDistribuir;
  // Filtro em uso ou visão que já recorta: a lista vazia é "com esse filtro".
  const temFiltro =
    filtrosAtivos(lerFiltros((k) => sp.get(k))).length > 0 ||
    !['fila', 'todos'].includes(filtros.visao);

  // Na fila, as linhas vêm agrupadas (ofício → outros → conferir) mantendo a
  // ordem de valor do servidor dentro de cada bloco. Em "todos", fica como veio.
  const linhas = useMemo(() => (naFila ? ordenarParaFila(rows) : rows), [naFila, rows]);
  const resumo = useMemo(() => resumoGrupos(rows), [rows]);

  // Colunas fixas: credor e processo, devedor, valor, em que pé está, chegou.
  // A linha-título do bloco precisa cobrir a tabela inteira.
  const totalColunas = 5 + (mostraNota ? 1 : 0) + (canSelecionar ? 1 : 0);
  const valorDe = useCallback(
    (r: Row) => itensIA[r.id]?.valor ?? (r.valor_face === null ? null : Number(r.valor_face)),
    [itensIA],
  );

  const pendentesSelecionados = useMemo(
    () =>
      rows.filter((r) => selecionados.has(r.id) && r.judit_status === 'pendente').map((r) => r.id),
    [rows, selecionados],
  );

  function toggle(id: string) {
    const next = new Set(selecionados);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelecionados(next);
  }

  // Só o que ainda está no banco pode ser escolhido: o que foi pro CRM ou foi
  // descartado já tem destino.
  const escolhiveis = useMemo(
    () => linhas.filter((r) => r.status !== 'lead_criado' && r.status !== 'descartado'),
    [linhas],
  );

  function toggleTodos() {
    if (escolhiveis.length > 0 && escolhiveis.every((r) => selecionados.has(r.id))) {
      setSelecionados(new Set());
    } else {
      setSelecionados(new Set(escolhiveis.map((r) => r.id)));
    }
  }

  // "Marcar os N primeiros", na ordem da tela (em "Melhores primeiro", os N
  // melhores). Pula sem nome do credor, com alerta grave e o que o credor já
  // vendeu: esses não dão pra distribuir.
  const primeiros = useMemo(
    () =>
      escolhiveis
        .filter(
          (r) => r.cedente_nome_provavel?.trim() && !temAlertaGrave(r.red_flags) && !jaVendido(r),
        )
        .slice(0, qtd)
        .map((r) => r.id),
    [escolhiveis, qtd],
  );
  // Com os N já marcados, o mesmo botão desmarca.
  const primeirosMarcados = primeiros.length > 0 && primeiros.every((id) => selecionados.has(id));

  function marcarOuDesmarcarPrimeiros() {
    if (primeirosMarcados) {
      const next = new Set(selecionados);
      for (const id of primeiros) next.delete(id);
      setSelecionados(next);
    } else {
      setSelecionados(new Set(primeiros));
    }
  }

  // Pra distribuir: os selecionados na ordem da tela, só os com nome e que o
  // credor ainda não vendeu (o banco recusa os vendidos).
  const paraDistribuir = useMemo(
    () =>
      linhas.filter(
        (r) => selecionados.has(r.id) && r.cedente_nome_provavel?.trim() && !jaVendido(r),
      ),
    [linhas, selecionados],
  );
  const vendidosSelecionados = useMemo(
    () => linhas.filter((r) => selecionados.has(r.id) && jaVendido(r)).length,
    [linhas, selecionados],
  );
  const semNomeSelecionados = selecionados.size - paraDistribuir.length - vendidosSelecionados;

  // Soma dos marcados, com centavos, e quantos entram nela (o Diário traz
  // muito processo ainda sem valor).
  const somaSelecao = useMemo(() => {
    let soma = 0;
    let comValor = 0;
    for (const r of rows) {
      const valor = valorDe(r);
      if (!selecionados.has(r.id) || valor === null) continue;
      soma += valor;
      comValor++;
    }
    return { soma, comValor };
  }, [rows, selecionados, valorDe]);

  // Painel lateral: o processo aberto fica na URL (?p=<id>) pra o link poder
  // ser copiado. Troca via history (sem ir ao servidor): o Next sincroniza o
  // useSearchParams com replaceState.
  const painelId = sp.get('p');
  const painelIdx = painelId ? linhas.findIndex((r) => r.id === painelId) : -1;
  const painelRow = painelIdx >= 0 ? linhas[painelIdx] : null;
  const dialogoAberto = Boolean(dialogLead || dialogDescarte || distribuir);

  const abrirPainel = useCallback(
    (id: string | null) => {
      const params = new URLSearchParams(sp.toString());
      if (id) params.set('p', id);
      else params.delete('p');
      const qs = params.toString();
      window.history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname);
    },
    [sp],
  );

  // Atalhos: J/K anda entre os processos com o painel aberto; Esc fecha o
  // painel ou, sem painel, limpa a seleção. Nada disso vale digitando num campo
  // ou com um diálogo (descartar, CRM, distribuir) aberto.
  const atalhos = useRef({ painelIdx, painelRow, linhas, dialogoAberto, abrirPainel });
  useEffect(() => {
    atalhos.current = { painelIdx, painelRow, linhas, dialogoAberto, abrirPainel };
  });
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const a = atalhos.current;
      if (a.dialogoAberto) return;
      const tecla = e.key.toLowerCase();
      if (a.painelRow && (tecla === 'j' || tecla === 'k')) {
        const prox = a.linhas[a.painelIdx + (tecla === 'j' ? 1 : -1)];
        if (prox) {
          e.preventDefault();
          a.abrirPainel(prox.id);
        }
        return;
      }
      if (e.key === 'Escape') {
        if (a.painelRow) a.abrirPainel(null);
        else setSelecionados(new Set());
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function cliqueNaLinha(e: React.MouseEvent, id: string) {
    // Checkbox, botões e links da linha têm ação própria; e quem está
    // selecionando o nº do processo pra copiar não quer abrir o painel.
    if ((e.target as HTMLElement).closest('button, input, a, label, textarea, select')) return;
    if (window.getSelection()?.toString()) return;
    abrirPainel(id);
  }

  function selecionarPendentes() {
    setSelecionados(new Set(rows.filter((r) => r.judit_status === 'pendente').map((r) => r.id)));
  }

  function enriquecer() {
    if (pendentesSelecionados.length === 0) {
      toast.error('Selecione ao menos um item pendente pra enriquecer.');
      return;
    }
    startTransition(async () => {
      const res = await enriquecerLoteDjen(pendentesSelecionados);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { ok, not_found, error } = res.data;
      toast.success(
        `Enriquecimento concluído · ${ok} ok · ${not_found} não encontrado · ${error} erro`,
      );
      setSelecionados(new Set());
      router.refresh();
    });
  }

  return (
    <>
      {/* Visões, barra de filtros e resumo do recorte (redesign de 16/12/2026). */}
      <div className="mb-4 space-y-4">
        <VisoesBanco visao={filtros.visao} visoes={visoes} />
        <FiltrosBarra
          visao={filtros.visao}
          ordem={ordem}
          tribunais={tribunais}
          devedores={devedores}
          donos={donosFiltro}
          anoAtual={anoAtual}
          semNota={!mostraNota}
        />
        {filtros.visao === 'prontos' && !erroIA && <AvisoProntos prontos={qtdProntos} />}
        <ResumoRecorte total={total} resumo={resumoRecorte} ordem={ordem}>
          {canSelecionar && escolhiveis.length > 0 && (
            <>
              <div className="mx-1 h-6 w-px bg-neutral-200" />
              <label htmlFor="qtd-marcar">Marcar os</label>
              <Input
                id="qtd-marcar"
                type="number"
                inputMode="numeric"
                min={1}
                max={500}
                value={qtdMarcar}
                onChange={(e) => setQtdMarcar(e.target.value)}
                className="h-9 w-16 text-center tabular-nums"
              />
              <Button
                variant="outline"
                onClick={marcarOuDesmarcarPrimeiros}
                disabled={primeiros.length === 0}
                // Marca nesta página: com mais que a página, aumente "por página".
                title="Os primeiros desta página com nome do credor, sem alerta grave e sem venda do credor"
              >
                <ListChecks className="size-4" />
                {primeirosMarcados
                  ? `Desmarcar os ${primeiros.length}`
                  : `${ordem === 'melhores' ? 'melhores' : 'primeiros'}${primeiros.length < qtd ? ` (${primeiros.length})` : ''}`}
              </Button>
            </>
          )}
        </ResumoRecorte>
      </div>

      {/* Barra escura fixa no rodapé enquanto houver seleção (maquete
          banco-1): com 200 linhas, a barra no topo sumia ao rolar. */}
      {canSelecionar && selecionados.size > 0 && (
        <div className="fixed inset-x-0 bottom-5 z-30 flex justify-center px-4">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-[#0b0b0c] px-3 py-2.5 text-sm text-white shadow-2xl">
            <span className="flex items-center gap-2 pl-1">
              <span className="rounded-md bg-white px-1.5 text-sm font-semibold text-neutral-900 tabular-nums">
                {selecionados.size}
              </span>
              selecionado{selecionados.size === 1 ? '' : 's'}
            </span>
            <span className="h-6 w-px bg-white/15" />
            {somaSelecao.comValor > 0 ? (
              <span className="leading-tight">
                <span className="block font-semibold tabular-nums">{fmtBRL(somaSelecao.soma)}</span>
                <span className="block text-xs text-white">
                  em {somaSelecao.comValor} com valor
                </span>
              </span>
            ) : (
              <span className="text-sm text-white">sem valor ainda</span>
            )}
            {podeDistribuir && semNomeSelecionados > 0 && (
              <span className="flex items-center gap-1.5 rounded-md border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-sm text-amber-300">
                <AlertTriangle className="size-4" />
                {semNomeSelecionados} sem nome {semNomeSelecionados === 1 ? 'fica' : 'ficam'} de
                fora
              </span>
            )}
            {podeDistribuir && vendidosSelecionados > 0 && (
              <span className="flex items-center gap-1.5 rounded-md border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-sm text-amber-300">
                <AlertTriangle className="size-4" />
                {vendidosSelecionados} que o credor já vendeu{' '}
                {vendidosSelecionados === 1 ? 'fica' : 'ficam'} de fora
              </span>
            )}
            {podeDistribuir && semQuemReceba && (
              <span className="flex items-center gap-1.5 rounded-md border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-sm text-amber-300">
                <AlertTriangle className="size-4" />
                {SEM_QUEM_RECEBA}
              </span>
            )}
            {/* "Buscar contato" (consulta paga de telefone) entra aqui, antes do
                Distribuir, quando a etapa de contato chegar. */}
            {podeDistribuir && (
              <Button
                size="sm"
                onClick={() =>
                  setDistribuir({
                    ids: paraDistribuir.map((r) => r.id),
                    foraSemNome: semNomeSelecionados,
                    foraVendidos: vendidosSelecionados,
                    daSelecao: true,
                  })
                }
                disabled={paraDistribuir.length === 0 || semQuemReceba}
                className="h-9 bg-white px-3 text-neutral-900 hover:bg-neutral-100"
              >
                <Send className="size-3.5" />
                Distribuir {paraDistribuir.length}
                <span className="font-normal text-neutral-500">
                  para {dias.proximoRotulo.toLowerCase()}
                </span>
                <ArrowRight className="size-3.5" />
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Mais ações"
                className="flex size-9 items-center justify-center rounded-lg text-white hover:bg-white/10"
              >
                {pending ? <Spinner size={3} /> : <MoreHorizontal className="size-4" />}
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="end" className="min-w-56">
                {/* Enriquecer pelo Diário só serve pra quem ainda está pendente
                    (hoje o robô já chega com tudo). */}
                {canEnriquecer && juditOn && pendentesSelecionados.length > 0 && (
                  <DropdownMenuItem onClick={enriquecer} disabled={pending}>
                    <Sparkles className="size-3.5" />
                    Enriquecer com DJEN ({pendentesSelecionados.length})
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => setSelecionados(new Set())}>
                  <XCircle className="size-3.5" />
                  Limpar seleção
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <button
              type="button"
              onClick={() => setSelecionados(new Set())}
              title="Limpar seleção (Esc)"
              className="flex h-9 items-center gap-1 rounded-lg border border-white/20 px-2.5 text-sm text-white hover:bg-white/10"
            >
              <X className="size-4" />
              Limpar
            </button>
          </div>
        </div>
      )}

      {rows.length === 0 ? (
        <Card className="items-center gap-3 p-10 text-center text-base text-neutral-800">
          <Inbox className="size-8 text-neutral-400" aria-hidden />
          {naIA && erroIA ? (
            <span className="text-red-700">
              Não consegui ler as listas da IA agora. Atualize a página em um minuto.
            </span>
          ) : ehVisaoIA(filtros.visao) &&
            filtrosAtivos(lerFiltros((k) => sp.get(k))).length === 0 ? (
            VAZIO_IA[filtros.visao]
          ) : temFiltro ? (
            'Nenhum processo com esse filtro.'
          ) : naFila ? (
            // Broker abre na fila sem ter escolhido filtro nenhum: "com esse
            // filtro" fazia parecer que ele tinha filtrado algo.
            'A fila está vazia.'
          ) : (
            'Nenhum processo no banco ainda. Use “Trazer processos”, no topo.'
          )}
        </Card>
      ) : (
        <Card className={cn('overflow-hidden p-0', selecionados.size > 0 && 'mb-24')}>
          <div className="overflow-x-auto">
            {/* Uma linha por processo (redesign 16/12): advogado e observação
                saíram da linha e foram pro painel que abre no clique. */}
            <Table>
              <TableHeader>
                <TableRow className="text-xs">
                  {canSelecionar && (
                    <TableHead className="w-10 pl-4">
                      <input
                        type="checkbox"
                        aria-label="Marcar todos"
                        checked={
                          escolhiveis.length > 0 && escolhiveis.every((r) => selecionados.has(r.id))
                        }
                        onChange={toggleTodos}
                        className="size-4"
                      />
                    </TableHead>
                  )}
                  {mostraNota && <TableHead className="w-14">Nota</TableHead>}
                  <TableHead>Credor e processo</TableHead>
                  {comTelefone && <TableHead>Telefone</TableHead>}
                  <TableHead>{naIA ? 'Quem deve' : 'Devedor'}</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead>{naIA ? 'Por quê' : 'Em que pé está'}</TableHead>
                  <TableHead className="w-20 pr-4">{naIA ? 'Lido em' : 'Chegou'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {linhas.map((r, i) => {
                  const s = STATUS_LABEL[r.status];
                  const isTerminal = r.status === 'lead_criado' || r.status === 'descartado';
                  const flags = ordenarFlagsParaExibir(r.red_flags);
                  const cedente = r.cedente_nome_provavel?.trim();
                  // Depois da leitura vale o devedor que ela achou no processo: o do
                  // cadastro sai só do texto do Diário e às vezes é outro.
                  const lidaAqui = triagens?.[r.id]?.resultado;
                  const nomeDevedor = devedorEValor(r, lidaAqui).devedor;
                  const devedor = devedorCurto(nomeDevedor);
                  const esfera = (lidaAqui && ESFERA_TEXTO[lidaAqui.esfera]) || r.esfera;
                  const subDevedor = [esfera, r.natureza_credito].filter(Boolean).join(' · ');
                  const grupo = naFila ? grupoFila(r) : null;
                  const abreGrupo =
                    grupo !== null && (i === 0 || grupoFila(linhas[i - 1]) !== grupo);
                  const aberto = r.id === painelId;
                  const item = itensIA[r.id];
                  const lida = triagens?.[r.id];
                  const duasEtiquetas =
                    [
                      lida && !item,
                      podeDistribuir && r.venda_situacao,
                      s && r.status !== 'enriquecido',
                    ].filter(Boolean).length > 1;
                  const valor = valorDe(r);
                  return (
                    <Fragment key={r.id}>
                      {grupo !== null && abreGrupo && (
                        <TableRow className={GRUPO_CLS[grupo]}>
                          <TableCell colSpan={totalColunas} className="px-4 py-3 whitespace-normal">
                            <div className="flex items-center gap-1.5 text-sm font-semibold">
                              {grupo === 'conferir' && (
                                <AlertTriangle className="size-4 shrink-0" />
                              )}
                              <span>
                                {GRUPO_TEXTO[grupo].titulo} · {resumo[grupo].qtd}{' '}
                                {resumo[grupo].qtd === 1 ? 'processo' : 'processos'} ·{' '}
                                {fmtBRL(resumo[grupo].soma)}
                              </span>
                            </div>
                            <div
                              className={`mt-0.5 text-sm ${grupo === 'conferir' ? 'text-amber-800' : 'text-neutral-700'}`}
                            >
                              {GRUPO_TEXTO[grupo].subtitulo}
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                      <TableRow
                        onClick={(e) => cliqueNaLinha(e, r.id)}
                        aria-selected={aberto}
                        className={cn(
                          'h-14 cursor-pointer',
                          isTerminal && 'opacity-60',
                          selecionados.has(r.id) && 'bg-neutral-50',
                          aberto && 'bg-sky-50 shadow-[inset_3px_0_0_#2f5fe3] hover:bg-sky-50',
                        )}
                      >
                        {canSelecionar && (
                          <TableCell className="pl-4">
                            <input
                              type="checkbox"
                              aria-label={`Marcar ${r.numero_processo}`}
                              checked={selecionados.has(r.id)}
                              onChange={() => toggle(r.id)}
                              disabled={isTerminal}
                              className="size-4 disabled:opacity-30"
                            />
                          </TableCell>
                        )}
                        {mostraNota && (
                          <TableCell>
                            <NotaCelula row={r} anoAtual={anoAtual} />
                          </TableCell>
                        )}
                        <TableCell className="max-w-[340px] min-w-[240px]">
                          {/* Com duas etiquetas, elas descem: o nome não pode sumir. */}
                          <div
                            className={`flex min-w-0 items-center gap-x-2 gap-y-1 ${duasEtiquetas ? 'flex-wrap' : ''}`}
                          >
                            {cedente ? (
                              <span
                                className="max-w-full truncate font-medium text-neutral-900"
                                title={cedente}
                              >
                                {caixaTitulo(cedente)}
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 truncate text-sm text-amber-700 italic">
                                <AlertTriangle className="size-3.5 shrink-0" />
                                {textoSemCedente(r.judit_status)}
                              </span>
                            )}
                            {/* Nas listas da IA a aba já diz a decisão. */}
                            {lida && !item && (
                              <span
                                title={lida.resultado.motivo_em_uma_frase}
                                className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${DECISAO_TEXTO[lida.decisao].cls}`}
                              >
                                <Sparkles className="size-3" />
                                {DECISAO_TEXTO[lida.decisao].rotulo}
                              </span>
                            )}
                            {podeDistribuir && r.venda_situacao && (
                              <span
                                title={r.venda_resumo ?? undefined}
                                className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${VENDA_CLS[r.venda_situacao]}`}
                              >
                                {SITUACAO_TEXTO[r.venda_situacao].rotulo}
                              </span>
                            )}
                            {/* Situação só quando foge do normal ("Disponível"). */}
                            {s && r.status !== 'enriquecido' && (
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${s.color}`}
                              >
                                {s.label}
                                {r.status === 'lead_criado' &&
                                  r.responsavel_id &&
                                  nomes[r.responsavel_id] &&
                                  ` · ${nomes[r.responsavel_id]}`}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-xs text-neutral-500">
                            <span className="font-mono text-xs">{r.numero_processo}</span>
                            <span>{r.tribunal}</span>
                            {r.observacao?.trim() && (
                              <span
                                className="flex items-center gap-0.5"
                                title={r.observacao}
                                aria-label="1 observação"
                              >
                                <MessageSquare className="size-3" />1
                              </span>
                            )}
                          </div>
                        </TableCell>
                        {comTelefone && (
                          <TableCell className="min-w-36 whitespace-normal">
                            <TelefoneCelula item={item} />
                          </TableCell>
                        )}
                        <TableCell className="max-w-48 min-w-32">
                          <div
                            className="truncate text-neutral-900"
                            title={nomeDevedor ?? undefined}
                          >
                            {devedor || <span className="text-neutral-400">—</span>}
                          </div>
                          {subDevedor && (
                            <div className="mt-0.5 truncate text-xs text-neutral-500">
                              {subDevedor}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {valor !== null ? (
                            <>
                              <div className="font-semibold text-neutral-900">{fmtBRL(valor)}</div>
                              {item?.valorDoTexto && (
                                <div className="text-xs text-neutral-500">citado no processo</div>
                              )}
                            </>
                          ) : (
                            <>
                              <div className="text-neutral-500">—</div>
                              <div className="text-xs text-neutral-500">sem valor ainda</div>
                            </>
                          )}
                          {r.qtd_rps > 1 && (
                            <div
                              className="text-xs text-neutral-500"
                              title="Soma de múltiplos RPs (juros/honorários/principal) do mesmo processo"
                            >
                              {r.qtd_rps} RPs somados
                            </div>
                          )}
                        </TableCell>
                        <TableCell
                          className={cn(
                            'min-w-52',
                            item ? 'max-w-md min-w-72 py-3 whitespace-normal' : 'max-w-72',
                          )}
                        >
                          {item ? (
                            <p
                              className="line-clamp-3 text-sm text-neutral-800"
                              title={item.trava ?? lida?.resultado.motivo_em_uma_frase}
                            >
                              {item.trava ?? lida?.resultado.motivo_em_uma_frase}
                            </p>
                          ) : (
                            <SituacaoCelula
                              flags={flags}
                              djenStatus={r.judit_status}
                              tipo={r.tipo_requisicao}
                              ano={r.vencimento_ano}
                            />
                          )}
                        </TableCell>
                        <TableCell className="pr-4">
                          <ChegouCelula iso={item?.lidoEm ?? r.created_at} />
                        </TableCell>
                      </TableRow>
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      {/* Paginação no servidor (antes a lista cortava em 200 sem avisar). */}
      {total > 0 && (
        <div className="mt-4">
          <Paginacao total={total} pagina={pagina} porPagina={porPagina} naPagina={rows.length} />
        </div>
      )}

      {canEnriquecer &&
        canSelecionar &&
        rows.length > 0 &&
        rows.some((r) => r.judit_status === 'pendente') &&
        juditOn && (
          <div className="mt-3 flex justify-end">
            <Button size="sm" variant="ghost" onClick={selecionarPendentes}>
              Selecionar todos os pendentes (
              {rows.filter((r) => r.judit_status === 'pendente').length})
            </Button>
          </div>
        )}

      {dialogLead && (
        <VirarLeadDialog
          row={dialogLead}
          onClose={() => setDialogLead(null)}
          onSuccess={() => {
            setDialogLead(null);
            router.refresh();
          }}
        />
      )}
      {distribuir && (
        <DistribuirDialog
          ids={distribuir.ids}
          foraSemNome={distribuir.foraSemNome}
          foraVendidos={distribuir.foraVendidos}
          equipe={equipe}
          dias={dias}
          onClose={() => setDistribuir(null)}
          onSuccess={() => {
            if (distribuir.daSelecao) setSelecionados(new Set());
            setDistribuir(null);
            router.refresh();
          }}
        />
      )}
      {dialogDescarte && (
        <DescartarDialog
          row={dialogDescarte}
          onClose={() => setDialogDescarte(null)}
          onSuccess={() => {
            setDialogDescarte(null);
            router.refresh();
          }}
        />
      )}
      {painelRow && (
        <ProcessoPainel
          row={painelRow}
          triagens={triagens}
          mostraNota={mostraNota}
          posicao={painelIdx + 1}
          total={linhas.length}
          anoAtual={anoAtual}
          situacao={STATUS_LABEL[painelRow.status]}
          responsavelNome={
            painelRow.status === 'lead_criado' && painelRow.responsavel_id
              ? (nomes[painelRow.responsavel_id] ?? null)
              : null
          }
          podeEditar={canWrite}
          podeDistribuir={podeDistribuir}
          semQuemReceba={semQuemReceba}
          travado={dialogoAberto}
          onFechar={() => abrirPainel(null)}
          onAnterior={() => {
            const ant = linhas[painelIdx - 1];
            if (ant) abrirPainel(ant.id);
          }}
          onProxima={() => {
            const prox = linhas[painelIdx + 1];
            if (prox) abrirPainel(prox.id);
          }}
          onDescartar={() => setDialogDescarte(painelRow)}
          onMandarCRM={() => setDialogLead(painelRow)}
          onDistribuir={() =>
            setDistribuir({
              ids: [painelRow.id],
              foraSemNome: 0,
              foraVendidos: 0,
              daSelecao: false,
            })
          }
        />
      )}
    </>
  );
}

/** As listas de consulta da IA não servem pra marcar vários e distribuir. */
const podeMarcar = (v: VisaoProspeccao) =>
  v === 'prontos' || !(ehVisaoIA(v) || v === 'todos' || v === 'distribuidos');

// A frase embaixo das abas já diz o que é cada lista: aqui só o "vazio".
const VAZIO_IA: Record<VisaoIA, string> = {
  prontos: 'Nenhum processo pronto agora.',
  'sem-telefone': 'Nenhum processo bom esperando telefone.',
  'ia-conferir': 'Nenhum processo com dúvida.',
  acompanhar: 'Nenhum processo ainda cedo.',
  'nao-serve': 'Nenhum processo recusado pela IA.',
};

/**
 * Quanto falta pra encher a primeira pasta. Quando já dá pra encher (o normal),
 * não aparece nada: a contagem está na aba e as vagas, no topo.
 */
function AvisoProntos({ prontos }: { prontos: number }) {
  const { texto, falta } = avisoDaMeta(prontos);
  if (!falta) return null;
  return (
    <p className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <AlertTriangle className="size-4 shrink-0" />
      <span>
        <b className="font-semibold">
          {prontos} {prontos === 1 ? 'pronto' : 'prontos'}.
        </b>{' '}
        {texto}
      </span>
    </p>
  );
}

function TelefoneCelula({ item }: { item: ItemIA | undefined }) {
  if (!item?.telefone)
    return <span className="text-sm text-neutral-700">{item?.faltaTelefone ?? '—'}</span>;
  return (
    <div>
      <div className="flex items-center gap-1.5 font-medium whitespace-nowrap text-neutral-900 tabular-nums">
        <Phone className="size-3.5 text-neutral-400" />
        {formatarTelefone(item.telefone)}
      </div>
      {item.whatsapp && <div className="mt-0.5 pl-5 text-xs text-green-700">WhatsApp</div>}
    </div>
  );
}

/**
 * A nota (0-100) que ordena "Melhores primeiro". O número vem do banco
 * (nota_processo); passando o mouse, os motivos em português simples
 * (lib/prospeccao/nota.ts).
 */
function NotaCelula({ row, anoAtual }: { row: Row; anoAtual: number }) {
  const n = notaProcesso(row, anoAtual);
  const nota = row.nota ?? n.nota;
  return (
    <TooltipProvider delay={150}>
      <Tooltip>
        <TooltipTrigger
          render={
            <span
              className={cn(
                'inline-flex h-7 min-w-9 cursor-help items-center justify-center rounded-lg px-1.5 text-sm font-bold tabular-nums',
                NOTA_CLS[faixaNota(nota, n.bloqueado)],
              )}
            />
          }
        >
          {n.bloqueado ? <AlertTriangle className="size-3.5" /> : nota}
        </TooltipTrigger>
        <TooltipContent side="right" className="max-w-64 flex-col items-stretch">
          <div className="mb-1 font-semibold">
            {n.bloqueado ? 'Fica no fim da lista' : `Nota ${nota} de 100`}
          </div>
          {n.sinais.length === 0 ? (
            <div className="opacity-80">Nenhum sinal bom ainda: sem nome, ofício ou devedor.</div>
          ) : (
            <ul className="space-y-0.5">
              {n.sinais.map((s) => (
                <li key={s.texto} className="flex justify-between gap-3">
                  <span>{s.texto}</span>
                  {s.pontos !== 0 && (
                    <span className="font-semibold tabular-nums">
                      {s.pontos > 0 ? `+${s.pontos}` : `−${-s.pontos}`}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

const TOM_CLS: Record<TomSituacao, string> = {
  bom: 'text-green-700',
  atencao: 'text-amber-700',
  ruim: 'text-red-700',
  neutro: 'text-neutral-600',
};

const TOM_PONTO: Record<TomSituacao, string> = {
  bom: 'bg-green-600',
  atencao: 'bg-amber-500',
  ruim: 'bg-red-600',
  neutro: 'bg-neutral-300',
};

/**
 * "Em que pé está": a frase em português simples no lugar dos selos de código
 * (pedido do Renato em 03/12/2026). Passando o mouse, o detalhe de cada alerta
 * que o Diário mostrou, pra quem quiser conferir.
 */
function SituacaoCelula({
  flags,
  djenStatus,
  tipo,
  ano,
}: {
  flags: string[];
  djenStatus: string;
  tipo: string | null;
  ano: number | null;
}) {
  const s = emQuePe({ red_flags: flags, judit_status: djenStatus, tipo_requisicao: tipo });
  const detalhes = flags.map((f) => infoRedFlag(f).descricaoHumana);
  // Duas linhas no máximo (linha densa): a frase principal e, embaixo, o
  // segundo alerta ou o ano da LOA. O resto fica no tooltip e no painel.
  const segunda = s.outras[0] ?? (ano ? `LOA ${ano}` : null);
  const corpo = (
    <div className="min-w-0 text-left">
      <div className={`flex items-center gap-1.5 text-sm ${TOM_CLS[s.tom]}`}>
        <span className={`size-1.5 shrink-0 rounded-full ${TOM_PONTO[s.tom]}`} />
        <span className="truncate">{s.frase}</span>
      </div>
      {segunda && <div className="mt-0.5 truncate pl-3 text-sm text-neutral-700">{segunda}</div>}
    </div>
  );
  if (detalhes.length === 0) return corpo;
  return (
    <TooltipProvider delay={200}>
      <Tooltip>
        <TooltipTrigger render={<div className="cursor-help" />}>{corpo}</TooltipTrigger>
        <TooltipContent className="max-w-sm">
          <ul className="list-disc space-y-1 pl-4">
            {detalhes.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

// Fuso fixo: a tabela é renderizada no servidor (UTC) e no navegador; sem
// isso, das 21h à meia-noite o "Hoje" de um não batia com o do outro.
const DIA_BR = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Maceio',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** "Chegou": Hoje (com ponto, pra saltar aos olhos) ou DD/MM. */
function ChegouCelula({ iso }: { iso: string }) {
  const dia = DIA_BR.format(new Date(iso));
  if (dia === DIA_BR.format(new Date()))
    return (
      <span className="flex items-center gap-1.5 text-sm font-medium text-neutral-900">
        <span className="size-1.5 rounded-full bg-neutral-900" />
        Hoje
      </span>
    );
  return <span className="text-sm text-neutral-500 tabular-nums">{dia.slice(0, 5)}</span>;
}
