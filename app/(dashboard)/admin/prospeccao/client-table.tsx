'use client';

import { Fragment, useMemo, useState, useTransition } from 'react';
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
  proximoPasso,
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
import { ObservacaoCelula } from './observacao-celula';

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

/** "Novo" = chegou nas últimas 36 horas (a noite anterior, vista no dia seguinte). */
const NOVO_MS = 36 * 3600 * 1000;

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
  const [distribuindo, setDistribuindo] = useState(false);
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

  // Colunas fixas: processo, credor, advogado, valor, devedor, em que pé está,
  // situação. A linha-título do bloco precisa cobrir a tabela inteira.
  const totalColunas = 9 + (canSelecionar ? 1 : 0) + (canWrite ? 1 : 0);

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

      {/* Barra fixa no rodapé enquanto houver seleção: com 200 linhas, a barra
          no topo sumia da tela assim que a gestão rolava pra marcar mais. */}
      {canSelecionar && selecionados.size > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm shadow-xl">
            <span className="text-neutral-900">
              <strong>{selecionados.size}</strong> selecionado{selecionados.size === 1 ? '' : 's'}
              {podeDistribuir && semNomeSelecionados > 0 && (
                <span className="ml-1 text-amber-700">({semNomeSelecionados} sem nome)</span>
              )}
            </span>
            {podeDistribuir && (
              <Button
                size="sm"
                onClick={() => setDistribuindo(true)}
                disabled={paraDistribuir.length === 0}
                className="ml-2"
              >
                <Send className="size-3.5" />
                Distribuir {paraDistribuir.length}
              </Button>
            )}
            {/* Enriquecer pelo Diário só faz sentido pra quem ainda está pendente
                (hoje o robô já chega com tudo); o botão só aparece se houver. */}
            {canEnriquecer && juditOn && pendentesSelecionados.length > 0 && (
              <Button size="sm" variant="outline" onClick={enriquecer} disabled={pending}>
                {pending ? (
                  <>
                    <Spinner size={3} />
                    Enriquecendo…
                  </>
                ) : (
                  <>
                    <Sparkles className="size-3.5" />
                    Enriquecer com DJEN ({pendentesSelecionados.length})
                  </>
                )}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setSelecionados(new Set())}>
              Limpar
            </Button>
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
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {canSelecionar && (
                    <TableHead className="w-8">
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
                  <TableHead>Nº Processo</TableHead>
                  <TableHead>Credor</TableHead>
                  <TableHead>Advogado</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead>Devedor</TableHead>
                  <TableHead>Em que pé está</TableHead>
                  <TableHead>Observação</TableHead>
                  <TableHead>Situação</TableHead>
                  {canWrite && <TableHead className="text-right">Ações</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {linhas.map((r, i) => {
                  const s = STATUS_LABEL[r.status];
                  const StatusIcon = s?.icon ?? Clock;
                  const isTerminal = r.status === 'lead_criado' || r.status === 'descartado';
                  const flags = ordenarFlagsParaExibir(r.red_flags);
                  const cedente = r.cedente_nome_provavel?.trim();
                  // Linha que já virou lead ou foi descartada (aparece em "todos")
                  // não tem ligação pela frente — o passo seria ruído.
                  const passo = isTerminal ? null : proximoPasso(r);
                  // Grave e espólio mudam com quem o broker fala (ou se fala):
                  // esses saem em amarelo; os outros passos são orientação. O
                  // espólio é reconhecido pela frase de proximoPasso, que começa
                  // com "Espólio:" — fila.ts não expõe o tipo do passo.
                  const passoAtencao =
                    passo !== null && (temAlertaGrave(r.red_flags) || /^esp[óo]lio/i.test(passo));
                  const grupo = naFila ? grupoFila(r) : null;
                  const abreGrupo =
                    grupo !== null && (i === 0 || grupoFila(linhas[i - 1]) !== grupo);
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
                        className={cn(
                          isTerminal && 'opacity-60',
                          selecionados.has(r.id) && 'bg-sky-50/70',
                        )}
                      >
                        {canSelecionar && (
                          <TableCell>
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
                        <TableCell className="font-mono text-xs">
                          {r.numero_processo}
                          {Date.now() - new Date(r.created_at).getTime() < NOVO_MS && (
                            <span className="ml-1.5 rounded bg-sky-600 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-white">
                              Novo
                            </span>
                          )}
                          {r.fonte_lote.startsWith('diario:') && (
                            <div className="font-sans text-[10px] text-neutral-400">
                              Diário · {r.fonte_lote.slice(7).split('-').reverse().join('/')}
                            </div>
                          )}
                        </TableCell>
                        {/* Nome e advogado quebram linha: em nowrap, um nome longo com OAB
                          esticava a tabela para 1555px e ela não cabia na tela do Mac. */}
                        <TableCell className="max-w-56 min-w-36 whitespace-normal">
                          {cedente ? (
                            <span className="font-medium">{cedente}</span>
                          ) : (
                            <span className="text-xs text-neutral-400 italic">
                              {textoSemCedente(r.judit_status)}
                            </span>
                          )}
                          {passo && (
                            <div
                              className={`mt-0.5 text-xs ${passoAtencao ? 'text-amber-800' : 'text-neutral-500'}`}
                            >
                              {passo}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="max-w-52 min-w-32 text-xs whitespace-normal">
                          {r.advogado_nome ? (
                            <>
                              <div>{r.advogado_nome}</div>
                              {r.advogado_oab && (
                                <div className="text-[10px] text-neutral-500">
                                  OAB {r.advogado_oab}
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="text-neutral-400">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          <div>{fmtBRL(r.valor_face)}</div>
                          {r.qtd_rps > 1 && (
                            <div
                              className="text-[10px] font-normal text-blue-600"
                              title="Soma de múltiplos RPs (juros/honorários/principal) do mesmo processo"
                            >
                              {r.qtd_rps} RPs
                            </div>
                          )}
                        </TableCell>
                        {/* Quebra linha: em nowrap, o devedor mais comprido da lista
                            ("EMPRESA BRASILEIRA DE CORREIOS E TELEGRAFOS") esticava
                            a coluna e abria um vão até "Em que pé está". */}
                        <TableCell className="max-w-44 min-w-28 text-xs whitespace-normal">
                          <div>{r.ente_devedor_nome ?? '—'}</div>
                          {(r.tipo_requisicao || r.natureza_credito || r.esfera) && (
                            <div className="text-[10px] text-neutral-500">
                              {[r.tipo_requisicao, r.natureza_credito, r.esfera]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                          {r.vencimento_ano && (
                            <div className="text-[10px] text-neutral-500">
                              venc. {r.vencimento_ano}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="max-w-64 min-w-48 whitespace-normal">
                          <SituacaoCelula flags={flags} djenStatus={r.judit_status} />
                        </TableCell>
                        <TableCell className="align-top whitespace-normal">
                          <ObservacaoCelula id={r.id} texto={r.observacao} podeEditar={canWrite} />
                        </TableCell>
                        <TableCell>
                          {s && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${s.color}`}
                            >
                              <StatusIcon className="size-3" />
                              {s.label}
                            </span>
                          )}
                          {r.status === 'lead_criado' &&
                            r.responsavel_id &&
                            nomes[r.responsavel_id] && (
                              <div className="mt-0.5 text-[11px] text-neutral-500">
                                {nomes[r.responsavel_id]}
                              </div>
                            )}
                        </TableCell>
                        {canWrite && (
                          <TableCell className="text-right">
                            {!isTerminal && (
                              <div className="flex justify-end gap-1">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setDialogLead(r)}
                                  className="h-7 text-xs"
                                  disabled={
                                    !r.cedente_nome_provavel && r.judit_status === 'pendente'
                                  }
                                  title={
                                    !r.cedente_nome_provavel && r.judit_status === 'pendente'
                                      ? 'Enriqueça pelo DJEN primeiro pra ter o nome'
                                      : ''
                                  }
                                >
                                  <UserPlus className="size-3" />
                                  Mandar pro CRM
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setDialogDescarte(r)}
                                  className="h-7 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                                >
                                  <XCircle className="size-3" />
                                </Button>
                              </div>
                            )}
                          </TableCell>
                        )}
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
      {distribuindo && (
        <DistribuirDialog
          ids={paraDistribuir.map((r) => r.id)}
          foraSemNome={semNomeSelecionados}
          equipe={equipe}
          dias={dias}
          onClose={() => setDistribuindo(false)}
          onSuccess={() => {
            setDistribuindo(false);
            setSelecionados(new Set());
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
    </>
  );
}

/** Nota por cor (16/12/2026): verde a partir de 60, amarelo de 35 a 59,
 *  vermelho abaixo de 35; bloqueada também vermelha, com o ícone de alerta. */
const NOTA_CLS = {
  alta: 'bg-[#dcfce7] text-[#166534] ring-1 ring-[#bbf7d0]',
  media: 'bg-[#fef3c7] text-[#92400e] ring-1 ring-[#fde68a]',
  baixa: 'bg-[#fee2e2] text-[#b91c1c] ring-1 ring-[#fecaca]',
  bloqueada: 'bg-[#fee2e2] text-[#b91c1c] ring-1 ring-[#fecaca]',
} as const;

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
function SituacaoCelula({ flags, djenStatus }: { flags: string[]; djenStatus: string }) {
  const s = emQuePe({ red_flags: flags, judit_status: djenStatus });
  const detalhes = flags.map((f) => infoRedFlag(f).descricaoHumana);
  const corpo = (
    <div className="text-left">
      <div className={`flex items-start gap-1.5 text-sm font-medium ${TOM_CLS[s.tom]}`}>
        <span className={`mt-1.5 size-2 shrink-0 rounded-full ${TOM_PONTO[s.tom]}`} />
        {s.frase}
      </div>
      {s.outras.map((o) => (
        <div key={o} className="mt-0.5 pl-3.5 text-xs text-neutral-500">
          {o}
        </div>
      ))}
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
