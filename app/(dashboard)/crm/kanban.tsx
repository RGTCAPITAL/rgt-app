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
import { CamposPerda, temProcessoNoDiario } from './campos-perda';
import { DialogRetorno } from './dialog-retorno';
import { DialogDisparo } from './dialog-disparo';
import {
  escolherModelo,
  linkWhatsAppComTexto,
  montarMensagem,
  type ModeloMensagem,
} from '@/lib/crm/mensagem';
import { SeloExemplo } from '@/components/ui/selo-exemplo';
import { Button, buttonVariants } from '@/components/ui/button';
import { ComoFunciona } from '@/components/ui/como-funciona';
import { TOPO } from '@/components/ui/tons';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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

/**
 * Ponto colorido de cada etapa. Cor com significado (limpeza visual,
 * 22/12/2026): verde é ganho, vermelho é perdido; "Proposta enviada" usa a
 * cor da área do CRM, e não o roxo, que é a cor de Operações.
 */
const PONTO_ETAPA: Record<string, string> = {
  novo: 'bg-neutral-400',
  em_contato: 'bg-sky-500',
  qualificado: 'bg-amber-500',
  proposta_enviada: TOPO.crm,
  ganho: 'bg-green-600',
  perdido: 'bg-red-500',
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
  podeMudarEtapa,
  zapDaRgt,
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
  /** Trocar a etapa pela ficha, sem arrastar. O parceiro externo não tem. */
  podeMudarEtapa: boolean;
  /** O botão WhatsApp manda pelo número da RGT? Se não, abre o da própria pessoa. */
  zapDaRgt: boolean;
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
      setModalPerdido({
        leadId,
        nome: lead.nome,
        temProcesso: temProcessoNoDiario(lead.numero_processo),
      });
      setMotivoPerda('');
      setSemOficio(false);
      return;
    }

    // 'ganho' só existe passando pelo formulário de operação — o server rejeita
    // o atalho. Antes o drop era aceito, ia até o servidor e voltava com erro:
    // agora explicamos na hora e apontamos o caminho certo.
    if (novoStatus === 'ganho') {
      if (podeMudarEtapa)
        toast.error('Use o botão “Operação” do cartão.', {
          description: 'O credor vem para cá quando a operação é criada.',
        });
      else
        toast.error('Para marcar como Ganho, use o botão “Operação” do cartão.', {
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

  /**
   * WhatsApp, Retorno e Virar operação. Enquanto o número oficial não existe, o
   * WhatsApp é o de quem atende (wa.me, com a mensagem pronta); com ele, manda
   * pela RGT e o wa.me volta a ser o ícone ao lado.
   */
  function acoes(lead: LeadCard, compacto = false) {
    const zap = linkZapDe(lead);
    const parar = (e: React.MouseEvent) => e.stopPropagation();
    const rotuloZap = zap?.comModelo
      ? 'Abrir no meu WhatsApp com a mensagem pronta'
      : 'Abrir conversa no meu WhatsApp';
    return (
      // No cartão estreito os botões quebram de linha; na tabela, não.
      <div
        className={cn('flex items-center gap-1.5', compacto ? 'flex-nowrap' : 'flex-wrap')}
        onClick={parar}
      >
        {zapDaRgt ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setLeadDisparo({ id: lead.id, nome: lead.nome })}
            className={cn('h-7 px-2.5', !compacto && 'flex-1')}
          >
            <MessageCircle className="size-3.5" />
            WhatsApp
          </Button>
        ) : zap ? (
          <a
            href={zap.href}
            target="_blank"
            rel="noopener noreferrer"
            draggable={false}
            title={rotuloZap}
            className={cn(
              buttonVariants({ variant: 'outline', size: 'xs' }),
              'h-7 px-2.5',
              !compacto && 'flex-1',
            )}
          >
            <IconeWhatsApp className="size-3.5 text-[#25D366]" />
            WhatsApp
          </a>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setEditandoLead(paraEdicao(lead))}
            className={cn('h-7 px-2.5', !compacto && 'flex-1')}
          >
            <PhoneOff className="size-3.5" />
            Pôr telefone
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => setLeadRetorno({ id: lead.id, nome: lead.nome })}
          className="h-7 px-2.5"
        >
          <CalendarPlus className="size-3.5" />
          Retorno
        </Button>
        {/* wa.me abre a conversa no WhatsApp do próprio celular, como pessoa:
            não depende da Meta nem de modelo aprovado. */}
        {zapDaRgt && zap && (
          <a
            href={zap.href}
            target="_blank"
            rel="noopener noreferrer"
            draggable={false}
            title={rotuloZap}
            aria-label={rotuloZap}
            className={cn(
              buttonVariants({ variant: 'outline', size: 'icon-xs' }),
              'size-7 text-[#25D366] hover:text-[#128C7E]',
            )}
          >
            <IconeWhatsApp className="size-3.5" />
          </a>
        )}
        {(lead.status === 'qualificado' || lead.status === 'proposta_enviada') && (
          <a
            href={`/operacoes/nova?lead_id=${lead.id}`}
            draggable={false}
            title="Virar operação"
            className={cn(buttonVariants({ size: 'xs' }), 'h-7 px-2.5')}
          >
            Operação
            <ArrowRight className="size-3.5" />
          </a>
        )}
      </div>
    );
  }

  /** O nome abre o credor com Tab e Enter, para quem não usa o mouse. */
  function peloTeclado(lead: LeadCard) {
    if (!podeMudarEtapa) return {};
    return {
      role: 'button',
      tabIndex: 0,
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        setEditandoLead(paraEdicao(lead));
      },
    };
  }

  function avatar(lead: LeadCard) {
    return lead.dono?.nome ? (
      <span
        title={`Responsável: ${lead.dono.nome}`}
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-neutral-800 text-xs font-semibold text-white"
      >
        {iniciais(lead.dono.nome)}
      </span>
    ) : (
      <span
        title="Sem dono"
        className="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-neutral-300 text-xs text-neutral-500"
      >
        ?
      </span>
    );
  }

  /**
   * Cartão: nome + dono, valor, devedor, selos (só quando há algo) e as ações.
   * As ações ficam sempre à vista (limpeza visual, 22/12/2026): antes só
   * apareciam com o mouse em cima, e quem não sabe disso nunca as achava.
   */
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
          'group relative cursor-grab rounded-lg bg-white px-3.5 py-3 shadow-sm ring-1 ring-neutral-200 transition-shadow hover:shadow-md hover:ring-neutral-300 active:cursor-grabbing',
          movendoId === lead.id && 'pointer-events-none animate-pulse opacity-50',
        )}
      >
        {barraVermelha && (
          <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-r bg-red-500" />
        )}
        <div className="flex items-center gap-2">
          <span
            title={lead.nome}
            className="min-w-0 flex-1 truncate text-sm font-semibold text-neutral-900"
            {...peloTeclado(lead)}
          >
            {caixaTitulo(lead.nome)}
          </span>
          {lead.is_exemplo && <SeloExemplo />}
          {avatar(lead)}
        </div>
        {/* Valor numa linha só dele: com o devedor do lado, um dos dois era cortado.
            "proposta" à vista diz de onde vem o número (antes só no mouse). */}
        <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
          {valor !== null ? (
            <>
              <span className="text-sm font-semibold whitespace-nowrap text-neutral-900">
                {BRL.format(valor)}
              </span>
              {lead.valor_proposta_indicativa !== null && (
                <span className="text-xs text-neutral-500">proposta</span>
              )}
            </>
          ) : (
            <span className="text-sm text-neutral-500">sem valor</span>
          )}
        </div>
        <div
          title={lead.ente_devedor ?? undefined}
          className={cn(
            'mt-0.5 truncate text-sm',
            devedor ? 'text-neutral-600' : 'text-neutral-500',
          )}
        >
          {devedor || 'Devedor não informado'}
        </div>
        {selos.length > 0 && (
          <div className="mt-2 flex min-w-0 flex-wrap gap-1.5">
            {selos.map((s) => (
              <span
                key={s.texto}
                className={cn(
                  'inline-flex min-w-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1',
                  TOM_SELO[s.tom],
                )}
              >
                <s.icone className="size-3.5 shrink-0" />
                <span className="truncate">{s.texto}</span>
              </span>
            ))}
          </div>
        )}
        <div className="mt-3 border-t border-neutral-100 pt-3">{acoes(lead)}</div>
      </div>
    );
  }

  const resumoMes = resumoFechadosDoMes(fechados, agora);
  const perdidosAntigos =
    fechados.filter((l) => l.status === 'perdido').length - resumoMes.perdidos.length;
  const mes = MES_CURTO.format(new Date(`${agora.hoje}T12:00:00Z`));
  const verNaLista = (etapa: StatusLead) => mudarUrl({ etapa, modo: 'lista', fechado: 'mes' });

  return (
    <div>
      {erro && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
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
          peloTeclado={peloTeclado}
          podeMudarEtapa={podeMudarEtapa}
        />
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-[repeat(4,minmax(0,1fr))_190px]">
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
                  'flex min-h-[50vh] min-w-0 flex-col rounded-xl bg-neutral-100/70 p-2 ring-1 ring-transparent transition-colors',
                  dragOverCol === col.value && 'bg-neutral-200/70 ring-neutral-900',
                  foraDoFiltro && 'opacity-50',
                )}
              >
                <div className="px-2 pt-1.5 pb-3">
                  <div className="flex items-center gap-2">
                    <span className={cn('size-2.5 rounded-full', PONTO_ETAPA[col.value])} />
                    <span className="text-sm font-semibold text-neutral-900">{col.label}</span>
                    <span className="text-sm text-neutral-500 tabular-nums">
                      {daCol.length.toLocaleString('pt-BR')}
                    </span>
                  </div>
                  {/* Soma da coluna: o valor sozinho, sem rótulo (proposta ou, sem
                      ela, o do processo, como no cartão). */}
                  <div className="mt-1 text-sm whitespace-nowrap tabular-nums">
                    {comValor ? (
                      <span className="font-medium text-neutral-700">{BRL.format(soma)}</span>
                    ) : (
                      <span className="text-neutral-500">sem valor</span>
                    )}
                  </div>
                </div>
                <div className="space-y-2">
                  {daCol.length === 0 ? (
                    // Rótulo curto: "Novo credor" e "Importar" já estão no topo.
                    <div className="rounded-lg border border-dashed border-neutral-300 px-3 py-8 text-center text-sm text-neutral-500">
                      {foraDoFiltro
                        ? 'Fora do filtro'
                        : filtrando
                          ? 'Nada nesse filtro'
                          : col.value === 'novo'
                            ? 'Nenhum credor novo'
                            : 'Arraste cartões aqui'}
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
                      className="flex h-9 w-full items-center justify-center gap-1.5 rounded-md text-sm font-medium text-neutral-700 hover:bg-neutral-200/60 hover:text-neutral-900"
                    >
                      {aberta ? (
                        <>
                          <ChevronUp className="size-4" />
                          mostrar menos
                        </>
                      ) : (
                        <>
                          <ChevronDown className="size-4" />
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
          <div className="flex min-w-0 flex-col gap-4 md:col-span-2 xl:col-span-1">
            <div
              onDragOver={(e) => onDragOver(e, 'ganho')}
              onDragLeave={onDragLeave}
              onDrop={(e) => onDrop(e, 'ganho')}
              className={cn(
                'rounded-xl border border-dashed border-neutral-300 p-4 transition-colors',
                dragOverCol === 'ganho' && 'border-neutral-900 bg-neutral-100',
              )}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
                <span className="size-2.5 shrink-0 rounded-full bg-green-600" />
                {/* Aqui o credor ainda nem recebeu o preço: "Ganho" enganava
                    (29/12/2026). O parceiro externo continua como estava. */}
                {podeMudarEtapa ? 'Viraram operação' : 'Ganho'}
                <span className="font-normal text-neutral-500 tabular-nums">
                  {resumoMes.ganhos.length}
                </span>
                <span className="ml-auto text-xs font-normal text-neutral-500">{mes}</span>
              </div>
              <div className="mt-1 text-sm whitespace-nowrap tabular-nums">
                {resumoMes.ganhos.length ? (
                  <span className="font-semibold text-green-700">
                    {BRL.format(resumoMes.valorGanhos)}
                  </span>
                ) : (
                  <span className="text-neutral-500">nenhum neste mês</span>
                )}
              </div>
              {resumoMes.ganhos.length > 0 && (
                <ul className="mt-3 space-y-1.5 text-sm text-neutral-700">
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
                        <span className="text-neutral-500 tabular-nums">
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
                        className="text-sm font-medium text-sky-700 hover:underline"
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
                'rounded-xl border border-dashed border-neutral-300 p-4 transition-colors',
                dragOverCol === 'perdido' && 'border-red-500 bg-red-50',
              )}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
                <span className="size-2.5 rounded-full bg-red-500" />
                Perdido
                <span className="font-normal text-neutral-500 tabular-nums">
                  {resumoMes.perdidos.length}
                </span>
                <span className="ml-auto text-xs font-normal text-neutral-500">{mes}</span>
              </div>
              {resumoMes.motivos.length ? (
                <ul className="mt-3 space-y-1.5 text-sm text-neutral-700">
                  {resumoMes.motivos.slice(0, 4).map(([motivo, n]) => (
                    <li key={motivo} className="flex justify-between gap-2">
                      <span className="truncate" title={motivo}>
                        {motivo}
                      </span>
                      <span className="text-neutral-500 tabular-nums">{n}</span>
                    </li>
                  ))}
                  <li>
                    <button
                      type="button"
                      onClick={() => verNaLista('perdido')}
                      className="text-sm font-medium text-sky-700 hover:underline"
                    >
                      Ver na lista
                    </button>
                  </li>
                </ul>
              ) : (
                <div className="mt-1 text-sm text-neutral-500">nenhum neste mês</div>
              )}
              {podeMudarEtapa && perdidosAntigos > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    mudarUrl({ etapa: 'perdido', modo: 'lista', fechado: null, visao: null })
                  }
                  className="mt-1.5 text-sm font-medium text-sky-700 hover:underline"
                >
                  Ver todos os perdidos
                </button>
              )}
            </div>

            {/* A única frase fixa do CRM: como fechar. O porquê do Ganho vai no
                "Como fechar", que abre com clique (nada de passar o mouse). */}
            <div className="rounded-xl bg-neutral-100/70 p-4 text-sm text-neutral-700">
              <p className="flex items-start gap-2">
                <MousePointer2 className="mt-0.5 size-4 shrink-0 text-neutral-500" />
                {podeMudarEtapa
                  ? 'Arraste o cartão, ou abra o credor e troque a etapa.'
                  : 'Arraste o cartão para Ganho ou Perdido.'}
              </p>
              <ComoFunciona titulo="Como fechar" className="mt-3">
                {podeMudarEtapa
                  ? 'Perdido pede o motivo. Para virar operação, use o botão “Operação” do cartão.'
                  : 'Perdido pede o motivo. Ganho é pelo botão “Operação” do cartão: o credor só vira ganho quando a operação é criada.'}
              </ComoFunciona>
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
          // O "Abrir" de um aviso troca o credor com a janela aberta: sem a chave,
          // os dados e a etapa de um seriam gravados no outro.
          key={editandoLead.id}
          aberto={true}
          onClose={fecharEdicao}
          donos={donos}
          meuId={meuId}
          isAdmin={isAdmin}
          podeTrocarDono={podeTrocarDono}
          podeMudarEtapa={podeMudarEtapa}
          editando={editandoLead}
        />
      )}

      <Dialog open={!!modalPerdido} onOpenChange={(open) => !open && setModalPerdido(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Marcar como perdido</DialogTitle>
          </DialogHeader>

          <p className="text-sm text-neutral-700">
            Credor: <strong className="text-neutral-900">{modalPerdido?.nome}</strong>
          </p>

          <CamposPerda
            id="motivo-perda"
            motivo={motivoPerda}
            onMotivo={setMotivoPerda}
            semOficio={semOficio}
            onSemOficio={setSemOficio}
            temProcesso={modalPerdido?.temProcesso ?? false}
          />

          <DialogFooter>
            <Button variant="ghost" onClick={() => setModalPerdido(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={confirmarPerda}>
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
  peloTeclado,
  podeMudarEtapa,
}: {
  leads: LeadCard[];
  agora: Agora;
  filtrando: boolean;
  abrir: (l: LeadCard) => void;
  acoes: (l: LeadCard, compacto?: boolean) => React.ReactNode;
  avatar: (l: LeadCard) => React.ReactNode;
  peloTeclado: (l: LeadCard) => React.HTMLAttributes<HTMLElement>;
  podeMudarEtapa: boolean;
}) {
  if (!leads.length)
    return (
      <div className="rounded-xl border border-dashed border-neutral-300 px-4 py-10 text-center text-sm text-neutral-500">
        {filtrando ? 'Nenhum credor com esses filtros.' : 'Nenhum credor ainda.'}
      </div>
    );
  return (
    <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-neutral-200 text-left text-sm text-neutral-500">
            <th className="px-4 py-3 font-medium">Credor</th>
            <th className="px-4 py-3 font-medium">Etapa</th>
            <th className="px-4 py-3 font-medium">Devedor</th>
            <th className="px-4 py-3 text-right font-medium">Valor</th>
            <th className="px-4 py-3 font-medium">Atenção</th>
            <th className="px-4 py-3 font-medium">Entrou</th>
            <th className="px-4 py-3" />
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
                <td className={cn('px-4 py-3', barraVermelha && 'shadow-[inset_3px_0_0_#ef4444]')}>
                  <div className="flex max-w-72 items-center gap-2">
                    {avatar(l)}
                    <span
                      className="truncate font-medium text-neutral-900"
                      title={l.nome}
                      {...peloTeclado(l)}
                    >
                      {caixaTitulo(l.nome)}
                    </span>
                    {l.is_exemplo && <SeloExemplo />}
                  </div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5 text-neutral-700">
                    <span className={cn('size-2 rounded-full', PONTO_ETAPA[l.status])} />
                    {labelStatus(l.status)}
                  </span>
                  {/* A linha inteira abre o credor: o clique sobe até ela. */}
                  {l.status === 'perdido' && podeMudarEtapa && (
                    <button
                      type="button"
                      className="ml-3 text-sm font-medium text-sky-700 hover:underline"
                    >
                      Trazer de volta
                    </button>
                  )}
                  {l.status === 'perdido' && l.motivo_perda && (
                    <div
                      className="max-w-56 truncate text-sm text-neutral-600"
                      title={l.motivo_perda}
                    >
                      {l.motivo_perda}
                    </div>
                  )}
                </td>
                <td
                  className="max-w-56 truncate px-4 py-3 text-neutral-700"
                  title={l.ente_devedor ?? undefined}
                >
                  {linhaDevedor(l) || '—'}
                </td>
                <td
                  className={cn(
                    'px-4 py-3 text-right whitespace-nowrap tabular-nums',
                    valor !== null ? 'font-semibold text-neutral-900' : 'text-neutral-500',
                  )}
                >
                  {valor !== null ? BRL.format(valor) : 'sem valor'}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    {selos.map((s) => (
                      <span
                        key={s.texto}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1',
                          TOM_SELO[s.tom],
                        )}
                      >
                        <s.icone className="size-3.5" />
                        {s.texto}
                      </span>
                    ))}
                  </div>
                </td>
                <td
                  className="px-4 py-3 whitespace-nowrap text-neutral-500 tabular-nums"
                  title={`Entrou no CRM em ${dataSP.format(new Date(l.created_at))}`}
                >
                  {diaMesSP.format(new Date(l.created_at))}
                </td>
                <td className="px-4 py-3">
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
