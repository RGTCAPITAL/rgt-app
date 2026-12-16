'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlarmClock,
  ArrowRight,
  CalendarClock,
  CalendarPlus,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Hourglass,
  MessageCircle,
  MousePointer2,
  PhoneOff,
  Send,
} from 'lucide-react';
import { IconeWhatsApp } from '@/components/ui/icone-whatsapp';
import { mudarStatusLead, type CodigoPerda } from './actions';
import { toast } from 'sonner';
import { STATUS_LEAD, labelStatus, type StatusLead } from '@/lib/leads';
import { LeadForm, type DonoOption, type LeadEdit } from './lead-form';
import { DialogRetorno } from './dialog-retorno';
import { DialogDisparo } from './dialog-disparo';
import {
  escolherModelo,
  linkWhatsAppComTexto,
  montarMensagem,
  type ModeloMensagem,
} from '@/lib/crm/mensagem';
import { SeloExemplo } from '@/components/ui/selo-exemplo';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { caixaTitulo, devedorCurto } from '@/lib/prospeccao/devedor-curto';
import {
  diasEntre,
  resumoFechadosDoMes,
  sinaisDe,
  valorDoLead,
  type Agora,
  type LeadFiltravel,
} from '@/lib/crm/filtros-crm';
import { useMudarUrlCrm } from './barra-crm';

export type LeadCard = LeadFiltravel & {
  email: string | null;
  created_at: string;
  operacao_id: string | null;
  notas: string | null;
  is_exemplo: boolean;
  /** Quando autorizou o contato no formulário do site (050). */
  consentimento_em: string | null;
  retornos: RetornoCard[];
  dono: { nome: string | null } | null;
  status: StatusLead;
};

/**
 * Tarefa pendente do lead. criado_por_id nulo = criada por regra automática
 * (migration 048); preenchido = retorno que uma pessoa agendou.
 */
type RetornoCard = {
  id: string;
  titulo: string;
  prazo: string | null;
  criado_por_id: string | null;
};

// Fuso fixo: o servidor da Vercel roda em UTC, e sem isso a data de um lead
// criado à noite sairia diferente no HTML do servidor e no navegador.
const dataSP = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });
const diaMesSP = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
});

function iniciais(nome: string | null): string {
  if (!nome) return '?';
  return nome
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/**
 * Valor com centavos: "R$ 187.430,55". Nada de "R$ 187,4 mil" — regra da
 * casa: valor de precatório nunca aparece arredondado (16/12/2026).
 */
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** "Estado de Alagoas · alimentar": linha 2 do cartão. */
function linhaDevedor(l: LeadCard): string {
  const partes = [devedorCurto(l.ente_devedor)];
  const nat = l.processo?.natureza_credito;
  const tipo = l.processo?.tipo_requisicao;
  if (tipo === 'RPV') partes.push('RPV');
  if (nat) partes.push(nat.toLowerCase());
  return partes.filter(Boolean).join(' · ');
}

/**
 * O retorno pendente mais próximo, e se já passou do prazo.
 *
 * O retorno que uma pessoa agendou vem antes de qualquer tarefa de regra: a
 * de regra também é tarefa pendente do lead, e pelo prazo ela tomava o lugar
 * do retorno combinado com o cliente. Sem retorno agendado, a de regra
 * aparece, marcada `deRegra` pro card não chamá-la de "Retorno".
 */
function proximoRetornoDe(
  retornos: RetornoCard[],
  hoje: string,
): { titulo: string; prazo: string; atraso: number; deRegra: boolean } | null {
  const comPrazo = retornos.filter((r) => r.prazo).sort((a, b) => a.prazo!.localeCompare(b.prazo!));
  const r = comPrazo.find((t) => t.criado_por_id !== null) ?? comPrazo[0];
  if (!r) return null;
  return {
    titulo: r.titulo,
    prazo: r.prazo!,
    atraso: diasEntre(r.prazo!, hoje),
    deRegra: r.criado_por_id === null,
  };
}

function fmtDiaMes(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/** "Retorno atrasado 2d", "Retorno hoje", "Retorno amanhã", "Retorno 18/12". */
function textoRetorno(r: NonNullable<ReturnType<typeof proximoRetornoDe>>): string {
  const nome = r.deRegra ? 'Tarefa' : 'Retorno';
  if (r.atraso > 0) return `${nome} atrasad${r.deRegra ? 'a' : 'o'} ${r.atraso}d`;
  if (r.atraso === 0) return `${nome} hoje`;
  if (r.atraso === -1) return `${nome} amanhã`;
  return `${nome} ${fmtDiaMes(r.prazo)}`;
}

/** O que o formulário de edição recebe: o clique no card e o ?lead= abrem igual. */
function paraEdicao(lead: LeadCard): LeadEdit {
  return {
    id: lead.id,
    nome: lead.nome,
    telefone: lead.telefone,
    email: lead.email,
    cpf_cnpj: lead.cpf_cnpj,
    origem: lead.origem,
    dono_id: lead.dono_id,
    notas: lead.notas,
    status: lead.status,
    operacao_id: lead.operacao_id,
    motivo_perda: lead.motivo_perda,
    ente_devedor: lead.ente_devedor,
    numero_processo: lead.numero_processo,
    valor_processo: lead.valor_processo,
    consentimento_em: lead.consentimento_em,
  };
}

const PONTO_ETAPA: Record<string, string> = {
  novo: 'bg-neutral-400',
  em_contato: 'bg-sky-500',
  qualificado: 'bg-amber-500',
  proposta_enviada: 'bg-violet-500',
  ganho: 'bg-emerald-500',
  perdido: 'bg-neutral-400',
};

/**
 * Colunas de trabalho. Ganho e Perdido não viram coluna cheia: ficam no
 * resumo estreito "do mês" à direita (maquete crm-1), que também recebe o
 * cartão arrastado.
 */
const TRABALHO = STATUS_LEAD.filter((s) => s.value !== 'ganho' && s.value !== 'perdido');

/** Cartões por coluna antes do "mais N credores". */
const POR_COLUNA = 8;

type Selo = { texto: string; icone: typeof AlarmClock; tom: 'vermelho' | 'ambar' | 'neutro' };

const TOM_SELO: Record<Selo['tom'], string> = {
  vermelho: 'bg-red-50 text-red-700 ring-red-200',
  ambar: 'bg-amber-50 text-amber-800 ring-amber-200',
  neutro: 'bg-neutral-50 text-neutral-600 ring-neutral-200',
};

/** Selos do cartão: só aparece o que pede atenção (no máximo dois). */
function selosDe(lead: LeadCard, agora: Agora): { selos: Selo[]; barraVermelha: boolean } {
  const s = sinaisDe(lead, agora);
  const r = proximoRetornoDe(lead.retornos ?? [], agora.hoje);
  const selos: Selo[] = [];
  const aberta = lead.status !== 'ganho' && lead.status !== 'perdido';
  if (aberta && r && r.atraso >= -1)
    selos.push({
      texto: textoRetorno(r),
      icone: r.deRegra ? CheckSquare : r.atraso > 0 ? AlarmClock : CalendarClock,
      tom: r.atraso > 0 ? 'vermelho' : 'neutro',
    });
  if (s.paradoAlerta)
    selos.push({ texto: `Parado ${s.parado} dias`, icone: Hourglass, tom: 'vermelho' });
  if (s.propostaSemResposta !== null && s.propostaSemResposta >= 3)
    selos.push({ texto: `Sem resposta ${s.propostaSemResposta}d`, icone: Send, tom: 'ambar' });
  if (s.semTelefone && aberta) selos.push({ texto: 'Sem telefone', icone: PhoneOff, tom: 'ambar' });
  if (s.agendadoPara)
    selos.push({ texto: `Pra ${fmtDiaMes(s.agendadoPara)}`, icone: CalendarClock, tom: 'neutro' });
  return {
    selos: selos.slice(0, 2),
    barraVermelha: s.paradoAlerta || (aberta && !!r && r.atraso > 0),
  };
}

const MES_CURTO = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });

export function Kanban({
  leads,
  todos,
  fechados,
  agora,
  modo,
  etapas,
  filtrando,
  modelos,
  donos,
  meuId,
  isAdmin,
  podeTrocarDono,
  abrirNovo,
  onNovoFechado,
  leadParaAbrir,
}: {
  /** Os credores que passam nos filtros, já na ordem escolhida. */
  leads: LeadCard[];
  /** A pasta inteira: o ?lead= abre mesmo um credor fora do filtro. */
  todos: LeadCard[];
  /** Base do resumo Ganho/Perdido do mês (filtros da barra, sem a visão). */
  fechados: LeadCard[];
  agora: Agora;
  modo: 'quadro' | 'lista';
  /** Filtro de etapa: no quadro, coluna fora dele fica apagada. */
  etapas: string[];
  filtrando: boolean;
  modelos: ModeloMensagem[];
  donos: DonoOption[];
  meuId: string;
  isAdmin: boolean;
  podeTrocarDono: boolean;
  abrirNovo: boolean;
  onNovoFechado: () => void;
  /** ?lead=<id>: o sino e os "Últimos atingidos" de /admin/regras mandam pra cá. */
  leadParaAbrir: string | null;
}) {
  const router = useRouter();
  const mudarUrl = useMudarUrlCrm();
  const [erro, setErro] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<StatusLead | null>(null);
  const [leadRetorno, setLeadRetorno] = useState<{ id: string; nome: string } | null>(null);
  const [leadDisparo, setLeadDisparo] = useState<{ id: string; nome: string } | null>(null);
  // temProcesso: sem número de processo não há Diário pra acompanhar, então o
  // "ainda não saiu o ofício" nem aparece.
  const [modalPerdido, setModalPerdido] = useState<{
    leadId: string;
    nome: string;
    temProcesso: boolean;
  } | null>(null);
  const [motivoPerda, setMotivoPerda] = useState('');
  // "Perdido porque o ofício ainda não saiu": grava o código sem_oficio, que a
  // regra "processo andou" lê pra avisar quando o ofício sair (migration 048).
  const [semOficio, setSemOficio] = useState(false);
  const [editandoLead, setEditandoLead] = useState<LeadEdit | null>(null);
  // Card fica em estado de carregando enquanto o servidor não confirma: sem isso
  // ele permanecia visualmente na coluna antiga por ~500ms, sem sinal nenhum.
  const [movendoId, setMovendoId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  // Colunas com o "mais N credores" aberto.
  const [expandidas, setExpandidas] = useState<StatusLead[]>([]);

  // Lead pedido pela URL abre como o clique no card. Guardar o último id
  // tratado faz ele abrir uma vez por link, e não de novo a cada revalidação
  // da página (salvar o lead revalida /crm com a mesma URL). Lead fora da
  // pasta carregada (outro dono) só não abre.
  const [leadDaUrl, setLeadDaUrl] = useState<string | null>(null);
  if (leadParaAbrir !== leadDaUrl) {
    setLeadDaUrl(leadParaAbrir);
    const alvo = leadParaAbrir ? todos.find((l) => l.id === leadParaAbrir) : undefined;
    if (alvo) setEditandoLead(paraEdicao(alvo));
  }

  function fecharEdicao() {
    setEditandoLead(null);
    // Tira o ?lead= (os filtros ficam): sem isso, clicar de novo no mesmo
    // aviso do sino levava à mesma URL e o card não abria outra vez.
    if (leadParaAbrir) {
      const url = new URL(window.location.href);
      url.searchParams.delete('lead');
      router.replace(url.pathname + url.search, { scroll: false });
    }
  }

  function onDragStart(e: React.DragEvent, leadId: string) {
    e.dataTransfer.setData('text/plain', leadId);
    e.dataTransfer.effectAllowed = 'move';
  }

  function onDragOver(e: React.DragEvent, col: StatusLead) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverCol(col);
  }

  function onDragLeave(e: React.DragEvent) {
    // dragleave também dispara ao passar de um elemento pra outro dentro da
    // coluna, e o destaque piscava. Só apaga quando o ponteiro sai de fato.
    // (No Safari relatedTarget vem null, e aí apaga como antes.)
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragOverCol(null);
  }

  function onDrop(e: React.DragEvent, novoStatus: StatusLead) {
    e.preventDefault();
    setDragOverCol(null);
    const leadId = e.dataTransfer.getData('text/plain');
    if (!leadId) return;

    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.status === novoStatus) return;

    if (novoStatus === 'perdido') {
      // Mesmo critério do acompanhamento do Diário (cnj20): só número com os
      // 20 dígitos do CNJ entra na fila. "123/2019" mostraria a opção e nunca
      // seria olhado.
      setModalPerdido({
        leadId,
        nome: lead.nome,
        temProcesso: (lead.numero_processo ?? '').replace(/\D/g, '').length === 20,
      });
      setMotivoPerda('');
      setSemOficio(false);
      return;
    }

    // 'ganho' só existe passando pelo formulário de operação — o server rejeita
    // o atalho. Antes o drop era aceito, ia até o servidor e voltava com erro:
    // agora explicamos na hora e apontamos o caminho certo.
    if (novoStatus === 'ganho') {
      toast.error('Pra marcar como Ganho, use "Virar operação" no card do credor.', {
        description: 'O credor só vira ganho quando a operação é criada de fato.',
      });
      return;
    }

    aplicarStatus(leadId, novoStatus, undefined, lead.nome);
  }

  function aplicarStatus(
    leadId: string,
    novoStatus: StatusLead,
    motivo?: string,
    nomeLead?: string,
    codigoPerda?: CodigoPerda | null,
  ) {
    setErro(null);
    setMovendoId(leadId);
    const destino = STATUS_LEAD.find((s) => s.value === novoStatus)?.label ?? novoStatus;
    startTransition(async () => {
      const res = await mudarStatusLead(leadId, novoStatus, motivo, codigoPerda);
      setMovendoId(null);
      if (!res.ok) {
        setErro(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(nomeLead ? `${nomeLead} → ${destino}` : `Lead movido para ${destino}`);
    });
  }

  function confirmarPerda() {
    if (!modalPerdido) return;
    if (!motivoPerda.trim()) {
      setErro('Informe o motivo da perda.');
      return;
    }
    aplicarStatus(
      modalPerdido.leadId,
      'perdido',
      motivoPerda,
      modalPerdido.nome,
      semOficio && modalPerdido.temProcesso ? 'sem_oficio' : null,
    );
    setModalPerdido(null);
  }

  /** Link do WhatsApp com a mensagem pronta (wa.me, do celular de quem atende). */
  function linkZapDe(lead: LeadCard): { href: string; comModelo: boolean } | null {
    if (!lead.telefone) return null;
    // A mensagem é montada por lead: o modelo escolhido é o mais completo que
    // os dados DESTE lead sustentam. Quem já saiu de "Novo" recebe a retomada.
    const dadosMsg = {
      nome: lead.nome,
      valorProposta: lead.valor_proposta_indicativa,
      valorProcesso: lead.valor_processo,
      numeroProcesso: lead.numero_processo,
      enteDevedor: lead.ente_devedor,
    };
    const modelo = escolherModelo(
      modelos,
      dadosMsg,
      lead.status === 'novo' ? 'primeiro_contato' : 'retomada',
    );
    return {
      href: linkWhatsAppComTexto(
        lead.telefone,
        modelo ? montarMensagem(modelo.texto, dadosMsg) : '',
      ),
      comModelo: !!modelo,
    };
  }

  /** WhatsApp (número da RGT, modelo aprovado), wa.me, Retorno e Virar operação. */
  function acoes(lead: LeadCard, compacto = false) {
    const zap = linkZapDe(lead);
    const parar = (e: React.MouseEvent) => e.stopPropagation();
    return (
      <div className="flex items-center gap-1" onClick={parar}>
        <button
          type="button"
          onClick={() => setLeadDisparo({ id: lead.id, nome: lead.nome })}
          title="Abordar pelo WhatsApp da RGT"
          className={cn(
            'flex h-6 items-center justify-center gap-1 rounded bg-neutral-900 px-2 text-[11px] font-medium text-white hover:bg-neutral-800',
            !compacto && 'flex-1',
          )}
        >
          <MessageCircle className="size-3" />
          WhatsApp
        </button>
        <button
          type="button"
          onClick={() => setLeadRetorno({ id: lead.id, nome: lead.nome })}
          title="Agendar retorno"
          className="flex h-6 items-center gap-1 rounded border border-neutral-200 bg-white px-2 text-[11px] text-neutral-600 hover:text-neutral-900"
        >
          <CalendarPlus className="size-3" />
          Retorno
        </button>
        {/* wa.me abre a conversa no WhatsApp do próprio celular, como pessoa:
            não depende da Meta nem de modelo aprovado. */}
        {zap && (
          <a
            href={zap.href}
            target="_blank"
            rel="noopener noreferrer"
            draggable={false}
            title={
              zap.comModelo
                ? 'Abrir no meu WhatsApp com a mensagem pronta'
                : 'Abrir conversa no meu WhatsApp'
            }
            className="flex h-6 items-center rounded border border-neutral-200 bg-white px-1.5 text-[#25D366] hover:text-[#128C7E]"
          >
            <IconeWhatsApp className="size-3.5" />
          </a>
        )}
        {(lead.status === 'qualificado' || lead.status === 'proposta_enviada') && (
          <a
            href={`/operacoes/nova?lead_id=${lead.id}`}
            draggable={false}
            title="Virar operação"
            className="flex h-6 items-center gap-1 rounded bg-emerald-600 px-1.5 text-[11px] font-medium text-white hover:bg-emerald-700"
          >
            {compacto ? null : 'Operação'}
            <ArrowRight className="size-3" />
          </a>
        )}
      </div>
    );
  }

  function avatar(lead: LeadCard) {
    return lead.dono?.nome ? (
      <span
        title={`Responsável: ${lead.dono.nome}`}
        className="flex size-[18px] shrink-0 items-center justify-center rounded-full bg-neutral-800 text-[9px] font-semibold text-white"
      >
        {iniciais(lead.dono.nome)}
      </span>
    ) : (
      <span
        title="Sem dono"
        className="flex size-[18px] shrink-0 items-center justify-center rounded-full border border-dashed border-neutral-300 text-[10px] text-neutral-400"
      >
        ?
      </span>
    );
  }

  /** Cartão denso: nome + dono, devedor + valor, selos (só quando há algo). */
  function cartao(lead: LeadCard) {
    const { selos, barraVermelha } = selosDe(lead, agora);
    const valor = valorDoLead(lead);
    const devedor = linhaDevedor(lead);
    return (
      <div
        key={lead.id}
        draggable
        onDragStart={(e) => onDragStart(e, lead.id)}
        onClick={() => setEditandoLead(paraEdicao(lead))}
        className={cn(
          'group relative cursor-grab rounded-lg bg-white px-3 py-2.5 shadow-sm ring-1 ring-neutral-200 transition-shadow hover:shadow-md hover:ring-neutral-300 active:cursor-grabbing',
          movendoId === lead.id && 'pointer-events-none animate-pulse opacity-50',
        )}
      >
        {barraVermelha && (
          <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-r bg-red-500" />
        )}
        <div className="flex items-center gap-2">
          <span
            title={lead.nome}
            className="min-w-0 flex-1 truncate text-[13px] font-medium text-neutral-900"
          >
            {caixaTitulo(lead.nome)}
          </span>
          {lead.is_exemplo && <SeloExemplo />}
          {avatar(lead)}
        </div>
        <div className="mt-0.5 flex items-baseline justify-between gap-2">
          <span
            title={lead.ente_devedor ?? undefined}
            className="min-w-0 truncate text-[11.5px] text-neutral-500"
          >
            {devedor || 'Devedor não informado'}
          </span>
          <span
            title={
              lead.valor_proposta_indicativa !== null ? 'Valor da proposta' : 'Valor do processo'
            }
            className={cn(
              'shrink-0 text-[12.5px] tabular-nums',
              valor !== null ? 'font-semibold text-neutral-900' : 'text-neutral-400',
            )}
          >
            {valor !== null ? BRL.format(valor) : 'sem valor'}
          </span>
        </div>
        {selos.length > 0 && (
          <div className="mt-1.5 flex min-w-0 flex-wrap gap-1">
            {selos.map((s) => (
              <span
                key={s.texto}
                className={cn(
                  'inline-flex min-w-0 items-center gap-1 rounded px-1.5 py-[3px] text-[11px] font-medium whitespace-nowrap ring-1',
                  TOM_SELO[s.tom],
                )}
              >
                <s.icone className="size-3 shrink-0" />
                <span className="truncate">{s.texto}</span>
              </span>
            ))}
          </div>
        )}
        {/* Ações no hover (e sempre em tela de toque, que não tem hover). */}
        <div className="mt-2 hidden border-t border-neutral-100 pt-2 group-focus-within:block group-hover:block [@media(hover:none)]:block">
          {acoes(lead)}
        </div>
      </div>
    );
  }

  const resumoMes = resumoFechadosDoMes(fechados, agora);
  const mes = MES_CURTO.format(new Date(`${agora.hoje}T12:00:00Z`));
  const verNaLista = (etapa: StatusLead) => mudarUrl({ etapa, modo: 'lista', fechado: 'mes' });

  return (
    <div>
      {erro && (
        <div className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {erro}
        </div>
      )}

      {modo === 'lista' ? (
        <Lista
          leads={leads}
          agora={agora}
          filtrando={filtrando}
          abrir={(l) => setEditandoLead(paraEdicao(l))}
          acoes={acoes}
          avatar={avatar}
        />
      ) : (
        <div className="grid grid-cols-1 items-start gap-2.5 md:grid-cols-2 xl:grid-cols-[repeat(4,minmax(0,1fr))_180px]">
          {TRABALHO.map((col) => {
            const daCol = leads.filter((l) => l.status === col.value);
            const soma = daCol.reduce((s, l) => s + (valorDoLead(l) ?? 0), 0);
            const comValor = daCol.some((l) => valorDoLead(l) !== null);
            const aberta = expandidas.includes(col.value);
            const mostrados = aberta ? daCol : daCol.slice(0, POR_COLUNA);
            const foraDoFiltro = etapas.length > 0 && !etapas.includes(col.value);
            return (
              <div
                key={col.value}
                onDragOver={(e) => onDragOver(e, col.value)}
                onDragLeave={onDragLeave}
                onDrop={(e) => onDrop(e, col.value)}
                className={cn(
                  'flex min-h-[50vh] min-w-0 flex-col rounded-xl bg-neutral-100/70 p-1.5 ring-1 ring-transparent transition-colors',
                  dragOverCol === col.value && 'bg-neutral-200/70 ring-neutral-900',
                  foraDoFiltro && 'opacity-50',
                )}
              >
                <div className="px-1.5 pt-1 pb-2">
                  <div className="flex items-center gap-2">
                    <span className={cn('size-2 rounded-full', PONTO_ETAPA[col.value])} />
                    <span className="text-[13px] font-semibold text-neutral-900">{col.label}</span>
                    <span className="text-[12px] text-neutral-500 tabular-nums">
                      {daCol.length.toLocaleString('pt-BR')}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-neutral-500 tabular-nums">
                    {comValor ? (
                      <>
                        {BRL.format(soma)} <span className="text-neutral-400">em processos</span>
                      </>
                    ) : (
                      <span className="text-neutral-400">sem valor ainda</span>
                    )}
                  </div>
                </div>
                <div className="space-y-1.5">
                  {daCol.length === 0 ? (
                    // Antes era só um "—" cinza, que não dizia o que fazer.
                    <div className="rounded-lg border border-dashed border-neutral-300 px-3 py-6 text-center text-xs text-neutral-400">
                      {foraDoFiltro
                        ? 'Fora do filtro de etapa.'
                        : filtrando
                          ? 'Nenhum credor com esses filtros.'
                          : col.value === 'novo'
                            ? 'Nenhum credor novo. Crie um em "Novo credor" ou importe um CSV.'
                            : 'Arraste um cartão até aqui.'}
                    </div>
                  ) : (
                    mostrados.map((lead) => cartao(lead))
                  )}
                  {daCol.length > POR_COLUNA && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandidas((e) =>
                          aberta ? e.filter((v) => v !== col.value) : [...e, col.value],
                        )
                      }
                      className="flex h-8 w-full items-center justify-center gap-1 rounded-md text-[12px] text-neutral-500 hover:bg-neutral-200/60 hover:text-neutral-900"
                    >
                      {aberta ? (
                        <>
                          <ChevronUp className="size-3" />
                          mostrar menos
                        </>
                      ) : (
                        <>
                          <ChevronDown className="size-3" />
                          mais {(daCol.length - POR_COLUNA).toLocaleString('pt-BR')}{' '}
                          {daCol.length - POR_COLUNA === 1 ? 'credor' : 'credores'}
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Ganho/Perdido do mês: resumo estreito no lugar de duas colunas
              cheias. Cada caixa recebe o cartão arrastado (Perdido pede o
              motivo; Ganho explica que é pelo "Virar operação"). */}
          <div className="flex min-w-0 flex-col gap-2 md:col-span-2 xl:col-span-1">
            <div
              onDragOver={(e) => onDragOver(e, 'ganho')}
              onDragLeave={onDragLeave}
              onDrop={(e) => onDrop(e, 'ganho')}
              className={cn(
                'rounded-xl border border-dashed border-neutral-300 p-3 transition-colors',
                dragOverCol === 'ganho' && 'border-neutral-900 bg-neutral-100',
              )}
            >
              <div className="flex items-center gap-2 text-[12.5px] font-semibold text-neutral-900">
                <span className="size-2 rounded-full bg-emerald-500" />
                Ganho
                <span className="font-normal text-neutral-500 tabular-nums">
                  {resumoMes.ganhos.length}
                </span>
                <span className="ml-auto text-[11px] font-normal text-neutral-400">{mes}</span>
              </div>
              <div className="mt-0.5 text-[11.5px] text-neutral-500 tabular-nums">
                {resumoMes.ganhos.length
                  ? `${BRL.format(resumoMes.valorGanhos)} viraram operação`
                  : 'nenhum neste mês'}
              </div>
              {resumoMes.ganhos.length > 0 && (
                <ul className="mt-2 space-y-1 text-[12px] text-neutral-600">
                  {resumoMes.ganhos.slice(0, 3).map((l) => (
                    <li key={l.id}>
                      <button
                        type="button"
                        onClick={() => {
                          const alvo = todos.find((t) => t.id === l.id);
                          if (alvo) setEditandoLead(paraEdicao(alvo));
                        }}
                        className="flex w-full justify-between gap-2 text-left hover:text-neutral-900"
                      >
                        <span className="truncate">{caixaTitulo(l.nome)}</span>
                        <span className="text-neutral-400 tabular-nums">
                          {diaMesSP.format(new Date(l.status_desde ?? l.created_at))}
                        </span>
                      </button>
                    </li>
                  ))}
                  {resumoMes.ganhos.length > 3 && (
                    <li>
                      <button
                        type="button"
                        onClick={() => verNaLista('ganho')}
                        className="text-[11.5px] text-neutral-400 hover:text-neutral-900"
                      >
                        +{resumoMes.ganhos.length - 3} na lista
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </div>

            <div
              onDragOver={(e) => onDragOver(e, 'perdido')}
              onDragLeave={onDragLeave}
              onDrop={(e) => onDrop(e, 'perdido')}
              className={cn(
                'rounded-xl border border-dashed border-neutral-300 p-3 transition-colors',
                dragOverCol === 'perdido' && 'border-neutral-900 bg-neutral-100',
              )}
            >
              <div className="flex items-center gap-2 text-[12.5px] font-semibold text-neutral-900">
                <span className="size-2 rounded-full bg-neutral-400" />
                Perdido
                <span className="font-normal text-neutral-500 tabular-nums">
                  {resumoMes.perdidos.length}
                </span>
                <span className="ml-auto text-[11px] font-normal text-neutral-400">{mes}</span>
              </div>
              {resumoMes.motivos.length ? (
                <ul className="mt-2 space-y-1 text-[12px] text-neutral-600">
                  {resumoMes.motivos.slice(0, 4).map(([motivo, n]) => (
                    <li key={motivo} className="flex justify-between gap-2">
                      <span className="truncate" title={motivo}>
                        {motivo}
                      </span>
                      <span className="text-neutral-400 tabular-nums">{n}</span>
                    </li>
                  ))}
                  <li>
                    <button
                      type="button"
                      onClick={() => verNaLista('perdido')}
                      className="text-[11.5px] text-neutral-400 hover:text-neutral-900"
                    >
                      Ver na lista
                    </button>
                  </li>
                </ul>
              ) : (
                <div className="mt-0.5 text-[11.5px] text-neutral-500">nenhum neste mês</div>
              )}
            </div>

            <div className="rounded-xl bg-neutral-100/70 p-3 text-[11.5px] leading-snug text-neutral-500">
              <MousePointer2 className="mb-1 size-3" />
              Arraste um cartão até aqui pra fechar. Ganho pede “Virar operação”.
            </div>
          </div>
        </div>
      )}

      <LeadForm
        aberto={abrirNovo}
        onClose={onNovoFechado}
        donos={donos}
        meuId={meuId}
        isAdmin={isAdmin}
        podeTrocarDono={podeTrocarDono}
      />

      {editandoLead && (
        <LeadForm
          aberto={true}
          onClose={fecharEdicao}
          donos={donos}
          meuId={meuId}
          isAdmin={isAdmin}
          podeTrocarDono={podeTrocarDono}
          editando={editandoLead}
        />
      )}

      <Dialog open={!!modalPerdido} onOpenChange={(open) => !open && setModalPerdido(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Marcar como perdido</DialogTitle>
          </DialogHeader>

          <p className="text-sm text-neutral-600">
            Lead: <strong className="text-neutral-900">{modalPerdido?.nome}</strong>
          </p>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="motivo-perda">Motivo *</Label>
            <Textarea
              id="motivo-perda"
              value={motivoPerda}
              onChange={(e) => setMotivoPerda(e.target.value)}
              rows={3}
              placeholder="Ex: cliente desistiu, valor abaixo do mínimo, fora do ICP"
              autoFocus
            />
          </div>

          {modalPerdido?.temProcesso && (
            <div className="flex flex-col gap-1">
              <label className="flex items-start gap-2 text-sm text-neutral-800">
                <input
                  type="checkbox"
                  checked={semOficio}
                  onChange={(e) => {
                    setSemOficio(e.target.checked);
                    if (e.target.checked && !motivoPerda.trim()) {
                      setMotivoPerda('Ainda não saiu o ofício requisitório.');
                    }
                  }}
                  className="mt-0.5 size-4 shrink-0 accent-neutral-900"
                />
                <span>Ainda não saiu o ofício requisitório</span>
              </label>
              <p className="pl-6 text-xs text-neutral-500">
                Com a regra Processo andou ligada, a RGT continua olhando o Diário e cria uma tarefa
                para conferir quando ele citar ofício requisitório.
              </p>
            </div>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => setModalPerdido(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={confirmarPerda}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              Confirmar perda
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DialogRetorno lead={leadRetorno} onFechar={() => setLeadRetorno(null)} />
      <DialogDisparo lead={leadDisparo} onFechar={() => setLeadDisparo(null)} />
    </div>
  );
}

/**
 * Modo Lista: as mesmas pessoas do quadro, uma por linha, na ordem escolhida.
 * Serve pra ver Ganho/Perdido (que no quadro viram só o resumo do mês) e pra
 * filtrar por etapa sem colunas.
 */
function Lista({
  leads,
  agora,
  filtrando,
  abrir,
  acoes,
  avatar,
}: {
  leads: LeadCard[];
  agora: Agora;
  filtrando: boolean;
  abrir: (l: LeadCard) => void;
  acoes: (l: LeadCard, compacto?: boolean) => React.ReactNode;
  avatar: (l: LeadCard) => React.ReactNode;
}) {
  if (!leads.length)
    return (
      <div className="rounded-xl border border-dashed border-neutral-300 px-4 py-10 text-center text-sm text-neutral-500">
        {filtrando ? 'Nenhum credor com esses filtros.' : 'Nenhum credor ainda.'}
      </div>
    );
  return (
    <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-neutral-200 text-left text-[11.5px] text-neutral-500">
            <th className="px-3 py-2 font-medium">Credor</th>
            <th className="px-3 py-2 font-medium">Etapa</th>
            <th className="px-3 py-2 font-medium">Devedor</th>
            <th className="px-3 py-2 text-right font-medium">Valor</th>
            <th className="px-3 py-2 font-medium">Atenção</th>
            <th className="px-3 py-2 font-medium">Entrou</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {leads.map((l) => {
            const { selos, barraVermelha } = selosDe(l, agora);
            const valor = valorDoLead(l);
            return (
              <tr
                key={l.id}
                onClick={() => abrir(l)}
                className="cursor-pointer border-b border-neutral-100 last:border-0 hover:bg-neutral-50"
              >
                <td className={cn('px-3 py-2', barraVermelha && 'shadow-[inset_3px_0_0_#ef4444]')}>
                  <div className="flex max-w-72 items-center gap-2">
                    {avatar(l)}
                    <span className="truncate font-medium text-neutral-900" title={l.nome}>
                      {caixaTitulo(l.nome)}
                    </span>
                    {l.is_exemplo && <SeloExemplo />}
                  </div>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5 text-neutral-700">
                    <span className={cn('size-2 rounded-full', PONTO_ETAPA[l.status])} />
                    {labelStatus(l.status)}
                  </span>
                  {l.status === 'perdido' && l.motivo_perda && (
                    <div
                      className="max-w-48 truncate text-[11.5px] text-neutral-500"
                      title={l.motivo_perda}
                    >
                      {l.motivo_perda}
                    </div>
                  )}
                </td>
                <td
                  className="max-w-56 truncate px-3 py-2 text-neutral-600"
                  title={l.ente_devedor ?? undefined}
                >
                  {linhaDevedor(l) || '—'}
                </td>
                <td
                  className={cn(
                    'px-3 py-2 text-right whitespace-nowrap tabular-nums',
                    valor !== null ? 'font-semibold text-neutral-900' : 'text-neutral-400',
                  )}
                >
                  {valor !== null ? BRL.format(valor) : 'sem valor'}
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1">
                    {selos.map((s) => (
                      <span
                        key={s.texto}
                        className={cn(
                          'inline-flex items-center gap-1 rounded px-1.5 py-[2px] text-[11px] font-medium whitespace-nowrap ring-1',
                          TOM_SELO[s.tom],
                        )}
                      >
                        <s.icone className="size-3" />
                        {s.texto}
                      </span>
                    ))}
                  </div>
                </td>
                <td
                  className="px-3 py-2 whitespace-nowrap text-neutral-500 tabular-nums"
                  title={`Entrou no CRM em ${dataSP.format(new Date(l.created_at))}`}
                >
                  {diaMesSP.format(new Date(l.created_at))}
                </td>
                <td className="px-3 py-2">
                  {l.status !== 'ganho' && l.status !== 'perdido' && acoes(l, true)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
