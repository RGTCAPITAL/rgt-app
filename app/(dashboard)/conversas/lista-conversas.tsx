'use client';

/**
 * Coluna da esquerda da caixa de conversas (maquete conversas-1): visões com
 * contagem, busca, chips e "+ Filtro", e a lista. Mesmo desenho da barra do
 * CRM (crm/barra-crm.tsx): a lista vem inteira do servidor (até 200) e filtra
 * aqui, com os filtros na URL via pushState — trocar de filtro não recarrega
 * nem fecha a conversa aberta. Abrir uma conversa (`?c=`) vai ao servidor.
 */

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Popover } from '@base-ui/react/popover';
import {
  ArrowDownWideNarrow,
  Bot,
  Clock,
  Columns3,
  ListFilter,
  MessageCircle,
  Search,
  UserRound,
  UserRoundX,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { fmtTelefone } from '@/lib/formatters';
import { STATUS_LEAD } from '@/lib/leads';
import { cn } from '@/lib/utils';
import { estadoJanela } from '@/lib/whatsapp/conversas';
import {
  ESPERA_ATRASADA_MS,
  JANELAS,
  ORDENS_CONVERSAS,
  PARAMS_FILTRO_CONVERSAS,
  QUEM_E,
  SITUACOES,
  aplicarFiltrosConversas,
  cabeNaVisao,
  casaCampo,
  casaFiltros,
  contarVisoes,
  esperandoHaMs,
  filtrosAtivos,
  iniciais,
  lerFiltrosConversas,
  tempoDesde,
  visoesPara,
  type FiltrosConversas,
  type ParamFiltroConversas,
} from '@/lib/whatsapp/filtros-conversas';
import { nomeDaConversa, type ConversaLinha } from './tipos';

const fmtNum = (n: number) => n.toLocaleString('pt-BR');

/** Escreve na URL sem ir ao servidor (igual ao CRM). */
function useMudarUrl() {
  const pathname = usePathname() ?? '/conversas';
  const sp = useSearchParams();
  return (mudancas: Record<string, string | null>) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(mudancas)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    const qs = p.toString();
    window.history.pushState(null, '', qs ? `${pathname}?${qs}` : pathname);
  };
}

type Opcao = { valor: string; rotulo: string; qtd: number };
type Campo = {
  chave: ParamFiltroConversas;
  rotulo: string;
  icone: LucideIcon;
  opcoes: Opcao[];
  dica?: string;
};
type Grupo = { titulo: string; campos: Campo[] };

export function ListaConversas({
  conversas,
  meuId,
  verTodas,
  donos,
  agoraMs,
  selecionadaId,
  demo,
}: {
  conversas: ConversaLinha[];
  meuId: string | null;
  /** Admin e gestão: veem todas, distribuem, filtram por dono. */
  verTodas: boolean;
  donos: { id: string; nome: string | null }[];
  /** Momento da tela, do servidor: servidor e navegador contam igual. */
  agoraMs: number;
  selecionadaId: string | null;
  demo: boolean;
}) {
  const sp = useSearchParams();
  const mudar = useMudarUrl();
  const filtros = useMemo(() => lerFiltrosConversas((k) => sp.get(k)), [sp]);
  const agora = useMemo(() => new Date(agoraMs), [agoraMs]);
  const visoes = visoesPara(verTodas);
  const contagens = useMemo(() => contarVisoes(conversas, meuId), [conversas, meuId]);
  const visiveis = useMemo(
    () => aplicarFiltrosConversas(conversas, filtros, meuId, agora),
    [conversas, filtros, meuId, agora],
  );
  const grupos = useMemo(
    () => montarGrupos(conversas, filtros, meuId, agora, verTodas, donos),
    [conversas, filtros, meuId, agora, verTodas, donos],
  );
  const campos = grupos.flatMap((g) => g.campos);
  const ativos = filtrosAtivos(filtros);
  const [menuAberto, setMenuAberto] = useState(false);
  const busca = useRef<HTMLInputElement>(null);
  const barra = useRef<HTMLDivElement>(null);

  // "/" vai pra busca e "F" abre o "+ Filtro", fora de campo de texto (igual ao CRM).
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      const alvo = e.target as HTMLElement | null;
      if (alvo?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]'))
        return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') {
        e.preventDefault();
        busca.current?.focus();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        setMenuAberto(true);
      }
    }
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);

  // Link da conversa leva os filtros junto: voltar à lista não perde nada.
  const hrefDe = (id: string) => {
    const p = new URLSearchParams(sp.toString());
    p.set('c', id);
    if (demo) p.set('demo', '1');
    return `/conversas?${p.toString()}`;
  };

  // Fora do CRM: atalho fixo pra gestão (número novo precisa virar credor).
  const foraDoCrm = conversas.filter(
    (c) =>
      !c.lead && cabeNaVisao(filtros.visao, c, meuId) && casaFiltros(c, filtros, agora, 'quem'),
  ).length;
  const chips = campos.filter((c) => ativos.includes(c.chave) && !(verTodas && c.chave === 'dono'));
  const ordemAtual = ORDENS_CONVERSAS.find((o) => o.key === filtros.ordem)!;
  const limpar = () => mudar(Object.fromEntries(PARAMS_FILTRO_CONVERSAS.map((k) => [k, null])));
  const visaoAtual = visoes.find((v) => v.key === filtros.visao) ?? visoes[visoes.length - 1];

  return (
    <div className="flex min-h-0 flex-col">
      <div ref={barra} className="space-y-2.5 border-b border-neutral-100 p-3">
        <nav className="flex flex-wrap gap-1 text-[12.5px]" aria-label="Visões">
          {visoes.map((v) => {
            const ativa = v.key === visaoAtual.key;
            const qtd = contagens[v.key];
            // Âmbar quando tem gente esperando ou conversa sem dono pra distribuir.
            const alerta = qtd > 0 && (v.key === 'esperando' || v.key === 'sem-dono');
            return (
              <button
                key={v.key}
                type="button"
                aria-pressed={ativa}
                onClick={() => mudar({ visao: v.key === 'todas' ? null : v.key })}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md px-2 whitespace-nowrap',
                  ativa
                    ? 'bg-neutral-900 font-medium text-white'
                    : 'text-neutral-600 hover:bg-neutral-100',
                )}
              >
                {v.rotulo}
                <span
                  className={cn(
                    'rounded px-1 text-[11.5px] tabular-nums',
                    ativa
                      ? 'text-white/70'
                      : alerta
                        ? 'bg-amber-100 font-medium text-amber-900'
                        : 'text-neutral-400',
                  )}
                >
                  {fmtNum(qtd)}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-neutral-400" />
          <input
            ref={busca}
            key={filtros.q}
            defaultValue={filtros.q}
            onKeyDown={(e) => {
              if (e.key === 'Enter') mudar({ q: e.currentTarget.value.trim() || null });
              if (e.key === 'Escape') {
                e.currentTarget.value = '';
                if (filtros.q) mudar({ q: null });
                e.currentTarget.blur();
              }
            }}
            onBlur={(e) => {
              const v = e.currentTarget.value.trim();
              if (v !== filtros.q) mudar({ q: v || null });
            }}
            placeholder="Nome, telefone ou processo"
            aria-label="Buscar conversa por nome, telefone ou número do processo"
            className="h-8 w-full rounded-lg border border-neutral-200 bg-white pr-7 pl-8 text-[13px] outline-none placeholder:text-neutral-400 focus:border-neutral-900"
          />
          {filtros.q ? (
            <button
              type="button"
              aria-label="Limpar busca"
              onClick={() => mudar({ q: null })}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-neutral-400 hover:text-neutral-900"
            >
              <X className="size-3.5" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 rounded border border-neutral-200 px-1 text-[10.5px] text-neutral-400">
              /
            </kbd>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {verTodas && campos.find((c) => c.chave === 'dono') && (
            <Chip campo={campos.find((c) => c.chave === 'dono')!} filtros={filtros} />
          )}
          {chips.map((c) => (
            <Chip key={c.chave} campo={c} filtros={filtros} />
          ))}
          {verTodas && foraDoCrm > 0 && !filtros.quem.length && (
            <button
              type="button"
              onClick={() => mudar({ quem: 'fora' })}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-dashed border-neutral-300 bg-white px-2 text-[12.5px] text-neutral-500 hover:text-neutral-900"
            >
              <UserRoundX className="size-3.5" />
              Fora do CRM
              <span className="text-[11.5px] text-neutral-400 tabular-nums">
                {fmtNum(foraDoCrm)}
              </span>
            </button>
          )}
          <MenuFiltro
            aberto={menuAberto}
            setAberto={setMenuAberto}
            grupos={grupos}
            filtros={filtros}
            ancora={barra}
            nomeVisao={visaoAtual.rotulo}
            limpar={limpar}
          />
          {ativos.length > 0 && (
            <button
              type="button"
              onClick={limpar}
              className="h-7 px-1 text-[12.5px] text-neutral-500 underline-offset-2 hover:text-neutral-900 hover:underline"
            >
              Limpar
            </button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              className="ml-auto flex size-7 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
              aria-label={`Ordem: ${ordemAtual.rotulo}`}
              title={`Ordem: ${ordemAtual.rotulo}`}
            >
              <ArrowDownWideNarrow className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuRadioGroup
                value={filtros.ordem}
                onValueChange={(v: string) => mudar({ ordem: v === 'espera' ? null : v })}
              >
                {ORDENS_CONVERSAS.map((o) => (
                  <DropdownMenuRadioItem key={o.key} value={o.key}>
                    {o.rotulo}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto">
        {visiveis.length === 0 && (
          <li>
            <Vazio
              nenhumaAinda={conversas.length === 0}
              visao={visaoAtual.rotulo}
              comFiltro={ativos.length > 0 || Boolean(filtros.q)}
              limpar={() =>
                mudar({
                  visao: null,
                  q: null,
                  ...Object.fromEntries(PARAMS_FILTRO_CONVERSAS.map((k) => [k, null])),
                })
              }
            />
          </li>
        )}
        {visiveis.map((c) => (
          <Item
            key={c.id}
            c={c}
            href={hrefDe(c.id)}
            ativa={c.id === selecionadaId}
            agoraMs={agoraMs}
            agora={agora}
            verTodas={verTodas}
            meuId={meuId}
          />
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Item da lista
// ---------------------------------------------------------------------------

const SELO = 'inline-flex h-5 items-center rounded px-1.5 text-[11px] font-medium';

function Item({
  c,
  href,
  ativa,
  agoraMs,
  agora,
  verTodas,
  meuId,
}: {
  c: ConversaLinha;
  href: string;
  ativa: boolean;
  agoraMs: number;
  agora: Date;
  verTodas: boolean;
  meuId: string | null;
}) {
  const nome = nomeDaConversa(c);
  const espera = esperandoHaMs(c, agoraMs);
  const atrasada = espera !== null && espera >= ESPERA_ATRASADA_MS;
  const encerrada = c.status === 'encerrada';
  const janela = estadoJanela(c.janela_expira_em, agora);
  const robo = !c.bot_pausado && !encerrada;
  const destaque = espera !== null;

  return (
    <li>
      <Link
        href={href}
        scroll={false}
        aria-current={ativa ? 'true' : undefined}
        className={cn(
          'relative flex gap-3 border-b border-neutral-100 px-4 py-3 transition-colors',
          ativa ? 'bg-neutral-50' : 'hover:bg-neutral-50',
        )}
      >
        {ativa && (
          <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r bg-neutral-900" />
        )}
        <span
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold',
            ativa ? 'bg-neutral-900 text-white' : 'bg-neutral-200 text-neutral-700',
          )}
          aria-hidden
        >
          {iniciais(nome)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span
              className={cn(
                'truncate text-[13px]',
                destaque ? 'font-semibold text-neutral-900' : 'text-neutral-700',
              )}
            >
              {nome ?? fmtTelefone(c.telefone)}
            </span>
            <span
              className={cn(
                'ml-auto shrink-0 text-[11px] tabular-nums',
                destaque ? 'font-medium text-neutral-900' : 'text-neutral-400',
              )}
            >
              {tempoDesde(c.ultima_em, agoraMs)}
            </span>
          </div>
          <p
            className={cn(
              'truncate text-[12.5px]',
              destaque ? 'text-neutral-800' : 'text-neutral-500',
            )}
          >
            {c.ultima?.autor === 'bot' && 'Robô: '}
            {c.ultima?.autor === 'humano' && 'RGT: '}
            {c.ultima?.conteudo ?? (c.ultima ? `[${c.ultima.tipo}]` : 'Sem mensagens')}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {espera !== null && (
              <span
                className={cn(
                  SELO,
                  atrasada ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900',
                )}
              >
                {espera < 60_000
                  ? 'Acabou de escrever'
                  : `Esperando há ${tempoDesde(c.ultima_em, agoraMs)}`}
              </span>
            )}
            {janela.fechandoLogo && !encerrada && (
              <span className={cn(SELO, 'bg-white text-amber-900 ring-1 ring-amber-300')}>
                Janela {janela.rotulo}
              </span>
            )}
            {robo && (
              <span className={cn(SELO, 'bg-neutral-100 text-neutral-600')}>Robô atendendo</span>
            )}
            {encerrada && (
              <span className={cn(SELO, 'bg-neutral-100 text-neutral-500')}>Encerrada</span>
            )}
            {c.optout && (
              <span className={cn(SELO, 'bg-neutral-100 text-neutral-500')}>Pediu para sair</span>
            )}
            {verTodas && !c.lead && (
              <span className={cn(SELO, 'bg-white text-neutral-600 ring-1 ring-neutral-300')}>
                Fora do CRM
              </span>
            )}
            {verTodas && c.lead && !c.lead.dono_id && (
              <span className={cn(SELO, 'bg-white text-amber-900 ring-1 ring-amber-300')}>
                Sem dono
              </span>
            )}
            {verTodas && c.lead?.dono?.nome && (
              <span className="inline-flex h-5 items-center text-[11px] text-neutral-500">
                {c.lead.dono_id === meuId ? 'Você' : c.lead.dono.nome}
              </span>
            )}
          </div>
        </div>
      </Link>
    </li>
  );
}

function Vazio({
  nenhumaAinda,
  visao,
  comFiltro,
  limpar,
}: {
  nenhumaAinda: boolean;
  visao: string;
  comFiltro: boolean;
  limpar: () => void;
}) {
  if (nenhumaAinda) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
        <span className="grid size-10 place-items-center rounded-full bg-neutral-100">
          <MessageCircle className="size-5 text-neutral-400" />
        </span>
        <p className="text-[13px] font-medium text-neutral-900">Nenhuma conversa ainda</p>
        <p className="text-[12.5px] leading-relaxed text-neutral-500">
          Quando um credor escrever para o número da RGT, ou responder a um modelo mandado pelo CRM,
          a conversa aparece aqui.
        </p>
        <Link
          href="/crm"
          className="mt-1 text-[12.5px] font-medium text-neutral-900 underline-offset-2 hover:underline"
        >
          Abrir o CRM
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <p className="text-[13px] font-medium text-neutral-900">
        {comFiltro ? 'Nenhuma conversa com esses filtros' : `Nada em “${visao}”`}
      </p>
      {!comFiltro && visao === 'Esperando a gente' && (
        <p className="text-[12.5px] text-neutral-500">
          Ninguém está esperando resposta. Tudo em dia.
        </p>
      )}
      <button
        type="button"
        onClick={limpar}
        className="text-[12.5px] font-medium text-neutral-900 underline-offset-2 hover:underline"
      >
        Ver todas as conversas
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// "+ Filtro"
// ---------------------------------------------------------------------------

/**
 * Cada opção conta as conversas que ficam com ela marcada, mantidos a visão e
 * os outros filtros (o próprio campo sai da conta).
 */
function montarGrupos(
  conversas: readonly ConversaLinha[],
  f: FiltrosConversas,
  meuId: string | null,
  agora: Date,
  verTodas: boolean,
  donos: { id: string; nome: string | null }[],
): Grupo[] {
  const naVisao = conversas.filter((c) => cabeNaVisao(f.visao, c, meuId));
  const op = (campo: ParamFiltroConversas, valor: string, rotulo: string): Opcao => ({
    valor,
    rotulo,
    qtd: naVisao.filter(
      (c) => casaFiltros(c, f, agora, campo) && casaCampo(c, campo, [valor], agora),
    ).length,
  });

  const atendimento: Campo[] = [];
  if (verTodas)
    atendimento.push({
      chave: 'dono',
      rotulo: 'Dono',
      icone: UserRound,
      opcoes: [
        ...(meuId ? [op('dono', meuId, 'Minhas')] : []),
        op('dono', 'sem', 'Sem dono'),
        ...donos.filter((d) => d.id !== meuId).map((d) => op('dono', d.id, d.nome ?? 'Sem nome')),
      ],
    });
  atendimento.push({
    chave: 'situacao',
    rotulo: 'Situação',
    icone: Bot,
    opcoes: SITUACOES.map((s) => op('situacao', s.key, s.rotulo)),
    dica: 'Em andamento = alguém da equipe no comando, esperando a pessoa.',
  });

  return [
    { titulo: 'Atendimento', campos: atendimento },
    {
      titulo: 'Contato',
      campos: [
        {
          chave: 'quem',
          rotulo: 'Quem é',
          icone: Users,
          opcoes: QUEM_E.map((q) => op('quem', q.key, q.rotulo)),
        },
        {
          chave: 'janela',
          rotulo: 'Janela de 24 h',
          icone: Clock,
          opcoes: JANELAS.map((j) => op('janela', j.key, j.rotulo)),
          dica: 'Fechada: o WhatsApp só aceita modelo aprovado pela Meta.',
        },
      ],
    },
    {
      titulo: 'Credor',
      campos: [
        {
          chave: 'etapa',
          rotulo: 'Etapa do credor',
          icone: Columns3,
          opcoes: STATUS_LEAD.map((s) => op('etapa', s.value, s.label)),
        },
      ],
    },
  ];
}

function resumo(campo: Campo, f: FiltrosConversas): string {
  return f[campo.chave].map((v) => campo.opcoes.find((o) => o.valor === v)?.rotulo ?? v).join(', ');
}

function Chip({ campo, filtros }: { campo: Campo; filtros: FiltrosConversas }) {
  const mudar = useMudarUrl();
  const [aberto, setAberto] = useState(false);
  const texto = resumo(campo, filtros);
  const emUso = texto !== '';
  return (
    <Popover.Root open={aberto} onOpenChange={setAberto}>
      <div
        className={cn(
          'inline-flex h-7 shrink-0 items-center overflow-hidden rounded-lg border bg-white text-[12.5px] whitespace-nowrap',
          emUso ? 'border-neutral-200' : 'border-dashed border-neutral-300',
        )}
      >
        <Popover.Trigger
          className={cn(
            'flex h-full items-center gap-1.5 px-2',
            emUso ? 'hover:bg-neutral-50' : 'text-neutral-500 hover:text-neutral-900',
          )}
        >
          {emUso ? (
            <>
              <span className="text-neutral-500">{campo.rotulo}:</span>
              <span className="max-w-36 truncate font-medium text-neutral-900">{texto}</span>
            </>
          ) : (
            <>
              <campo.icone className="size-3.5" />
              {campo.rotulo}
            </>
          )}
        </Popover.Trigger>
        {emUso && (
          <button
            type="button"
            aria-label={`Tirar o filtro ${campo.rotulo}`}
            onClick={() => mudar({ [campo.chave]: null })}
            className="h-full border-l border-neutral-100 px-1.5 text-neutral-400 hover:bg-neutral-50 hover:text-neutral-900"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-50">
          <Popover.Popup className="max-h-[70vh] w-64 overflow-y-auto rounded-xl border border-neutral-200 bg-white p-2 shadow-xl outline-none">
            <BlocoCampo campo={campo} filtros={filtros} termo="" />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function MenuFiltro({
  aberto,
  setAberto,
  grupos,
  filtros,
  ancora,
  nomeVisao,
  limpar,
}: {
  aberto: boolean;
  setAberto: (v: boolean) => void;
  grupos: Grupo[];
  filtros: FiltrosConversas;
  ancora: RefObject<HTMLDivElement | null>;
  nomeVisao: string;
  limpar: () => void;
}) {
  const mudar = useMudarUrl();
  const [termo, setTermo] = useState('');
  const t = termo.trim().toLowerCase();
  const visiveis = grupos
    .map((g) => ({
      ...g,
      campos: g.campos.filter(
        (c) =>
          !t ||
          c.rotulo.toLowerCase().includes(t) ||
          c.opcoes.some((o) => o.rotulo.toLowerCase().includes(t)),
      ),
    }))
    .filter((g) => g.campos.length > 0);

  return (
    <Popover.Root
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (!v) setTermo('');
      }}
    >
      <Popover.Trigger className="flex h-7 items-center gap-1.5 rounded-lg bg-neutral-900 px-2 text-[12.5px] font-medium text-white hover:bg-neutral-800">
        <ListFilter className="size-3.5" />
        Filtro
        <kbd className="rounded border border-white/25 px-1 text-[10px] text-white/70">F</kbd>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          anchor={ancora}
          side="bottom"
          align="start"
          sideOffset={6}
          className="z-50"
        >
          <Popover.Popup className="w-[min(680px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-2xl outline-none">
            <div className="flex h-11 items-center gap-2 border-b border-neutral-100 px-3.5">
              <Search className="size-4 text-neutral-400" />
              <input
                autoFocus
                value={termo}
                onChange={(e) => setTermo(e.target.value)}
                placeholder="Filtrar por…"
                className="h-full flex-1 text-[13px] outline-none placeholder:text-neutral-400"
              />
              <span className="text-[11.5px] whitespace-nowrap text-neutral-400">
                contagens dentro de{' '}
                <span className="font-medium text-neutral-600">{nomeVisao}</span>
              </span>
            </div>
            <div className="grid max-h-[65vh] grid-cols-1 gap-x-4 overflow-y-auto p-3 sm:grid-cols-3">
              {visiveis.map((g) => (
                <div key={g.titulo} className="space-y-3">
                  <div className="flex h-6 items-center px-1.5 text-[10.5px] font-semibold tracking-[0.08em] text-neutral-400 uppercase">
                    {g.titulo}
                  </div>
                  {g.campos.map((c) => (
                    <BlocoCampo key={c.chave} campo={c} filtros={filtros} termo={t} />
                  ))}
                </div>
              ))}
              {visiveis.length === 0 && (
                <div className="col-span-full px-2 py-6 text-[13px] text-neutral-500">
                  Nenhum campo com “{termo}”.
                </div>
              )}
            </div>
            <div className="flex h-11 items-center gap-2 border-t border-neutral-100 bg-neutral-50/60 px-3.5 text-[12px] whitespace-nowrap">
              <span className="flex items-center gap-1.5 text-neutral-500">
                <ArrowDownWideNarrow className="size-3.5" />
                Ordem:
              </span>
              {ORDENS_CONVERSAS.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  onClick={() => mudar({ ordem: o.key === 'espera' ? null : o.key })}
                  className={cn(
                    'h-7 rounded-md px-2',
                    filtros.ordem === o.key
                      ? 'font-medium text-neutral-900'
                      : 'text-neutral-500 hover:text-neutral-900',
                  )}
                >
                  {o.rotulo}
                </button>
              ))}
              {filtrosAtivos(filtros).length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    limpar();
                    setAberto(false);
                  }}
                  className="ml-auto h-7 rounded-md px-2 text-neutral-500 hover:text-neutral-900"
                >
                  Limpar todos
                </button>
              )}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Um campo com as opções marcáveis. Marcar já aplica. */
function BlocoCampo({
  campo,
  filtros,
  termo,
}: {
  campo: Campo;
  filtros: FiltrosConversas;
  termo: string;
}) {
  const mudar = useMudarUrl();
  const atuais = filtros[campo.chave];
  const casaTermo = !termo || campo.rotulo.toLowerCase().includes(termo);
  const opcoes = campo.opcoes.filter((o) => casaTermo || o.rotulo.toLowerCase().includes(termo));

  function alternar(valor: string) {
    const novos = atuais.includes(valor) ? atuais.filter((v) => v !== valor) : [...atuais, valor];
    mudar({ [campo.chave]: novos.length ? novos.join(',') : null });
  }

  return (
    <div>
      <div className="flex h-6 items-center gap-1.5 px-1.5 text-[12.5px] font-semibold text-neutral-900">
        <campo.icone className="size-3.5 text-neutral-400" />
        <span className="truncate">{campo.rotulo}</span>
      </div>
      <div className="space-y-px">
        {opcoes.map((o) => {
          const marcado = atuais.includes(o.valor);
          return (
            <button
              key={o.valor}
              type="button"
              role="checkbox"
              aria-checked={marcado}
              onClick={() => alternar(o.valor)}
              className={cn(
                'flex h-[26px] w-full cursor-pointer items-center gap-2 rounded-md px-1.5 text-left text-[12.5px] hover:bg-neutral-50',
                marcado ? 'font-medium text-neutral-900' : 'text-neutral-700',
              )}
            >
              <span
                className={cn(
                  'flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border',
                  marcado ? 'border-neutral-900 bg-neutral-900' : 'border-neutral-300 bg-white',
                )}
              >
                {marcado && <span className="size-1.5 rounded-full bg-white" />}
              </span>
              <span className="min-w-0 flex-1 truncate" title={o.rotulo}>
                {o.rotulo}
              </span>
              <span className="text-[11.5px] font-normal text-neutral-400 tabular-nums">
                {fmtNum(o.qtd)}
              </span>
            </button>
          );
        })}
      </div>
      {campo.dica && (
        <p className="mt-1 px-1.5 text-[11px] leading-snug text-neutral-400">{campo.dica}</p>
      )}
    </div>
  );
}
