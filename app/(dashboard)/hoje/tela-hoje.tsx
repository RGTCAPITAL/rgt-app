'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlarmClock,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Circle,
  CircleCheck,
  CircleDot,
  Copy,
  FileText,
  Hand,
  Inbox,
  Lightbulb,
  MessageCircle,
  Pencil,
  PhoneMissed,
  PhoneOff,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { labelStatus } from '@/lib/leads';
import { fmtTelefone } from '@/lib/formatters';
import { caixaTitulo, devedorCurto } from '@/lib/prospeccao/devedor-curto';
import {
  escolherModelo,
  linkWhatsAppComTexto,
  montarMensagem,
  type DadosLead,
  type ModeloMensagem,
} from '@/lib/crm/mensagem';
import { proximoDepois, type Grupo } from '@/lib/crm/fila-hoje';
import type { ItemHistorico } from '@/lib/crm/historico';
import { Spinner } from '@/components/ui/spinner';
import { IconeWhatsApp } from '@/components/ui/icone-whatsapp';
import { DialogRetorno } from '../crm/dialog-retorno';
import { LeadForm, type DonoOption, type LeadEdit } from '../crm/lead-form';
import { abrirCredor } from '../crm/historico-actions';
import { registrarResultado, type Resultado } from './actions';

export type ItemTela = {
  id: string;
  nome: string;
  grupo: Grupo;
  valor: number | null;
  ente: string | null;
  status: string;
  selo: string | null;
  seloAlerta: boolean;
  semTelefone: boolean;
  /** HH:MM da mudança de etapa de hoje (Feitos). */
  feitoEm: string | null;
};

export type FocoTela = {
  id: string;
  nome: string;
  status: string;
  grupo: Grupo;
  motivo: string;
  recebido: string;
  telefone: string | null;
  temWhatsApp: boolean;
  valorProcesso: number | null;
  valorProposta: number | null;
  enteDevedor: string | null;
  numeroProcesso: string | null;
  tribunal: string | null;
  edicao: LeadEdit;
};

// Valor sempre com centavos (regra da casa, 16/12/2026).
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v: number | null) => (v === null ? null : BRL.format(v));

const horaSP = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * As quatro respostas. Os textos dizem o que acontece depois, pra o
 * estagiário não precisar adivinhar o que o clique faz.
 */
const RESPOSTAS: {
  valor: Resultado;
  tecla: string;
  titulo: string;
  icone: typeof Send;
  depois: (emConversa: boolean) => string;
}[] = [
  {
    valor: 'mandei',
    tecla: '1',
    titulo: 'Mandei, aguardando',
    icone: Send,
    depois: (c) =>
      `${c ? 'Continua na etapa' : 'Vai pra Em contato'} · te lembro amanhã às 14h se ele não responder`,
  },
  {
    valor: 'respondeu',
    tecla: '2',
    titulo: 'Respondeu',
    icone: MessageCircle,
    depois: (c) => `${c ? 'Continua na etapa' : 'Vai pra Em contato'} · abre a conversa`,
  },
  {
    valor: 'nao_atende',
    tecla: '3',
    titulo: 'Não atende',
    icone: PhoneMissed,
    depois: () => 'Fica na sua lista amanhã às 14h pra tentar de novo',
  },
  {
    valor: 'nao_quer',
    tecla: '4',
    titulo: 'Não quer vender',
    icone: Hand,
    depois: () => 'Vai pra Perdido · pergunto o motivo em 1 clique',
  },
];

const MOTIVOS_PERDA = [
  'Não quer vender',
  'Já vendeu pra outra empresa',
  'Prefere esperar o pagamento',
  'Achou que era golpe',
  'Número errado',
];

const EM_CONVERSA = ['em_contato', 'qualificado', 'proposta_enviada'];

function digitando(alvo: EventTarget | null): boolean {
  const el = alvo as HTMLElement | null;
  if (!el) return false;
  return (
    el.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) ||
    !!el.closest('[role="dialog"]')
  );
}

export function TelaHoje({
  agora,
  novos,
  retomar,
  feitos,
  pendentesIds,
  foco,
  modelos,
  pessoaParam,
  donos,
  meuId,
  isAdmin,
  podeTrocarDono,
}: {
  agora: ItemTela[];
  novos: ItemTela[];
  retomar: ItemTela[];
  feitos: ItemTela[];
  pendentesIds: string[];
  foco: FocoTela | null;
  modelos: ModeloMensagem[];
  /** Pasta de outra pessoa (gestão olhando): vai junto em todo link. */
  pessoaParam: string | null;
  donos: DonoOption[];
  meuId: string;
  isAdmin: boolean;
  podeTrocarDono: boolean;
}) {
  const router = useRouter();
  const [pendente, startTransition] = useTransition();
  const [escolha, setEscolha] = useState<{ lead: string; modelo: string } | null>(null);
  const [perguntando, setPerguntando] = useState<string | null>(null);
  const [historico, setHistorico] = useState<{
    lead: string;
    itens: ItemHistorico[] | null;
  } | null>(null);
  const [retornoDe, setRetornoDe] = useState<{ id: string; nome: string } | null>(null);
  const [editando, setEditando] = useState(false);

  const ordem = [...agora, ...novos, ...retomar, ...feitos].map((i) => i.id);
  const href = (id: string | null) => {
    const p = new URLSearchParams();
    if (pessoaParam) p.set('pessoa', pessoaParam);
    if (id) p.set('c', id);
    const q = p.toString();
    return q ? `/hoje?${q}` : '/hoje';
  };
  const ir = (id: string | null) => router.replace(href(id), { scroll: false });

  // Histórico do credor em foco. abrirCredor também registra o "abriu" (uma
  // vez por pessoa por dia), como quando se abre o card no CRM — mas só na
  // própria pasta: gestão vendo a pasta de alguém (?pessoa=) só lê.
  const focoId = foco?.id ?? null;
  const registrarAbertura = !pessoaParam;
  useEffect(() => {
    if (!focoId) return;
    let vivo = true;
    abrirCredor(focoId, registrarAbertura).then((r) => {
      if (vivo) setHistorico({ lead: focoId, itens: r.ok ? r.itens : [] });
    });
    return () => {
      vivo = false;
    };
  }, [focoId, registrarAbertura]);

  // Mensagem pronta: o modelo mais completo que os dados sustentam, ou o que
  // ele escolheu no seletor. Só entram no seletor modelos sem buraco.
  const dados: DadosLead | null = foco
    ? {
        nome: foco.nome,
        valorProposta: foco.valorProposta,
        valorProcesso: foco.valorProcesso,
        numeroProcesso: foco.numeroProcesso,
        enteDevedor: foco.enteDevedor,
      }
    : null;
  const uso = foco?.status === 'novo' ? 'primeiro_contato' : 'retomada';
  const temValor = foco ? (foco.valorProposta ?? foco.valorProcesso) !== null : false;
  const servem = modelos.filter(
    (m) => (!m.requerValor || temValor) && (!m.requerEnte || foco?.enteDevedor?.trim()),
  );
  const padrao = dados ? escolherModelo(modelos, dados, uso) : null;
  const modelo =
    (escolha && escolha.lead === foco?.id && servem.find((m) => m.id === escolha.modelo)) || padrao;
  const mensagem = modelo && dados ? montarMensagem(modelo.texto, dados) : '';
  const linkZap = foco?.telefone && mensagem ? linkWhatsAppComTexto(foco.telefone, mensagem) : null;

  function registrar(resultado: Resultado, motivo?: string) {
    if (!foco || pendente) return;
    if (resultado === 'nao_quer' && !motivo) {
      setPerguntando(foco.id);
      return;
    }
    const atual = foco;
    startTransition(async () => {
      const r = await registrarResultado(atual.id, resultado, motivo);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setPerguntando(null);
      const nome = atual.nome.split(' ')[0];
      const textos: Record<Resultado, string> = {
        mandei: `${nome}: registrado. Te lembro amanhã se ele não responder.`,
        respondeu: `${nome} respondeu: siga a conversa.`,
        nao_atende: `${nome}: tenta de novo amanhã às 14h.`,
        nao_quer: `${nome} foi pra Perdido.`,
      };
      toast.success(textos[resultado]);
      if (resultado === 'respondeu' && r.data?.conversaId) {
        router.push(`/conversas?c=${r.data.conversaId}`);
        return;
      }
      ir(
        proximoDepois(
          pendentesIds.map((id) => ({ credor: { id } })),
          atual.id,
        ),
      );
    });
  }

  // Teclado: ↑/↓ andam na lista, 1–4 respondem, Enter abre o WhatsApp.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || digitando(e.target)) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!ordem.length) return;
        e.preventDefault();
        const i = focoId ? ordem.indexOf(focoId) : -1;
        const j = e.key === 'ArrowDown' ? Math.min(i + 1, ordem.length - 1) : Math.max(i - 1, 0);
        if (ordem[j] && ordem[j] !== focoId) ir(ordem[j]!);
        return;
      }
      if (e.key === 'Escape') setPerguntando(null);
      if (!foco) return;
      if (perguntando === foco.id) {
        const n = Number(e.key);
        if (n >= 1 && n <= MOTIVOS_PERDA.length) registrar('nao_quer', MOTIVOS_PERDA[n - 1]);
        return;
      }
      const resp = RESPOSTAS.find((r) => r.tecla === e.key);
      if (resp) {
        e.preventDefault();
        registrar(resp.valor);
      } else if (e.key === 'Enter' && linkZap && !(e.target as HTMLElement)?.closest('a,button')) {
        window.open(linkZap, '_blank', 'noopener');
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (ordem.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-neutral-200 bg-white px-6 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-neutral-100">
          <Inbox className="size-6 text-neutral-500" />
        </span>
        <p className="text-base font-semibold text-neutral-900">Pasta vazia hoje</p>
        <p className="max-w-sm text-sm text-neutral-500">
          A gestão ainda não mandou credores. Quando mandar, eles aparecem aqui em ordem, com a
          mensagem pronta.
        </p>
      </div>
    );
  }

  const posicao = foco ? pendentesIds.indexOf(foco.id) : -1;
  const emConversa = foco ? EM_CONVERSA.includes(foco.status) : false;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* ── Sua lista ── */}
      <section className="min-w-0 self-start rounded-2xl border border-neutral-200 bg-white lg:sticky lg:top-20 lg:col-span-5 xl:col-span-4">
        <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-neutral-900">Sua lista</h2>
          <span className="hidden items-center gap-1 text-[11px] text-neutral-400 sm:flex">
            <Tecla>
              <ArrowUp className="size-3" />
            </Tecla>
            <Tecla>
              <ArrowDown className="size-3" />
            </Tecla>
            navegar
          </span>
        </div>
        <div className="max-h-[calc(100vh-12rem)] overflow-y-auto px-2 pb-3">
          <GrupoLista titulo="Agora" itens={agora} focoId={focoId} href={href} />
          <GrupoLista titulo="Novos pra você hoje" itens={novos} focoId={focoId} href={href} />
          <GrupoLista titulo="Retomar conversa" itens={retomar} focoId={focoId} href={href} />
          <GrupoLista titulo="Feitos hoje" itens={feitos} focoId={focoId} href={href} />
        </div>
      </section>

      {/* ── Foco ── */}
      {foco && (
        <section className="min-w-0 rounded-2xl border border-neutral-200 bg-white lg:col-span-7 xl:col-span-8">
          <div className="px-5 pt-5 pb-4 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-neutral-500">
                <span className="rounded-md bg-neutral-100 px-2 py-0.5 font-medium text-neutral-800">
                  {labelStatus(foco.status)}
                </span>
                <span>{foco.recebido}</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-neutral-400">
                {posicao >= 0 && (
                  <span>
                    {posicao + 1} de {pendentesIds.length}{' '}
                    {pendentesIds.length === 1 ? 'restante' : 'restantes'}
                  </span>
                )}
                <BotaoSeta
                  rotulo="Anterior"
                  onClick={() => {
                    const i = ordem.indexOf(foco.id);
                    if (i > 0) ir(ordem[i - 1]!);
                  }}
                >
                  <ChevronUp className="size-4" />
                </BotaoSeta>
                <BotaoSeta
                  rotulo="Próximo"
                  onClick={() => {
                    const i = ordem.indexOf(foco.id);
                    if (i < ordem.length - 1) ir(ordem[i + 1]!);
                  }}
                >
                  <ChevronDown className="size-4" />
                </BotaoSeta>
              </div>
            </div>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950">
              {caixaTitulo(foco.nome)}
            </h2>
            <p className="mt-1 flex items-start gap-1.5 text-sm text-neutral-500">
              <Sparkles className="mt-0.5 size-3.5 shrink-0 text-neutral-400" />
              {foco.motivo}
            </p>
          </div>

          {/* Quatro números */}
          <div className="grid grid-cols-2 border-y border-neutral-200 md:grid-cols-4">
            <Numero
              rotulo="Valor do processo"
              valor={brl(foco.valorProcesso)}
              vazio="Sem valor ainda"
            />
            <Numero
              rotulo="Proposta indicativa"
              valor={brl(foco.valorProposta)}
              vazio="Sem proposta ainda"
            />
            <Numero
              rotulo="Devedor"
              valor={devedorCurto(foco.enteDevedor) || null}
              vazio="Não informado"
              pequeno
            />
            <Numero
              rotulo="Telefone"
              valor={foco.telefone ? fmtTelefone(foco.telefone) : null}
              vazio="Sem telefone"
              alerta={!foco.telefone}
              sub={foco.temWhatsApp ? 'tem WhatsApp' : null}
              pequeno
            />
          </div>
          {foco.numeroProcesso && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-neutral-200 px-5 py-2.5 text-xs text-neutral-500 sm:px-6">
              <FileText className="size-3.5 text-neutral-400" />
              <span className="tabular-nums">Processo {foco.numeroProcesso}</span>
              {foco.tribunal && <span>· {foco.tribunal}</span>}
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-[1fr_15rem]">
            <div className="min-w-0 px-5 py-5 sm:px-6">
              {/* 1. Mande a mensagem */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-neutral-900">1. Mande a mensagem</h3>
                {servem.length > 1 && modelo && (
                  <label className="flex items-center gap-1.5 text-xs text-neutral-500">
                    Modelo:
                    <select
                      value={modelo.id}
                      onChange={(e) => setEscolha({ lead: foco.id, modelo: e.target.value })}
                      className="h-7 max-w-52 rounded-md border border-neutral-200 bg-white px-1.5 text-xs text-neutral-800 outline-none focus:border-neutral-900"
                    >
                      {servem.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.nome}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {servem.length <= 1 && modelo && (
                  <span className="text-xs text-neutral-500">Modelo: {modelo.nome}</span>
                )}
              </div>

              <div className="mt-3 rounded-xl bg-[#efeae2] p-3 sm:p-4">
                {mensagem ? (
                  <div className="ml-auto max-w-[92%] rounded-lg rounded-tr-sm bg-[#d9fdd3] px-3.5 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap text-neutral-900 shadow-sm">
                    {mensagem}
                    <div className="mt-1 text-right text-[11px] text-neutral-500">
                      pronto pra enviar
                    </div>
                  </div>
                ) : (
                  <p className="py-4 text-center text-sm text-neutral-600">
                    Nenhum modelo de mensagem serve pra este credor. Peça pra gestão cadastrar um em
                    Administração → Mensagens.
                  </p>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {linkZap ? (
                  <a
                    href={linkZap}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0b0b0c] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-800 active:scale-[0.97]"
                  >
                    <IconeWhatsApp className="size-4" />
                    Abrir no WhatsApp
                    <span className="rounded border border-white/30 px-1 text-[11px] text-white/80">
                      ↵
                    </span>
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-2 rounded-lg bg-neutral-100 px-4 py-2.5 text-sm text-neutral-500">
                    <PhoneOff className="size-4" />
                    {foco.telefone
                      ? 'Sem mensagem pra abrir'
                      : 'Sem telefone: edite os dados do credor'}
                  </span>
                )}
                {mensagem && (
                  <button
                    type="button"
                    onClick={() =>
                      navigator.clipboard
                        .writeText(mensagem)
                        .then(() => toast.success('Texto copiado'))
                        .catch(() => toast.error('Não consegui copiar. Selecione o texto e copie.'))
                    }
                    className="inline-flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-4 py-2.5 text-sm font-medium text-neutral-800 transition hover:border-neutral-400"
                  >
                    <Copy className="size-4" />
                    Copiar texto
                  </button>
                )}
                <span className="ml-auto text-right text-[11px] leading-tight text-neutral-400">
                  Dá pra editar no WhatsApp
                  <br />
                  antes de enviar
                </span>
              </div>

              {/* 2. O que aconteceu? */}
              <h3 className="mt-7 text-sm font-semibold text-neutral-900">2. O que aconteceu?</h3>
              <p className="mt-0.5 text-xs text-neutral-500">
                Um clique registra, agenda o próximo passo e pula pro próximo credor.
              </p>
              {perguntando === foco.id ? (
                <div className="mt-3 rounded-xl border border-neutral-900 p-4">
                  <p className="text-sm font-medium text-neutral-900">
                    Por que ele não quer vender?
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {MOTIVOS_PERDA.map((m, i) => (
                      <button
                        key={m}
                        type="button"
                        disabled={pendente}
                        onClick={() => registrar('nao_quer', m)}
                        className="inline-flex items-center gap-2 rounded-full border border-neutral-200 px-3 py-1.5 text-xs text-neutral-800 transition hover:border-neutral-900 disabled:opacity-50"
                      >
                        <span className="text-[10px] text-neutral-400">{i + 1}</span>
                        {m}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPerguntando(null)}
                    className="mt-3 text-xs text-neutral-500 underline underline-offset-2"
                  >
                    Voltar (Esc)
                  </button>
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {RESPOSTAS.map((r, i) => {
                    const Icone = r.icone;
                    return (
                      <button
                        key={r.valor}
                        type="button"
                        disabled={pendente}
                        onClick={() => registrar(r.valor)}
                        className={cn(
                          'flex flex-col gap-1 rounded-xl border px-4 py-3 text-left transition hover:border-neutral-900 disabled:opacity-50',
                          i === 0
                            ? 'border-neutral-900 ring-1 ring-neutral-900'
                            : 'border-neutral-200',
                        )}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 text-sm font-medium text-neutral-900">
                            {pendente ? <Spinner /> : <Icone className="size-4" />}
                            {r.titulo}
                          </span>
                          <Tecla>{r.tecla}</Tecla>
                        </span>
                        <span className="text-xs text-neutral-500">{r.depois(emConversa)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Lateral */}
            <aside className="border-t border-neutral-200 px-5 py-5 sm:px-6 xl:border-t-0 xl:border-l">
              <h3 className="text-xs font-semibold text-neutral-900">Histórico</h3>
              <Historico itens={historico?.lead === foco.id ? historico.itens : null} />

              <div className="mt-5 rounded-lg bg-neutral-50 p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900">
                  <Lightbulb className="size-3.5" />
                  Se ele perguntar
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                  “É golpe?” → mande o link do site e o nº do processo. A RGT nunca pede dinheiro
                  adiantado.
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                  “Quanto vocês pagam?” → o valor final sai depois da análise do processo; a
                  proposta inicial é uma estimativa.
                </p>
              </div>

              <div className="mt-5 flex flex-col gap-2.5 text-sm">
                <button
                  type="button"
                  onClick={() => setRetornoDe({ id: foco.id, nome: foco.nome })}
                  className="flex items-center gap-2 text-left text-neutral-700 hover:text-neutral-950"
                >
                  <CalendarClock className="size-4 text-neutral-400" />
                  Marcar retorno pra outro dia
                </button>
                <button
                  type="button"
                  onClick={() => setEditando(true)}
                  className="flex items-center gap-2 text-left text-neutral-700 hover:text-neutral-950"
                >
                  <Pencil className="size-4 text-neutral-400" />
                  Editar dados do credor
                </button>
              </div>
            </aside>
          </div>
        </section>
      )}

      <DialogRetorno lead={retornoDe} onFechar={() => setRetornoDe(null)} />
      {editando && foco && (
        <LeadForm
          key={foco.id}
          aberto
          onClose={() => {
            setEditando(false);
            router.refresh();
          }}
          donos={donos}
          meuId={meuId}
          isAdmin={isAdmin}
          podeTrocarDono={podeTrocarDono}
          editando={foco.edicao}
        />
      )}
    </div>
  );
}

// ───────── Pedaços ─────────

function Tecla({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-neutral-200 px-1 text-[11px] text-neutral-500">
      {children}
    </span>
  );
}

function BotaoSeta({
  rotulo,
  onClick,
  children,
}: {
  rotulo: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={rotulo}
      onClick={onClick}
      className="flex size-8 items-center justify-center rounded-md border border-neutral-200 text-neutral-500 transition hover:border-neutral-400 hover:text-neutral-900"
    >
      {children}
    </button>
  );
}

function Numero({
  rotulo,
  valor,
  vazio,
  sub,
  alerta,
  pequeno,
}: {
  rotulo: string;
  valor: string | null;
  vazio: string;
  sub?: string | null;
  alerta?: boolean;
  pequeno?: boolean;
}) {
  return (
    <div className="min-w-0 border-neutral-200 px-5 py-3.5 not-last:border-r sm:px-6 [&:nth-child(2)]:max-md:border-r-0">
      <div className="text-xs text-neutral-500">{rotulo}</div>
      {valor ? (
        <div
          className={cn(
            'mt-1 font-semibold text-neutral-950 tabular-nums',
            pequeno ? 'text-sm' : 'text-lg',
          )}
        >
          {valor}
        </div>
      ) : (
        <div className={cn('mt-1 text-sm', alerta ? 'text-amber-700' : 'text-neutral-400')}>
          {vazio}
        </div>
      )}
      {sub && <div className="mt-0.5 text-xs text-emerald-700">{sub}</div>}
    </div>
  );
}

function GrupoLista({
  titulo,
  itens,
  focoId,
  href,
}: {
  titulo: string;
  itens: ItemTela[];
  focoId: string | null;
  href: (id: string) => string;
}) {
  const router = useRouter();
  if (!itens.length) return null;
  return (
    <div className="mt-3">
      <div className="px-2 pb-1 text-xs text-neutral-500">
        {titulo} <span className="ml-1 text-neutral-400">{itens.length}</span>
      </div>
      <ul className="flex flex-col gap-0.5">
        {itens.map((it) => {
          const ativo = it.id === focoId;
          const feito = it.grupo === 'feitos';
          const sub = [
            devedorCurto(it.ente) || null,
            it.grupo === 'agora' ? 'combinou retorno' : null,
            it.grupo === 'retomar' || feito ? labelStatus(it.status).toLowerCase() : null,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={it.id}>
              <button
                type="button"
                onClick={() => router.replace(href(it.id), { scroll: false })}
                aria-current={ativo ? 'true' : undefined}
                className={cn(
                  'flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2.5 text-left transition',
                  ativo ? 'border-neutral-900 bg-white' : 'border-transparent hover:bg-neutral-50',
                )}
              >
                <IconeItem item={it} ativo={ativo} />
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      'block truncate text-sm font-medium',
                      feito ? 'text-neutral-400 line-through' : 'text-neutral-900',
                    )}
                  >
                    {caixaTitulo(it.nome)}
                  </span>
                  {sub && <span className="block truncate text-xs text-neutral-500">{sub}</span>}
                </span>
                <span className="shrink-0 text-right">
                  <span
                    className={cn(
                      'block text-sm tabular-nums',
                      feito
                        ? 'text-neutral-400'
                        : it.valor === null
                          ? 'text-neutral-400'
                          : 'font-medium text-neutral-900',
                    )}
                  >
                    {it.valor === null ? 'sem valor' : BRL.format(it.valor)}
                  </span>
                  {(feito ? it.feitoEm : it.selo) && (
                    <span
                      className={cn(
                        'block text-xs',
                        !feito && it.seloAlerta ? 'text-amber-700' : 'text-neutral-500',
                        !feito && it.grupo === 'retomar' && it.seloAlerta && 'text-red-600',
                      )}
                    >
                      {feito ? it.feitoEm : it.selo}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function IconeItem({ item, ativo }: { item: ItemTela; ativo: boolean }) {
  const cls = 'mt-0.5 size-4 shrink-0';
  if (item.grupo === 'feitos') return <CircleCheck className={cn(cls, 'text-emerald-600')} />;
  if (item.grupo === 'agora') return <AlarmClock className={cn(cls, 'text-amber-600')} />;
  if (item.grupo === 'retomar')
    return <RotateCcw className={cn(cls, item.seloAlerta ? 'text-red-600' : 'text-neutral-400')} />;
  if (item.semTelefone) return <PhoneOff className={cn(cls, 'text-amber-600')} />;
  return ativo ? (
    <CircleDot className={cn(cls, 'text-neutral-900')} />
  ) : (
    <Circle className={cn(cls, 'text-neutral-300')} />
  );
}

function Historico({ itens }: { itens: ItemHistorico[] | null }) {
  if (itens === null) return <p className="mt-2 text-xs text-neutral-400">Carregando…</p>;
  if (!itens.length) return <p className="mt-2 text-xs text-neutral-400">Nada registrado ainda.</p>;
  return (
    <ol className="mt-2 flex flex-col gap-3">
      {itens.slice(0, 6).map((h, i) => (
        <li key={`${h.quando}-${i}`} className="flex gap-2">
          <span
            className={cn(
              'mt-1.5 size-1.5 shrink-0 rounded-full',
              i === 0 ? 'bg-neutral-900' : 'bg-neutral-300',
            )}
          />
          <span className="min-w-0">
            <span className="block text-xs text-neutral-800">{h.texto}</span>
            <span className="block text-[11px] text-neutral-400">
              {horaSP.format(new Date(h.quando))}
              {h.detalhe ? ` · ${h.detalhe}` : ''}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
