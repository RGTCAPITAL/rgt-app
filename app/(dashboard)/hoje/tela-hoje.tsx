'use client';

import { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlarmClock,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Briefcase,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Circle,
  CircleDot,
  Copy,
  FileText,
  Hand,
  Inbox,
  MessageCircle,
  Pencil,
  PhoneMissed,
  PhoneOff,
  RotateCcw,
  Send,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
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
import type { EsperaOperacao } from '@/lib/crm/operacao-hoje';
import type { TipoFeito } from '@/lib/crm/registro-hoje';
import type { Regua } from '@/lib/crm/regua';
import { Spinner } from '@/components/ui/spinner';
import { Button, buttonVariants } from '@/components/ui/button';
import { ComoFunciona, type TopicoAjuda } from '@/components/ui/como-funciona';
import { IconeWhatsApp } from '@/components/ui/icone-whatsapp';
import { DialogRetorno } from '../crm/dialog-retorno';
import { LeadForm, type DonoOption, type LeadEdit } from '../crm/lead-form';
import { abrirCredor } from '../crm/historico-actions';
import { desfazerRegistro, registrarResultado, type Resultado } from './actions';
import { ReguaCompleta, ReguaMini } from './regua-credor';

/** O último registro de hoje: "Mensagem enviada", 18:36. */
type FeitoTela = { tipo: TipoFeito; texto: string; hora: string };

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
  regua: Regua;
  /** Só em "Trabalhados hoje". */
  feito: FeitoTela | null;
  /** O que a operação espera da pessoa (só em "Operações esperando você"). */
  espera: string | null;
};

export type FocoTela = {
  id: string;
  nome: string;
  status: string;
  grupo: Grupo;
  motivo: string;
  regua: Regua;
  feito: FeitoTela | null;
  /** O último registro foi um clique de quem está olhando. */
  podeDesfazer: boolean;
  /** A operação em que o credor virou, e o que ela espera agora. */
  operacao: { id: string; espera: EsperaOperacao | null } | null;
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
 * estagiário não precisar adivinhar o que o clique faz. Desde a limpeza
 * visual (22/12/2026) o "depois" mora no "Como funciona" do passo 2, e não
 * embaixo de cada botão: o aviso depois do clique já repete o essencial.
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

/**
 * "Como funciona" do passo 2: o botão do WhatsApp, o que cada resposta faz
 * depois do clique (depende de o credor já estar em conversa) e os atalhos.
 */
function topicosPasso2(emConversa: boolean): TopicoAjuda[] {
  return [
    {
      titulo: 'Abrir no WhatsApp',
      texto: 'Abre a conversa com o texto pronto. Dá pra editar no WhatsApp antes de enviar.',
    },
    {
      titulo: 'O que aconteceu?',
      texto:
        'Depois, um clique numa das 4 respostas abaixo registra, agenda o próximo passo e pula pro próximo credor.',
    },
    ...RESPOSTAS.map((r) => ({ titulo: r.titulo, texto: `${r.depois(emConversa)}.` })),
    {
      titulo: 'Clicou errado?',
      texto:
        'Desfazer volta o credor para como estava e cancela o retorno que o clique criou. Ou clique na resposta certa: ela troca a anterior.',
    },
    {
      titulo: 'Atalhos do teclado',
      texto: 'Setas ↑ ↓ andam na lista, teclas 1 a 4 respondem e Enter abre o WhatsApp.',
    },
  ];
}

/** Respostas prontas pras perguntas que o credor mais faz. */
const SE_ELE_PERGUNTAR: TopicoAjuda[] = [
  {
    titulo: '“É golpe?”',
    texto: 'Mande o link do site e o nº do processo. A RGT nunca pede dinheiro adiantado.',
  },
  {
    titulo: '“Quanto vocês pagam?”',
    texto: 'O valor final sai depois da análise do processo; a proposta inicial é uma estimativa.',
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

/** A resposta que já foi dada hoje fica marcada; sem registro, nenhuma. */
const RESPOSTA_DE: Partial<Record<TipoFeito, Resultado>> = {
  mensagem: 'mandei',
  respondeu: 'respondeu',
  nao_atende: 'nao_atende',
  perdido: 'nao_quer',
};

const DESFAZER_MS = 10_000;
/** Um aviso por credor: o Desfazer é sempre do último clique dele. */
const avisoDe = (id: string) => `hoje-${id}`;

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
  operacoes,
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
  operacoes: ItemTela[];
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
  // Sobe quando o registro muda e a tela fica no mesmo credor: relê o histórico.
  const [versao, setVersao] = useState(0);

  const ordem = [...agora, ...operacoes, ...novos, ...retomar, ...feitos].map((i) => i.id);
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
  }, [focoId, registrarAbertura, versao]);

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
  // Virou operação: não há mensagem na tela, e o Enter abre a operação.
  const virouOperacao = foco?.status === 'ganho';
  const linkZap =
    foco?.telefone && mensagem && !virouOperacao
      ? linkWhatsAppComTexto(foco.telefone, mensagem)
      : null;

  /** Volta o último clique, do aviso ou do próprio credor. */
  function desfazer(id: string, nome: string) {
    toast.dismiss(avisoDe(id));
    startTransition(async () => {
      const r = await desfazerRegistro(id);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(`Desfeito: ${nome} voltou para como estava.`);
      setVersao((v) => v + 1);
      router.push(href(id), { scroll: false });
    });
  }

  function registrar(resultado: Resultado, motivo?: string) {
    // Credor que virou operação continua por ela, não por estas respostas.
    if (!foco || pendente || virouOperacao) return;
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
      const nome = caixaTitulo(atual.nome).split(' ')[0];
      const textos: Record<Resultado, string> = {
        mandei: `${nome}: registrado. Te lembro amanhã se ele não responder.`,
        respondeu: `${nome} respondeu: siga a conversa.`,
        nao_atende: `${nome}: tenta de novo amanhã às 14h.`,
        nao_quer: `${nome} foi pra Perdido.`,
      };
      toast.success(textos[resultado], {
        id: avisoDe(atual.id),
        duration: DESFAZER_MS,
        action: { label: 'Desfazer', onClick: () => desfazer(atual.id, nome ?? '') },
      });
      if (resultado === 'respondeu' && r.data?.conversaId) {
        router.push(`/conversas?c=${r.data.conversaId}`);
        return;
      }
      const proximo = proximoDepois(
        pendentesIds.map((id) => ({ credor: { id } })),
        atual.id,
      );
      if (!proximo) setVersao((v) => v + 1);
      ir(proximo);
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
      } else if (e.key === 'Enter' && !(e.target as HTMLElement)?.closest('a,button')) {
        if (linkZap) window.open(linkZap, '_blank', 'noopener');
        else if (virouOperacao && foco.operacao) router.push(`/operacoes/${foco.operacao.id}`);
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
        <p className="max-w-sm text-sm text-neutral-700">A gestão ainda não mandou credores.</p>
      </div>
    );
  }

  const marcada = foco?.feito ? RESPOSTA_DE[foco.feito.tipo] : undefined;
  const posicao = foco ? pendentesIds.indexOf(foco.id) : -1;
  const emConversa = foco ? EM_CONVERSA.includes(foco.status) : false;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* ── Sua lista ── */}
      <section className="min-w-0 self-start rounded-2xl border border-neutral-200 bg-white lg:sticky lg:top-20 lg:col-span-5 xl:col-span-4">
        <div className="flex items-center justify-between border-b border-neutral-100 px-5 py-4">
          <h2 className="text-base font-semibold text-neutral-900">Sua lista</h2>
          <span className="hidden items-center gap-1 text-xs text-neutral-500 sm:flex">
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
          <GrupoLista
            titulo={pessoaParam ? 'Operações esperando' : 'Operações esperando você'}
            itens={operacoes}
            focoId={focoId}
            href={href}
          />
          <GrupoLista titulo="Novos pra você hoje" itens={novos} focoId={focoId} href={href} />
          <GrupoLista titulo="Retomar conversa" itens={retomar} focoId={focoId} href={href} />
          <GrupoLista titulo="Trabalhados hoje" itens={feitos} focoId={focoId} href={href} />
        </div>
      </section>

      {/* ── Foco ── */}
      {foco && (
        <section className="min-w-0 self-start rounded-2xl border border-neutral-200 bg-white lg:col-span-7 xl:col-span-8">
          <div className="px-5 pt-5 pb-5 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 text-sm text-neutral-600 first-letter:uppercase">
                {foco.recebido}
              </p>
              <div className="flex items-center gap-2 text-sm text-neutral-500">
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
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-neutral-950">
              {caixaTitulo(foco.nome)}
            </h2>
            {foco.motivo && !virouOperacao && (
              <p className="mt-1.5 flex items-start gap-1.5 text-sm text-neutral-700">
                <Sparkles className="mt-0.5 size-3.5 shrink-0 text-neutral-400" />
                {foco.motivo}
              </p>
            )}
            <ReguaCompleta regua={foco.regua} className="mt-4 max-w-xl" />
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
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-neutral-200 px-5 py-3 text-sm text-neutral-600 sm:px-6">
              <FileText className="size-4 text-neutral-400" />
              <span className="tabular-nums">Processo {foco.numeroProcesso}</span>
              {foco.tribunal && <span>· {foco.tribunal}</span>}
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-[1fr_15rem]">
            {virouOperacao ? (
              <CaixaOperacao operacao={foco.operacao} />
            ) : (
              <div className="min-w-0 px-5 py-6 sm:px-6">
                {/* 1. Mande a mensagem */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-neutral-900">1. Mande a mensagem</h3>
                  {servem.length > 1 && modelo && (
                    <label className="flex items-center gap-2 text-sm text-neutral-500">
                      Modelo
                      <select
                        value={modelo.id}
                        onChange={(e) => setEscolha({ lead: foco.id, modelo: e.target.value })}
                        className="h-9 max-w-64 rounded-md border border-neutral-200 bg-white px-2 text-sm text-neutral-800 outline-none focus:border-neutral-900"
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
                    <span className="text-sm text-neutral-600">Modelo: {modelo.nome}</span>
                  )}
                </div>

                <div className="mt-4 rounded-xl bg-[#efeae2] p-3 sm:p-4">
                  {mensagem ? (
                    <div className="ml-auto max-w-[92%] rounded-lg rounded-tr-sm bg-[#d9fdd3] px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-neutral-900 shadow-sm">
                      {mensagem}
                      <div className="mt-1 text-right text-xs text-neutral-500">
                        pronto pra enviar
                      </div>
                    </div>
                  ) : (
                    <p className="py-4 text-center text-sm text-neutral-700">
                      Nenhum modelo de mensagem serve pra este credor. Peça um à gestão.
                    </p>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  {linkZap ? (
                    <a
                      href={linkZap}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(buttonVariants({ size: 'lg' }), 'gap-2 font-semibold')}
                    >
                      <IconeWhatsApp className="size-4" />
                      Abrir no WhatsApp
                      <span className="rounded border border-white/30 px-1 text-xs text-white">
                        ↵
                      </span>
                    </a>
                  ) : (
                    <span
                      className={cn(
                        'inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm',
                        foco.telefone
                          ? 'bg-neutral-100 text-neutral-700'
                          : 'bg-amber-50 font-medium text-amber-800',
                      )}
                    >
                      <PhoneOff className="size-4" />
                      {foco.telefone
                        ? 'Sem mensagem pra abrir'
                        : 'Sem telefone: edite os dados do credor'}
                    </span>
                  )}
                  {mensagem && (
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      className="gap-2"
                      onClick={() =>
                        navigator.clipboard
                          .writeText(mensagem)
                          .then(() => toast.success('Texto copiado'))
                          .catch(() =>
                            toast.error('Não consegui copiar. Selecione o texto e copie.'),
                          )
                      }
                    >
                      <Copy className="size-4" />
                      Copiar texto
                    </Button>
                  )}
                </div>

                {/* 2. O que aconteceu? */}
                <h3 className="mt-8 text-base font-semibold text-neutral-900">
                  2. O que aconteceu?
                </h3>
                {foco.feito && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-neutral-100 px-4 py-3">
                    <span className="flex items-center gap-2 text-sm text-neutral-900">
                      <IconeFeito tipo={foco.feito.tipo} className="size-4 text-[#0e7c86]" />
                      <span>
                        <strong className="font-semibold">{foco.feito.texto}</strong>
                        {/* "Retorno marcado para 28/12 hoje às 18:36" confundia. */}
                        {foco.feito.tipo === 'retorno' ? ' · registrado hoje às ' : ' hoje às '}
                        {foco.feito.hora}
                      </span>
                    </span>
                    {foco.podeDesfazer && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={pendente}
                        onClick={() => desfazer(foco.id, caixaTitulo(foco.nome).split(' ')[0]!)}
                      >
                        {pendente ? <Spinner /> : <Undo2 className="size-4" />}
                        Desfazer
                      </Button>
                    )}
                  </div>
                )}
                {perguntando === foco.id ? (
                  <div className="mt-4 rounded-xl border border-neutral-900 p-5">
                    <p className="text-base font-medium text-neutral-900">
                      Por que ele não quer vender?
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {MOTIVOS_PERDA.map((m, i) => (
                        <button
                          key={m}
                          type="button"
                          disabled={pendente}
                          onClick={() => registrar('nao_quer', m)}
                          className="inline-flex items-center gap-2 rounded-full border border-neutral-200 px-3.5 py-2 text-sm text-neutral-800 transition hover:border-neutral-900 disabled:opacity-50"
                        >
                          <span className="text-xs text-neutral-500">{i + 1}</span>
                          {m}
                        </button>
                      ))}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-4"
                      onClick={() => setPerguntando(null)}
                    >
                      Voltar (Esc)
                    </Button>
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {RESPOSTAS.map((r) => {
                      const Icone = r.icone;
                      return (
                        <button
                          key={r.valor}
                          type="button"
                          disabled={pendente}
                          onClick={() => registrar(r.valor)}
                          className={cn(
                            'flex items-center justify-between gap-3 rounded-xl border p-4 text-left transition hover:border-neutral-900 disabled:opacity-50',
                            r.valor === marcada
                              ? 'border-neutral-900 ring-1 ring-neutral-900'
                              : 'border-neutral-200',
                          )}
                        >
                          <span className="flex items-center gap-2.5 text-base font-medium text-neutral-900">
                            {pendente ? <Spinner /> : <Icone className="size-4" />}
                            {r.titulo}
                          </span>
                          <Tecla>{r.tecla}</Tecla>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* O que cada botão faz (antes, uma linha cinza embaixo de cada
                  um) e as teclas: abre com clique, não com o mouse em cima. */}
                <ComoFunciona className="mt-4" topicos={topicosPasso2(emConversa)} />
              </div>
            )}

            {/* Lateral */}
            <aside className="border-t border-neutral-200 px-5 py-6 sm:px-6 xl:border-t-0 xl:border-l">
              <h3 className="text-base font-semibold text-neutral-900">Histórico</h3>
              <Historico itens={historico?.lead === foco.id ? historico.itens : null} />

              {/* Respostas prontas: fechadas, abrem com um clique (limpeza
                  visual, 22/12/2026). Antes era uma caixa sempre aberta. */}
              <ComoFunciona titulo="Se ele perguntar" className="mt-6" topicos={SE_ELE_PERGUNTAR} />

              <div className="mt-6 flex flex-col gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto justify-start gap-2 py-2 text-left whitespace-normal"
                  onClick={() => setRetornoDe({ id: foco.id, nome: foco.nome })}
                >
                  <CalendarClock className="size-4 text-neutral-500" />
                  Marcar retorno pra outro dia
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto justify-start gap-2 py-2 text-left whitespace-normal"
                  onClick={() => setEditando(true)}
                >
                  <Pencil className="size-4 text-neutral-500" />
                  Editar dados do credor
                </Button>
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
    <span className="inline-flex h-6 min-w-6 items-center justify-center rounded border border-neutral-200 px-1 text-xs text-neutral-600">
      {children}
    </span>
  );
}

/** Ícone + palavra: só a seta não diz o que faz (limpeza visual, 22/12/2026). */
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
    <Button type="button" variant="outline" size="sm" onClick={onClick}>
      {children}
      {rotulo}
    </Button>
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
    <div className="min-w-0 border-neutral-200 px-5 py-4 not-last:border-r sm:px-6 [&:nth-child(2)]:max-md:border-r-0">
      <div className="text-sm text-neutral-500">{rotulo}</div>
      {valor ? (
        <div
          className={cn(
            'mt-1 font-semibold text-neutral-950 tabular-nums',
            pequeno ? 'text-base' : 'text-lg',
          )}
        >
          {valor}
        </div>
      ) : (
        <div
          className={cn('mt-1 text-sm', alerta ? 'font-medium text-amber-700' : 'text-neutral-500')}
        >
          {vazio}
        </div>
      )}
      {sub && <div className="mt-0.5 text-sm text-green-700">{sub}</div>}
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
    <div className="mt-4">
      <div className="px-3 pb-1.5 text-sm font-medium text-neutral-700">
        {titulo} <span className="ml-1 font-normal text-neutral-500">{itens.length}</span>
      </div>
      <ul className="flex flex-col gap-1">
        {itens.map((it) => {
          const ativo = it.id === focoId;
          // Uma linha só: o que foi feito hoje, o que a operação espera, ou o
          // devedor. À direita, embaixo do valor: a hora ou o selo.
          const sub = it.feito?.texto ?? it.espera ?? devedorCurto(it.ente);
          const direita = it.feito?.hora ?? it.selo;
          return (
            <li key={it.id}>
              <button
                type="button"
                onClick={() => router.replace(href(it.id), { scroll: false })}
                aria-current={ativo ? 'true' : undefined}
                className={cn(
                  'flex w-full items-start gap-3 rounded-xl border px-3 py-3 text-left transition',
                  ativo ? 'border-neutral-900 bg-white' : 'border-transparent hover:bg-neutral-50',
                )}
              >
                <IconeItem item={it} ativo={ativo} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-3 text-sm">
                    <span className="min-w-0 flex-1 truncate font-medium text-neutral-900">
                      {caixaTitulo(it.nome)}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 tabular-nums',
                        it.valor === null ? 'text-neutral-600' : 'font-medium text-neutral-900',
                      )}
                    >
                      {it.valor === null ? 'sem valor' : BRL.format(it.valor)}
                    </span>
                  </span>
                  {/* Fora da linha do valor: ali "Juntar documentos e certidões" cortava. */}
                  {(sub || direita) && (
                    <span className="flex items-baseline gap-3 text-xs">
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate',
                          it.espera ? 'font-medium text-[#6d3fc8]' : 'text-neutral-600',
                        )}
                      >
                        {sub}
                      </span>
                      {direita && (
                        <span
                          className={cn(
                            'shrink-0 tabular-nums',
                            it.seloAlerta ? 'text-amber-700' : 'text-neutral-600',
                            it.grupo === 'retomar' && it.seloAlerta && 'text-red-700',
                          )}
                        >
                          {direita}
                        </span>
                      )}
                    </span>
                  )}
                  {it.status !== 'perdido' && <ReguaMini regua={it.regua} />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const ICONE_FEITO: Record<TipoFeito, typeof Send> = {
  mensagem: Send,
  respondeu: MessageCircle,
  nao_atende: PhoneMissed,
  retorno: CalendarClock,
  etapa: ArrowRight,
  perdido: Hand,
};

function IconeFeito({ tipo, className }: { tipo: TipoFeito; className?: string }) {
  const Icone = ICONE_FEITO[tipo];
  return <Icone className={className} />;
}

/** Credor que virou operação: no lugar da mensagem, o que ela espera agora. */
function CaixaOperacao({ operacao }: { operacao: FocoTela['operacao'] }) {
  return (
    <div className="min-w-0 px-5 py-6 sm:px-6">
      <h3 className="text-base font-semibold text-neutral-900">
        {operacao?.espera?.titulo ?? 'Este credor virou operação'}
      </h3>
      <p className="mt-2 max-w-prose text-sm whitespace-pre-line text-neutral-700">
        {operacao?.espera?.detalhe ?? 'Agora ele anda pela operação. Aqui não falta nada.'}
      </p>
      {operacao && (
        <Link
          href={`/operacoes/${operacao.id}`}
          className={cn(
            buttonVariants({ size: 'lg', variant: operacao.espera ? 'default' : 'outline' }),
            'mt-5 gap-2 font-semibold',
          )}
        >
          Abrir a operação
          <ArrowRight className="size-4" />
        </Link>
      )}
    </div>
  );
}

function IconeItem({ item, ativo }: { item: ItemTela; ativo: boolean }) {
  const cls = 'mt-0.5 size-4 shrink-0';
  // O ícone diz o que foi feito, não "pronto": o contato só começou (achado 8).
  if (item.feito)
    return <IconeFeito tipo={item.feito.tipo} className={cn(cls, 'text-[#0e7c86]')} />;
  if (item.grupo === 'operacoes') return <Briefcase className={cn(cls, 'text-[#6d3fc8]')} />;
  if (item.grupo === 'agora') return <AlarmClock className={cn(cls, 'text-amber-600')} />;
  if (item.grupo === 'retomar')
    return <RotateCcw className={cn(cls, item.seloAlerta ? 'text-red-600' : 'text-neutral-400')} />;
  if (item.semTelefone) return <PhoneOff className={cn(cls, 'text-amber-600')} />;
  return ativo ? (
    <CircleDot className={cn(cls, 'text-neutral-900')} />
  ) : (
    <Circle className={cn(cls, 'text-neutral-400')} />
  );
}

function Historico({ itens }: { itens: ItemHistorico[] | null }) {
  if (itens === null) return <p className="mt-3 text-sm text-neutral-500">Carregando…</p>;
  if (!itens.length) return <p className="mt-3 text-sm text-neutral-500">Nada registrado ainda.</p>;
  return (
    <ol className="mt-3 flex flex-col gap-3">
      {itens.slice(0, 6).map((h, i) => (
        <li key={`${h.quando}-${i}`} className="flex gap-2">
          <span
            className={cn(
              'mt-1.5 size-1.5 shrink-0 rounded-full',
              i === 0 ? 'bg-neutral-900' : 'bg-neutral-300',
            )}
          />
          <span className="min-w-0">
            <span className="block text-sm text-neutral-800">{h.texto}</span>
            <span className="block text-sm text-neutral-600">
              {horaSP.format(new Date(h.quando))}
              {h.detalhe ? ` · ${h.detalhe}` : ''}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
