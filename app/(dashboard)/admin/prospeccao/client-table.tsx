'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  Inbox,
  Search,
  Sparkles,
  UserPlus,
  XCircle,
  CheckCircle,
  Clock,
  AlertTriangle,
  Filter,
  Send,
  ListChecks,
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
import { emQuePe, FAIXAS_VALOR, type TomSituacao } from '@/lib/prospeccao/em-que-pe';
import {
  GRUPO_TEXTO,
  grupoFila,
  ordenarParaFila,
  resumoGrupos,
  type GrupoFila,
  type VisaoProspeccao,
} from '@/lib/prospeccao/fila';
import { faixaNota, notaProcesso, ORDENS, type Ordem } from '@/lib/prospeccao/nota';
import { META_DIARIA } from '@/lib/prospeccao/distribuir';
import { cn } from '@/lib/utils';
import { enriquecerLoteDjen } from './djen-batch-action';
import { DistribuirDialog, type DiasDistribuir, type PessoaEquipe } from './distribuir-dialog';
import { VirarLeadDialog } from './virar-lead-dialog';
import { DescartarDialog } from './descartar-dialog';
import { ProcessoPainel } from './processo-painel';
import { NOTA_CLS } from './nota-cls';
import { ArrowRight, MessageSquare, MoreHorizontal } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { caixaTitulo, devedorCurto } from '@/lib/prospeccao/devedor-curto';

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
};

/** A linha do Banco, também usada pelo painel lateral. */
export type LinhaBanco = Row;

type Props = {
  rows: Row[];
  ordem: Ordem;
  anoAtual: number;
  /** Quem pode receber credores (só vem pra admin e gestão). */
  equipe: PessoaEquipe[];
  /** id → nome, pra mostrar "Foi pro CRM · Fulana". */
  nomes: Record<string, string>;
  dias: DiasDistribuir;
  tribunais: string[];
  devedores: string[];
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
};

/** Tipo de ativo (pedido do Renato, 15/12): os valores são os do banco. */
const FILTROS_ATIVO = [
  { chave: 'tipo', rotulo: 'Tipo', opcoes: ['Precatório', 'RPV'] },
  { chave: 'natureza', rotulo: 'Natureza', opcoes: ['Alimentar', 'Comum'] },
  { chave: 'esfera', rotulo: 'Esfera', opcoes: ['Federal', 'Estadual', 'Municipal'] },
] as const;

const STATUS_LABEL: Record<string, { label: string; color: string; icon: typeof Clock }> = {
  importado: { label: 'Importado', color: 'bg-neutral-100 text-neutral-700', icon: Clock },
  // No banco o status do robô ainda se chama `enriquecido`, mas na tela é
  // "Disponível": ainda não foi pra ninguém. "Enriquecido" ficou sem sentido
  // (tudo chega do Diário com credor e advogado) e "Localizado" fica pra
  // quando entrarem os dados de contato (combinado em 07/12).
  enriquecido: { label: 'Disponível', color: 'bg-blue-100 text-blue-700', icon: Inbox },
  em_prospeccao: {
    label: 'Em prospecção',
    color: 'bg-purple-100 text-purple-700',
    icon: UserPlus,
  },
  lead_criado: {
    label: 'Foi pro CRM',
    color: 'bg-green-100 text-green-700',
    icon: CheckCircle,
  },
  descartado: { label: 'Descartado', color: 'bg-red-100 text-red-700', icon: XCircle },
};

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
  ordem,
  anoAtual,
  equipe,
  nomes,
  dias,
  tribunais,
  devedores,
  filtros,
  role,
  juditOn,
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
    daSelecao: boolean;
  } | null>(null);
  // Quantos o "Marcar os N primeiros" pega. Começa na meta de um dia de uma
  // pessoa, mas nem sempre é ela (pedido do Mateo, 07/12): a gestão digita.
  // Texto e não número pra deixar apagar e redigitar sem pular pra 1.
  const [qtdMarcar, setQtdMarcar] = useState(String(META_DIARIA));
  const qtd = Math.min(Math.max(Number.parseInt(qtdMarcar, 10) || 0, 0), 500);

  const canImport = role === 'admin' || role === 'gestao';
  const canWrite = ['admin', 'gestao', 'broker'].includes(role);
  // A action de enriquecer também aceita o jurídico, mas no Banco ele só lê
  // (combinado em 07/12: o Robson consulta, não gasta consulta da Judit por
  // aqui). Broker também não enriquece. A seleção de linhas só existe pra
  // alimentar esse lote e o Distribuir, e some junto.
  const canEnriquecer = role === 'admin' || role === 'gestao';
  // Distribuir pra equipe é da gestão (pedido do Renato em 03/12/2026).
  const podeDistribuir = role === 'admin' || role === 'gestao';
  const canSelecionar = canEnriquecer || podeDistribuir;

  const naFila = filtros.visao === 'fila';
  const temFiltro = Boolean(
    filtros.lote ||
    filtros.status ||
    filtros.q ||
    filtros.tribunal ||
    filtros.faixa ||
    filtros.devedor ||
    filtros.tipo ||
    filtros.natureza ||
    filtros.esfera ||
    filtros.origem ||
    filtros.chegou,
  );

  // Na fila, as linhas vêm agrupadas (ofício → outros → conferir) mantendo a
  // ordem de valor do servidor dentro de cada bloco. Em "todos", fica como veio.
  const linhas = useMemo(() => (naFila ? ordenarParaFila(rows) : rows), [naFila, rows]);
  const resumo = useMemo(() => resumoGrupos(rows), [rows]);

  // Colunas fixas: nota, credor e processo, devedor, valor, em que pé está,
  // chegou. A linha-título do bloco precisa cobrir a tabela inteira.
  const totalColunas = 6 + (canSelecionar ? 1 : 0);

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
  // melhores). Pula sem nome do credor e com alerta grave: esses não dão pra
  // distribuir.
  const primeiros = useMemo(
    () =>
      escolhiveis
        .filter((r) => r.cedente_nome_provavel?.trim() && !temAlertaGrave(r.red_flags))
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

  // Pra distribuir: os selecionados na ordem da tela, só os com nome.
  const paraDistribuir = useMemo(
    () => linhas.filter((r) => selecionados.has(r.id) && r.cedente_nome_provavel?.trim()),
    [linhas, selecionados],
  );
  const semNomeSelecionados = selecionados.size - paraDistribuir.length;

  // Soma dos marcados, com centavos, e quantos entram nela (o Diário traz
  // muito processo ainda sem valor).
  const somaSelecao = useMemo(() => {
    let soma = 0;
    let comValor = 0;
    for (const r of rows) {
      if (!selecionados.has(r.id) || r.valor_face === null) continue;
      soma += Number(r.valor_face);
      comValor++;
    }
    return { soma, comValor };
  }, [rows, selecionados]);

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

  function updateFiltro(key: string, value: string) {
    const params = new URLSearchParams(sp.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    router.push(`/admin/prospeccao?${params.toString()}`);
  }

  return (
    <>
      {/* Barra de filtros */}
      <Card className="mb-4 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-neutral-600">Ordem</label>
            <select
              value={ordem}
              // "melhores" é o padrão: some da URL pra o link ficar limpo.
              onChange={(e) =>
                updateFiltro('ordem', e.target.value === 'melhores' ? '' : e.target.value)
              }
              className="h-9 rounded-md border border-neutral-200 bg-white px-3 text-sm font-medium outline-none focus:border-neutral-900"
            >
              {ORDENS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-neutral-600">Nº Processo</label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-neutral-400" />
              <Input
                defaultValue={filtros.q}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  const bruto = (e.target as HTMLInputElement).value;
                  // O servidor ignora busca com menos de 3 dígitos. Antes o Enter
                  // simplesmente não fazia nada e o campo parecia quebrado.
                  const digitos = bruto.replace(/\D/g, '');
                  if (bruto.trim() && digitos.length < 3) {
                    toast.error('Digite ao menos 3 dígitos do número do processo.');
                    return;
                  }
                  updateFiltro('q', bruto);
                }}
                placeholder="Buscar (ao menos 3 dígitos)"
                className="h-9 w-56 pl-8 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-neutral-600">Tribunal</label>
            <select
              value={filtros.tribunal}
              onChange={(e) => updateFiltro('tribunal', e.target.value)}
              className="h-9 max-w-56 rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900"
            >
              <option value="">Todos</option>
              {tribunais.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-neutral-600">Valor</label>
            <select
              value={filtros.faixa}
              onChange={(e) => updateFiltro('faixa', e.target.value)}
              className="h-9 max-w-56 rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900"
            >
              <option value="">Qualquer valor</option>
              {FAIXAS_VALOR.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-neutral-600">Devedor</label>
            <select
              value={filtros.devedor}
              onChange={(e) => updateFiltro('devedor', e.target.value)}
              className="h-9 max-w-56 rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900"
            >
              <option value="">Todos</option>
              {devedores.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          {FILTROS_ATIVO.map((f) => (
            <div key={f.chave} className="flex flex-col gap-1">
              <label className="text-xs font-medium text-neutral-600">{f.rotulo}</label>
              <select
                value={filtros[f.chave]}
                onChange={(e) => updateFiltro(f.chave, e.target.value)}
                className="h-9 rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900"
              >
                <option value="">Todos</option>
                {f.opcoes.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
                <option value="sem">Não identificado</option>
              </select>
            </div>
          ))}

          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-neutral-600">Visão</label>
            <select
              value={filtros.visao}
              onChange={(e) => {
                const params = new URLSearchParams(sp.toString());
                params.set('visao', e.target.value);
                // A fila tira quem virou lead ou foi descartado. Vindo de
                // "todos" com um desses status no filtro, a tabela abria vazia
                // e o select de status ficava preso numa opção desativada.
                const status = params.get('status');
                if (
                  e.target.value === 'fila' &&
                  (status === 'lead_criado' || status === 'descartado')
                )
                  params.delete('status');
                router.push(`/admin/prospeccao?${params.toString()}`);
              }}
              className="h-9 rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900"
            >
              <option value="fila">Fila do broker</option>
              <option value="todos">Todos os processos</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-neutral-600">Origem</label>
            <select
              value={filtros.origem}
              onChange={(e) => updateFiltro('origem', e.target.value)}
              className="h-9 rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900"
            >
              <option value="">Todas</option>
              <option value="diario">Diário (robô)</option>
              <option value="planilha">Planilha</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-neutral-600">Chegaram</label>
            <select
              value={filtros.chegou}
              onChange={(e) => updateFiltro('chegou', e.target.value)}
              className="h-9 rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900"
            >
              <option value="">Quando for</option>
              <option value="hoje">Hoje</option>
              <option value="ontem">Ontem</option>
              <option value="semana">Nos últimos 7 dias</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-neutral-600">Situação</label>
            <select
              value={filtros.status}
              onChange={(e) => updateFiltro('status', e.target.value)}
              className="h-9 rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900"
            >
              <option value="">Todos</option>
              <option value="importado">Importado</option>
              <option value="enriquecido">Disponível</option>
              <option value="em_prospeccao">Em prospecção</option>
              {/* A fila já tira quem virou lead ou foi descartado; escolher um
                  desses status nela só devolveria a tabela vazia. */}
              <option value="lead_criado" disabled={naFila}>
                Foi pro CRM
              </option>
              <option value="descartado" disabled={naFila}>
                Descartado
              </option>
            </select>
          </div>

          <div className="ml-auto flex items-center gap-3 text-sm text-neutral-600">
            <span className="flex items-center gap-2">
              <Filter className="size-4" />
              {rows.length} resultado{rows.length === 1 ? '' : 's'}
            </span>
            {podeDistribuir && escolhiveis.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="qtd-marcar" className="text-xs font-medium text-neutral-600">
                  Quantos
                </label>
                <Input
                  id="qtd-marcar"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={500}
                  value={qtdMarcar}
                  onChange={(e) => setQtdMarcar(e.target.value)}
                  className="h-9 w-20 tabular-nums"
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="h-9"
                  onClick={marcarOuDesmarcarPrimeiros}
                  disabled={primeiros.length === 0}
                  title="Os primeiros da lista com nome do credor e sem alerta grave"
                >
                  <ListChecks className="size-3.5" />
                  {primeirosMarcados
                    ? `Desmarcar os ${primeiros.length}`
                    : `Marcar os ${primeiros.length} primeiros`}
                </Button>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Barra escura fixa no rodapé enquanto houver seleção (maquete
          banco-1): com 200 linhas, a barra no topo sumia ao rolar. */}
      {canSelecionar && selecionados.size > 0 && (
        <div className="fixed inset-x-0 bottom-5 z-30 flex justify-center px-4">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-[#0b0b0c] px-3 py-2.5 text-sm text-white shadow-2xl">
            <span className="flex items-center gap-2 pl-1">
              <span className="rounded-md bg-white px-1.5 text-[13px] font-semibold text-neutral-900 tabular-nums">
                {selecionados.size}
              </span>
              selecionado{selecionados.size === 1 ? '' : 's'}
            </span>
            <span className="h-6 w-px bg-white/15" />
            <span className="leading-tight">
              <span className="block font-semibold tabular-nums">{fmtBRL(somaSelecao.soma)}</span>
              <span className="block text-[11px] text-white/55">
                em {somaSelecao.comValor} com valor
              </span>
            </span>
            {podeDistribuir && semNomeSelecionados > 0 && (
              <span
                className="flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-xs text-amber-300"
                title="Sem nome do credor não dá pra distribuir: ficam de fora"
              >
                <AlertTriangle className="size-3.5" />
                {semNomeSelecionados} sem nome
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
                    daSelecao: true,
                  })
                }
                disabled={paraDistribuir.length === 0}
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
                className="flex size-9 items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white"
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
              className="rounded-md border border-white/20 px-1.5 py-0.5 text-xs text-white/70 hover:bg-white/10 hover:text-white"
            >
              Esc
            </button>
          </div>
        </div>
      )}

      {rows.length === 0 ? (
        <Card className="p-10 text-center text-sm text-neutral-500">
          {temFiltro ? (
            'Nenhum processo com esse filtro.'
          ) : naFila ? (
            // Broker abre na fila sem ter escolhido filtro nenhum: "com esse
            // filtro" fazia parecer que ele tinha filtrado algo.
            'A fila está vazia: nenhum processo esperando ligação.'
          ) : (
            <>
              Nenhum precatório importado ainda. Comece pelo botão &quot;Importar planilha&quot; no
              topo.
            </>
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
                  <TableHead className="w-14">Nota</TableHead>
                  <TableHead>Credor e processo</TableHead>
                  <TableHead>Devedor</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead>Em que pé está</TableHead>
                  <TableHead className="w-20 pr-4">Chegou</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {linhas.map((r, i) => {
                  const s = STATUS_LABEL[r.status];
                  const isTerminal = r.status === 'lead_criado' || r.status === 'descartado';
                  const flags = ordenarFlagsParaExibir(r.red_flags);
                  const cedente = r.cedente_nome_provavel?.trim();
                  const devedor = devedorCurto(r.ente_devedor_nome);
                  const subDevedor = [r.esfera, r.natureza_credito].filter(Boolean).join(' · ');
                  const grupo = naFila ? grupoFila(r) : null;
                  const abreGrupo =
                    grupo !== null && (i === 0 || grupoFila(linhas[i - 1]) !== grupo);
                  const aberto = r.id === painelId;
                  return (
                    <Fragment key={r.id}>
                      {grupo !== null && abreGrupo && (
                        <TableRow className={GRUPO_CLS[grupo]}>
                          <TableCell colSpan={totalColunas} className="py-2.5 whitespace-normal">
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
                              className={`mt-0.5 text-xs ${grupo === 'conferir' ? 'text-amber-800' : 'text-neutral-500'}`}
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
                          aberto &&
                            'bg-blue-50/70 shadow-[inset_3px_0_0_#2f5fe3] hover:bg-blue-50/70',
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
                        <TableCell>
                          <NotaCelula row={r} anoAtual={anoAtual} />
                        </TableCell>
                        <TableCell className="max-w-[340px] min-w-[240px]">
                          <div className="flex min-w-0 items-center gap-2">
                            {cedente ? (
                              <span
                                className="truncate font-medium text-neutral-900"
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
                            {/* Situação só quando foge do normal ("Disponível"). */}
                            {s && r.status !== 'enriquecido' && (
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${s.color}`}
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
                            <span className="font-mono text-[11.5px]">{r.numero_processo}</span>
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
                        <TableCell className="max-w-48 min-w-32">
                          <div
                            className="truncate text-neutral-900"
                            title={r.ente_devedor_nome ?? undefined}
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
                          {r.valor_face !== null ? (
                            <div className="font-semibold text-neutral-900">
                              {fmtBRL(r.valor_face)}
                            </div>
                          ) : (
                            <>
                              <div className="text-neutral-300">—</div>
                              <div className="text-[11px] text-neutral-400">sem valor ainda</div>
                            </>
                          )}
                          {r.qtd_rps > 1 && (
                            <div
                              className="text-[11px] text-neutral-500"
                              title="Soma de múltiplos RPs (juros/honorários/principal) do mesmo processo"
                            >
                              {r.qtd_rps} RPs somados
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="max-w-72 min-w-52">
                          <SituacaoCelula
                            flags={flags}
                            djenStatus={r.judit_status}
                            ano={r.vencimento_ano}
                          />
                        </TableCell>
                        <TableCell className="pr-4">
                          <ChegouCelula iso={r.created_at} />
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

      {canEnriquecer &&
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

      {!canImport && role === 'broker' && (
        <p className="mt-4 text-xs text-neutral-500 italic">
          Como broker, você trabalha a fila mas não importa planilhas. Peça pra admin/gestão.
        </p>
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
            setDistribuir({ ids: [painelRow.id], foraSemNome: 0, daSelecao: false })
          }
        />
      )}
    </>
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
  ano,
}: {
  flags: string[];
  djenStatus: string;
  ano: number | null;
}) {
  const s = emQuePe({ red_flags: flags, judit_status: djenStatus });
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
      {segunda && <div className="mt-0.5 truncate pl-3 text-xs text-neutral-500">{segunda}</div>}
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
