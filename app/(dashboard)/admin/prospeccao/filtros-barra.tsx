'use client';

/**
 * Visões, barra de filtros, linha de resumo e paginação do Banco de processos
 * (redesign de 16/12/2026, maquetes banco-1 e banco-1b). Substitui o cartão
 * com 13 selects lado a lado.
 *
 * Tudo vive na URL, com os nomes de parâmetro de antes (ver filtros-banco.ts):
 * link copiado abre igual, e os links do Dashboard, do sino e do aviso "Noite
 * de DD/MM" continuam funcionando.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import { toast } from 'sonner';
import {
  ArrowDownWideNarrow,
  Banknote,
  Building2,
  Calendar,
  CalendarCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  CircleX,
  Clock,
  FileText,
  Folder,
  Gauge,
  Hourglass,
  Inbox,
  Landmark,
  Layers,
  ListFilter,
  MapPin,
  MessageSquare,
  Moon,
  Package,
  Phone,
  PhoneOff,
  Receipt,
  Search,
  Send,
  Sparkles,
  Tag,
  TriangleAlert,
  UserCheck,
  UserRound,
  UserX,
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
import { FAIXAS_VALOR } from '@/lib/prospeccao/em-que-pe';
import {
  gruposDeAbas,
  statusCabeNaVisao,
  VISOES,
  type VisaoProspeccao,
} from '@/lib/prospeccao/fila';
import { TOPO } from '@/components/ui/tons';
import {
  contarPorUf,
  filtrosAtivos,
  interpretarBusca,
  lerFiltros,
  OPCOES_ATIVO,
  PARAMS_FILTRO,
  POR_PAGINA,
  SEPARADOR,
  type FiltrosBanco,
  type ParamFiltro,
} from '@/lib/prospeccao/filtros-banco';
import { ORDENS, type Ordem } from '@/lib/prospeccao/nota';
import { NORDESTE } from '@/lib/djen/tribunais';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

const CAMINHO = '/admin/prospeccao';

type Contagem = { nome: string; qtd: number };
type Opcao = { valor: string; rotulo: string; qtd?: number; desativada?: boolean };

/** Um campo do "+ Filtro". `embreve` = depende da etapa Buscar contato. */
type Campo = {
  chave: ParamFiltro | `embreve-${string}`;
  rotulo: string;
  icone: LucideIcon;
  tipo: 'multi' | 'unico' | 'valor' | 'embreve';
  opcoes?: Opcao[];
  /** Fica na barra mesmo vazio (pedido do dono pelo nome: Tribunal e Valor). */
  naBarra?: boolean;
  /** Lista longa: campo de busca no topo. */
  busca?: boolean;
  atalhos?: { rotulo: string; valores: string[] }[];
  dica?: string;
};

type Grupo = { titulo: string; campos: Campo[] };

const STATUS_ROTULO: Record<string, string> = {
  importado: 'Importado',
  enriquecido: 'Disponível',
  em_prospeccao: 'Em prospecção',
  lead_criado: 'Foi pro CRM',
  descartado: 'Descartado',
};

const ICONE_VISAO: Record<VisaoProspeccao, LucideIcon> = {
  prontos: Phone,
  'sem-telefone': PhoneOff,
  'ia-conferir': TriangleAlert,
  acompanhar: Clock,
  'nao-serve': CircleX,
  distribuir: Sparkles,
  noite: Moon,
  conferir: TriangleAlert,
  distribuidos: Send,
  todos: Layers,
  fila: Inbox,
};

const fmtNum = (n: number) => n.toLocaleString('pt-BR');
const fmtBRL = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });

/** Escreve na URL e volta pra página 1 (o recorte mudou). */
function useMudarUrl() {
  const router = useRouter();
  const pathname = usePathname() ?? CAMINHO;
  const sp = useSearchParams();
  return (mudancas: Record<string, string | null>, manterPagina = false) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(mudancas)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    if (!manterPagina) p.delete('pagina');
    const qs = p.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
}

function valoresDe(f: FiltrosBanco, chave: ParamFiltro): string[] {
  const v = f[chave];
  if (Array.isArray(v)) return v;
  if (v === null || v === '') return [];
  return [String(v)];
}

function juntar(chave: ParamFiltro, valores: string[]): string | null {
  return valores.length ? valores.join(SEPARADOR[chave] ?? ',') : null;
}

// ---------------------------------------------------------------------------
// Visões (abas)
// ---------------------------------------------------------------------------

export function VisoesBanco({
  visao,
  visoes,
}: {
  visao: VisaoProspeccao;
  visoes: { key: VisaoProspeccao; qtd: number | null }[];
}) {
  const sp = useSearchParams();
  const href = (v: VisaoProspeccao) => {
    const p = new URLSearchParams(sp.toString());
    p.set('visao', v);
    p.delete('pagina');
    // Situação que não existe na visão nova deixaria a lista vazia.
    const status = (p.get('status') ?? '').split(',').filter((s) => s && statusCabeNaVisao(v, s));
    if (status.length) p.set('status', status.join(','));
    else p.delete('status');
    return `${CAMINHO}?${p.toString()}`;
  };
  // Abas grandes só para as listas de trabalho (opção A do Mateo, 22/12/2026).
  // As de consulta ficam num menu "Outras listas" na mesma linha: a segunda
  // fileira de abas soltas deixava o bloco embolado (print do Mateo, 22/12).
  // A aba aberta fica na cor do Banco, para ninguém ter dúvida de onde está.
  const { trabalho, consulta } = gruposDeAbas(visoes);
  const aba = ({ key, qtd }: { key: VisaoProspeccao; qtd: number | null }) => {
    const Icone = ICONE_VISAO[key];
    const ativa = key === visao;
    const alerta = key === 'conferir' || key === 'ia-conferir';
    return (
      <Link
        key={key}
        href={href(key)}
        scroll={false}
        aria-current={ativa ? 'page' : undefined}
        className={cn(
          'flex h-10 shrink-0 items-center gap-2 rounded-lg px-3.5 text-sm font-medium whitespace-nowrap transition-colors',
          ativa
            ? cn(TOPO.banco, 'font-semibold text-white shadow-sm')
            : 'border border-neutral-200 bg-white text-neutral-800 hover:border-neutral-300 hover:bg-neutral-50',
        )}
      >
        <Icone className={cn('size-4', !ativa && alerta && 'text-amber-600')} />
        {VISOES[key].rotulo}
        {qtd !== null && <Contador qtd={qtd} ativa={ativa} />}
      </Link>
    );
  };
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Listas do banco" className="flex flex-wrap items-center gap-2">
          {trabalho.map(aba)}
        </nav>
        {consulta.length > 0 && <OutrasListas visao={visao} listas={consulta} href={href} />}
      </div>
      <p className="text-sm text-neutral-700">{VISOES[visao].frase}</p>
    </div>
  );
}

function Contador({ qtd, ativa }: { qtd: number; ativa: boolean }) {
  return (
    <span
      className={cn(
        'rounded-md px-1.5 text-xs font-semibold tabular-nums',
        ativa ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-700',
      )}
    >
      {fmtNum(qtd)}
    </span>
  );
}

/**
 * Listas de consulta (Ainda cedo, Não serve, Distribuídos, Todos) num menu só.
 * Com uma delas aberta, o botão mostra o nome dela na cor do Banco. Cada item
 * traz a frase do que é a lista: escrito, sem depender de passar o mouse.
 */
function OutrasListas({
  visao,
  listas,
  href,
}: {
  visao: VisaoProspeccao;
  listas: { key: VisaoProspeccao; qtd: number | null }[];
  href: (v: VisaoProspeccao) => string;
}) {
  const aberta = listas.find((l) => l.key === visao);
  const IconeAberta = aberta ? ICONE_VISAO[aberta.key] : Layers;
  return (
    <Menu.Root>
      <Menu.Trigger
        className={cn(
          'flex h-10 shrink-0 items-center gap-2 rounded-lg px-3.5 text-sm font-medium whitespace-nowrap transition-colors',
          aberta
            ? cn(TOPO.banco, 'font-semibold text-white shadow-sm')
            : 'border border-neutral-200 bg-white text-neutral-800 hover:border-neutral-300 hover:bg-neutral-50',
        )}
      >
        <IconeAberta className="size-4" />
        {aberta ? VISOES[aberta.key].rotulo : 'Outras listas'}
        {aberta && aberta.qtd !== null && <Contador qtd={aberta.qtd} ativa />}
        <ChevronDown className="size-4" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner
          side="bottom"
          align="end"
          sideOffset={6}
          className="isolate z-50 outline-none"
        >
          <Menu.Popup className="data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 max-h-(--available-height) w-[min(30rem,var(--available-width))] origin-(--transform-origin) overflow-y-auto rounded-xl border border-neutral-200 bg-white p-1.5 shadow-lg outline-none">
            <div className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-neutral-500 uppercase">
              Listas para consulta
            </div>
            {listas.map(({ key, qtd }) => {
              const Icone = ICONE_VISAO[key];
              const ativa = key === visao;
              return (
                <Menu.LinkItem
                  key={key}
                  closeOnClick
                  render={<Link href={href(key)} scroll={false} />}
                  aria-current={ativa ? 'page' : undefined}
                  className={cn(
                    'flex items-start gap-3 rounded-lg px-3 py-2 outline-none data-highlighted:bg-neutral-100',
                    ativa && 'bg-neutral-100',
                  )}
                >
                  <Icone className="mt-0.5 size-4 shrink-0 text-neutral-600" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-neutral-900">
                        {VISOES[key].rotulo}
                      </span>
                      {qtd !== null && (
                        <span className="text-xs font-semibold text-neutral-600 tabular-nums">
                          {fmtNum(qtd)}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-sm text-neutral-600">
                      {VISOES[key].frase}
                    </span>
                  </span>
                </Menu.LinkItem>
              );
            })}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

// ---------------------------------------------------------------------------
// Barra de filtros
// ---------------------------------------------------------------------------

export function FiltrosBarra({
  visao,
  ordem,
  tribunais,
  devedores,
  donos,
  anoAtual,
  semNota,
}: {
  visao: VisaoProspeccao;
  ordem: Ordem;
  tribunais: Contagem[];
  devedores: Contagem[];
  /** Quem recebe credores (só vem pra admin e gestão). */
  donos: { id: string; nome: string }[];
  anoAtual: number;
  /** A gestão não vê a nota de 0 a 100, nem como filtro. */
  semNota: boolean;
}) {
  const sp = useSearchParams();
  const mudar = useMudarUrl();
  const filtros = useMemo(() => lerFiltros((k) => sp.get(k)), [sp]);
  const ativos = filtrosAtivos(filtros);
  const [menuAberto, setMenuAberto] = useState(false);
  const busca = useRef<HTMLInputElement>(null);
  // O menu abre alinhado à barra inteira, não ao botão: é largo (maquete banco-1b).
  const barra = useRef<HTMLDivElement>(null);

  const grupos = useMemo(
    () =>
      montarGrupos({ visao, tribunais, devedores, donos, anoAtual, lote: filtros.lote, semNota }),
    [visao, tribunais, devedores, donos, anoAtual, filtros.lote, semNota],
  );
  const campos = useMemo(() => grupos.flatMap((g) => g.campos), [grupos]);
  const campo = (chave: string) => campos.find((c) => c.chave === chave);

  // "/" vai pra busca e "F" abre o "+ Filtro", fora de campo de texto.
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      const alvo = e.target as HTMLElement | null;
      if (alvo?.closest('input, textarea, select, [contenteditable="true"]')) return;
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

  function buscar(bruto: string) {
    if (bruto.trim() && !interpretarBusca(bruto)) {
      // O servidor ignora busca curta; sem aviso o campo parecia quebrado.
      toast.error('Digite ao menos 3 dígitos do processo ou 3 letras do nome.');
      return;
    }
    mudar({ q: bruto.trim() || null });
  }

  // Na barra: Tribunal e Valor sempre; depois os outros que estão em uso,
  // na ordem do menu. A busca tem o próprio campo.
  const fixos: ParamFiltro[] = ['tribunal', 'faixa'];
  const chipsAtivos = campos
    .map((c) => c.chave)
    .filter(
      (k): k is ParamFiltro =>
        (ativos as string[]).includes(k) && !fixos.includes(k as ParamFiltro) && k !== 'q',
    );

  return (
    <div ref={barra} className="flex flex-wrap items-center gap-2">
      <div className="relative w-72 shrink-0">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-400" />
        <input
          ref={busca}
          key={filtros.q}
          defaultValue={filtros.q}
          onKeyDown={(e) => {
            if (e.key === 'Enter') buscar(e.currentTarget.value);
            if (e.key === 'Escape') {
              e.currentTarget.value = '';
              if (filtros.q) mudar({ q: null });
              e.currentTarget.blur();
            }
          }}
          placeholder="Processo, credor ou advogado"
          aria-label="Buscar na lista por número do processo, nome do credor ou do advogado"
          className="h-9 w-full rounded-lg border border-neutral-200 bg-white pr-8 pl-9 text-sm outline-none placeholder:text-neutral-400 focus:border-neutral-900"
        />
        {filtros.q && (
          <button
            type="button"
            aria-label="Limpar busca"
            onClick={() => mudar({ q: null })}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-neutral-500 hover:text-neutral-900"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <div className="mx-0.5 h-6 w-px bg-neutral-200" />

      {fixos.map((k) => {
        const c = campo(k)!;
        return <Chip key={k} campo={c} filtros={filtros} />;
      })}
      {chipsAtivos.map((k) => {
        const c = campo(k);
        return c ? <Chip key={k} campo={c} filtros={filtros} /> : null;
      })}

      <MenuFiltro
        aberto={menuAberto}
        setAberto={setMenuAberto}
        grupos={grupos}
        filtros={filtros}
        ordem={ordem}
        ancora={barra}
      />
      {ativos.length > 0 && (
        <button
          type="button"
          onClick={() => mudar(Object.fromEntries(PARAMS_FILTRO.map((k) => [k, null])))}
          className="h-9 px-2 text-sm font-medium text-sky-700 hover:underline"
        >
          Limpar filtros
        </button>
      )}
    </div>
  );
}

function resumoValores(campo: Campo, valores: string[]): string {
  const rotulo = (v: string) => campo.opcoes?.find((o) => o.valor === v)?.rotulo ?? v;
  return valores.map(rotulo).join(', ');
}

/** Texto do chip de valor: faixas + "entre R$ X e Y". */
function resumoValor(campo: Campo, f: FiltrosBanco): string {
  const partes = f.faixa.map((v) => campo.opcoes?.find((o) => o.valor === v)?.rotulo ?? v);
  if (f.vmin !== null && f.vmax !== null) partes.push(`${fmtBRL(f.vmin)} a ${fmtBRL(f.vmax)}`);
  else if (f.vmin !== null) partes.push(`a partir de ${fmtBRL(f.vmin)}`);
  else if (f.vmax !== null) partes.push(`até ${fmtBRL(f.vmax)}`);
  return partes.join(' · ');
}

function Chip({ campo, filtros }: { campo: Campo; filtros: FiltrosBanco }) {
  const mudar = useMudarUrl();
  const [aberto, setAberto] = useState(false);
  const chave = campo.chave as ParamFiltro;
  const valores = valoresDe(filtros, chave);
  const ehValor = campo.tipo === 'valor';
  const emUso = ehValor
    ? filtros.faixa.length > 0 || filtros.vmin !== null || filtros.vmax !== null
    : valores.length > 0;
  const texto = ehValor ? resumoValor(campo, filtros) : resumoValores(campo, valores);
  const limpar = () => mudar(ehValor ? { faixa: null, vmin: null, vmax: null } : { [chave]: null });

  return (
    <Popover.Root open={aberto} onOpenChange={setAberto}>
      <div
        className={cn(
          'inline-flex h-9 shrink-0 items-center overflow-hidden rounded-lg border bg-white text-sm whitespace-nowrap',
          emUso ? 'border-neutral-400 bg-neutral-50' : 'border-neutral-200',
        )}
      >
        <Popover.Trigger
          className={cn(
            'flex h-full items-center gap-1.5 px-3',
            emUso ? 'hover:bg-neutral-50' : 'text-neutral-700 hover:text-neutral-900',
          )}
        >
          {emUso ? (
            <>
              <span className="text-neutral-600">{campo.rotulo}</span>
              {/* Valor em reais nunca é cortado: os centavos têm que aparecer. */}
              <span
                className={cn(
                  'font-medium text-neutral-900 tabular-nums',
                  !ehValor && 'max-w-64 truncate',
                )}
              >
                {texto}
              </span>
            </>
          ) : (
            <>
              <campo.icone className="size-4" />
              {campo.rotulo}
              <ChevronDown className="size-4 text-neutral-400" />
            </>
          )}
        </Popover.Trigger>
        {emUso && (
          <button
            type="button"
            aria-label={`Tirar o filtro ${campo.rotulo}`}
            onClick={limpar}
            className="h-full border-l border-neutral-200 px-2.5 text-neutral-500 hover:bg-neutral-50 hover:text-neutral-900"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-50">
          <Popover.Popup className="w-80 rounded-xl border border-neutral-200 bg-white p-3 shadow-xl outline-none">
            <EditorCampo campo={campo} filtros={filtros} aoAplicar={() => setAberto(false)} />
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
  ordem,
  ancora,
}: {
  ancora: RefObject<HTMLDivElement | null>;
  aberto: boolean;
  setAberto: (v: boolean) => void;
  grupos: Grupo[];
  filtros: FiltrosBanco;
  ordem: Ordem;
}) {
  const mudar = useMudarUrl();
  const [termo, setTermo] = useState('');
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const ativos = filtrosAtivos(filtros) as string[];
  const todos = grupos.flatMap((g) => g.campos);
  const atual = todos.find((c) => c.chave === escolhido) ?? null;
  const t = termo.trim().toLowerCase();
  const visiveis = grupos
    .map((g) => ({
      ...g,
      campos: g.campos.filter((c) => !t || c.rotulo.toLowerCase().includes(t)),
    }))
    .filter((g) => g.campos.length > 0);
  // Três colunas como na maquete: Processo | Credor + Dinheiro | Origem + Andamento.
  const colunas = [visiveis.slice(0, 1), visiveis.slice(1, 3), visiveis.slice(3)];

  return (
    <Popover.Root
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (!v) {
          setTermo('');
          setEscolhido(null);
        }
      }}
    >
      <Popover.Trigger className="flex h-9 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-medium text-neutral-800 hover:border-neutral-300 hover:text-neutral-900">
        <ListFilter className="size-4" />
        Mais filtros
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          anchor={ancora}
          side="bottom"
          align="end"
          sideOffset={6}
          className="z-50"
        >
          <Popover.Popup className="w-[min(980px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-2xl outline-none">
            <div className="flex h-12 items-center gap-2 border-b border-neutral-100 px-4">
              <ListFilter className="size-4 text-neutral-400" />
              <input
                autoFocus
                value={termo}
                onChange={(e) => setTermo(e.target.value)}
                placeholder="Filtrar por…"
                className="h-full flex-1 text-sm outline-none placeholder:text-neutral-400"
              />
            </div>
            <div className="flex min-h-80">
              <div className="grid flex-1 grid-cols-1 gap-x-4 p-3 sm:grid-cols-3">
                {colunas.map((col, i) => (
                  <div key={i} className="space-y-3">
                    {col.map((g) => (
                      <div key={g.titulo}>
                        <div className="flex h-8 items-center px-2 text-xs font-semibold tracking-wide text-neutral-500 uppercase">
                          {g.titulo}
                        </div>
                        {g.campos.map((c) => {
                          const emUso =
                            ativos.includes(c.chave) ||
                            (c.tipo === 'valor' &&
                              (ativos.includes('vmin') || ativos.includes('vmax')));
                          const desativado = c.tipo === 'embreve';
                          return (
                            <button
                              key={c.chave}
                              type="button"
                              disabled={desativado}
                              title={c.dica}
                              onClick={() => setEscolhido(c.chave)}
                              className={cn(
                                'flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm whitespace-nowrap',
                                escolhido === c.chave
                                  ? 'bg-neutral-100 text-neutral-900'
                                  : 'text-neutral-700 hover:bg-neutral-50',
                                desativado &&
                                  'cursor-not-allowed text-neutral-500 hover:bg-transparent',
                              )}
                            >
                              <c.icone className="size-4 shrink-0 text-neutral-400" />
                              <span className="truncate">{c.rotulo}</span>
                              {emUso && (
                                <span className="shrink-0 text-xs font-semibold text-sky-700">
                                  em uso
                                </span>
                              )}
                              {desativado ? (
                                <span className="ml-auto rounded border border-neutral-200 px-1.5 text-xs text-neutral-500">
                                  {c.chave.startsWith('embreve-') ? 'em breve' : 'pelo aviso'}
                                </span>
                              ) : c.naBarra ? (
                                <span className="ml-auto rounded border border-neutral-200 px-1.5 text-xs text-neutral-500">
                                  na barra
                                </span>
                              ) : escolhido === c.chave ? (
                                <ChevronRight className="ml-auto size-4 text-neutral-500" />
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ))}
                {visiveis.length === 0 && (
                  <div className="col-span-3 px-2 py-6 text-sm text-neutral-700">
                    Nenhum campo com “{termo}”.
                  </div>
                )}
              </div>
              <div className="flex w-72 shrink-0 flex-col border-l border-neutral-100 bg-neutral-50/60 p-3">
                {atual ? (
                  <EditorCampo
                    key={atual.chave}
                    campo={atual}
                    filtros={filtros}
                    aoAplicar={() => setAberto(false)}
                  />
                ) : (
                  <div className="px-1.5 pt-1 text-sm text-neutral-700">
                    Escolha um campo à esquerda.
                  </div>
                )}
              </div>
            </div>
            <div className="flex h-14 items-center gap-2 border-t border-neutral-100 bg-neutral-50/60 px-4 text-sm whitespace-nowrap">
              <span className="flex items-center gap-1.5 text-neutral-600">
                <ArrowDownWideNarrow className="size-4" />
                Ordem
              </span>
              <div className="flex items-center gap-0.5 rounded-lg bg-neutral-100 p-0.5">
                {ORDENS.map((o) => (
                  <button
                    key={o.key}
                    type="button"
                    onClick={() => mudar({ ordem: o.key === 'melhores' ? null : o.key })}
                    className={cn(
                      'h-8 rounded-md px-2.5',
                      ordem === o.key
                        ? 'bg-white font-medium text-neutral-900 shadow-[0_0_0_1px_#e5e5e5]'
                        : 'text-neutral-600 hover:text-neutral-900',
                    )}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              {ativos.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    mudar(Object.fromEntries(PARAMS_FILTRO.map((k) => [k, null])));
                    setAberto(false);
                  }}
                  className="ml-auto h-8 rounded-md px-2 font-medium text-sky-700 hover:underline"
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

/** As opções de um campo: lista com marcação (vários), escolha única ou valor. */
function EditorCampo({
  campo,
  filtros,
  aoAplicar,
}: {
  campo: Campo;
  filtros: FiltrosBanco;
  aoAplicar: () => void;
}) {
  const mudar = useMudarUrl();
  const chave = campo.chave as ParamFiltro;
  const atuais = valoresDe(filtros, chave);
  const [marcados, setMarcados] = useState<string[]>(atuais);
  const [termo, setTermo] = useState('');
  const [vmin, setVmin] = useState(filtros.vmin !== null ? String(filtros.vmin) : '');
  const [vmax, setVmax] = useState(filtros.vmax !== null ? String(filtros.vmax) : '');

  const t = termo.trim().toLowerCase();
  const opcoes = (campo.opcoes ?? []).filter((o) => !t || o.rotulo.toLowerCase().includes(t));
  // Lista de devedor tem centenas: desenha as primeiras e diz quantas faltam.
  const LIMITE = 150;
  const mostradas = opcoes.slice(0, LIMITE);

  function alternar(v: string) {
    setMarcados((m) => (m.includes(v) ? m.filter((x) => x !== v) : [...m, v]));
  }

  function aplicar() {
    if (campo.tipo === 'valor') {
      const n = (s: string) => {
        const limpo = s.replace(/\./g, '').replace(',', '.').trim();
        return limpo && Number.isFinite(Number(limpo)) ? String(Number(limpo)) : null;
      };
      mudar({ faixa: juntar('faixa', marcados), vmin: n(vmin), vmax: n(vmax) });
    } else {
      mudar({ [chave]: juntar(chave, marcados) });
    }
    aoAplicar();
  }

  if (campo.tipo === 'unico') {
    return (
      <div className="flex flex-col">
        <Cabecalho campo={campo} extra="escolha um" />
        <div className="space-y-px">
          {(campo.opcoes ?? []).map((o) => {
            const ativo = atuais.includes(o.valor);
            return (
              <button
                key={o.valor}
                type="button"
                disabled={o.desativada}
                onClick={() => {
                  mudar({ [chave]: ativo ? null : o.valor });
                  aoAplicar();
                }}
                className={cn(
                  'flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm hover:bg-white disabled:cursor-not-allowed disabled:opacity-40',
                  ativo ? 'font-medium text-neutral-900' : 'text-neutral-700',
                )}
              >
                <span
                  className={cn(
                    'size-3.5 shrink-0 rounded-full border',
                    ativo ? 'border-[5px] border-neutral-900' : 'border-neutral-300 bg-white',
                  )}
                />
                <span className="truncate">{o.rotulo}</span>
              </button>
            );
          })}
        </div>
        {campo.dica && <p className="mt-2 px-2 text-sm text-neutral-700">{campo.dica}</p>}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Cabecalho campo={campo} extra="pode marcar vários" />
      {campo.busca && (
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-400" />
          <input
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
            placeholder={`Buscar ${campo.rotulo.toLowerCase()}…`}
            className="h-9 w-full rounded-lg border border-neutral-200 bg-white pr-2 pl-9 text-sm outline-none placeholder:text-neutral-400 focus:border-neutral-900"
          />
        </div>
      )}
      {campo.atalhos && (
        <div className="mb-2 flex flex-wrap gap-1.5 text-sm">
          {campo.atalhos.map((a) => (
            <button
              key={a.rotulo}
              type="button"
              onClick={() => setMarcados((m) => [...new Set([...m, ...a.valores])])}
              className="h-8 rounded-md border border-neutral-200 bg-white px-2.5 text-neutral-800 hover:border-neutral-300 hover:text-neutral-900"
            >
              {a.rotulo}
            </button>
          ))}
        </div>
      )}
      <div className="max-h-72 space-y-px overflow-y-auto">
        {mostradas.map((o) => {
          const marcado = marcados.includes(o.valor);
          return (
            <label
              key={o.valor}
              className={cn(
                'flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm hover:bg-white',
                marcado ? 'font-medium text-neutral-900' : 'text-neutral-700',
                o.desativada && 'cursor-not-allowed opacity-40',
              )}
              title={o.desativada ? 'Não existe nesta visão' : undefined}
            >
              <input
                type="checkbox"
                checked={marcado}
                disabled={o.desativada}
                onChange={() => alternar(o.valor)}
                className="size-4 accent-neutral-900"
              />
              <span className="truncate">{o.rotulo}</span>
              {o.qtd !== undefined && (
                <span className="ml-auto text-xs text-neutral-500 tabular-nums">
                  {fmtNum(o.qtd)}
                </span>
              )}
            </label>
          );
        })}
        {opcoes.length === 0 && (
          <div className="px-2 py-3 text-sm text-neutral-700">Nada com “{termo}”.</div>
        )}
      </div>
      {campo.tipo === 'valor' && (
        <div className="mt-3 border-t border-neutral-200/70 pt-3">
          <div className="px-1 pb-1.5 text-sm text-neutral-700">Ou entre (R$)</div>
          <div className="flex items-center gap-1.5">
            <input
              inputMode="decimal"
              value={vmin}
              onChange={(e) => setVmin(e.target.value)}
              placeholder="de"
              className="h-9 w-full rounded-lg border border-neutral-200 bg-white px-2 text-sm tabular-nums outline-none placeholder:text-neutral-400 focus:border-neutral-900"
            />
            <span className="text-sm text-neutral-600">e</span>
            <input
              inputMode="decimal"
              value={vmax}
              onChange={(e) => setVmax(e.target.value)}
              placeholder="até"
              className="h-9 w-full rounded-lg border border-neutral-200 bg-white px-2 text-sm tabular-nums outline-none placeholder:text-neutral-400 focus:border-neutral-900"
            />
          </div>
        </div>
      )}
      {campo.dica && <p className="mt-2 px-1 text-sm text-neutral-700">{campo.dica}</p>}
      <div className="mt-auto flex items-center gap-2 border-t border-neutral-200/70 pt-3">
        {opcoes.length > LIMITE && (
          <span className="text-sm text-neutral-700 tabular-nums">
            + {fmtNum(opcoes.length - LIMITE)} (busque pelo nome)
          </span>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto"
          onClick={() => {
            setMarcados([]);
            setVmin('');
            setVmax('');
          }}
        >
          Limpar
        </Button>
        <Button type="button" size="sm" onClick={aplicar}>
          Aplicar{marcados.length ? ` ${marcados.length}` : ''}
        </Button>
      </div>
    </div>
  );
}

function Cabecalho({ campo, extra }: { campo: Campo; extra: string }) {
  return (
    <div className="flex items-center justify-between px-1.5 pt-0.5 pb-2 text-sm">
      <span className="font-semibold text-neutral-900">{campo.rotulo}</span>
      <span className="text-xs text-neutral-500">{extra}</span>
    </div>
  );
}

const NAO_IDENTIFICADO: Opcao = { valor: 'sem', rotulo: 'Não identificado' };

/**
 * O conteúdo do "+ Filtro", campo por campo (auditoria de filtros, 16/12).
 * Contato, falecido, idade, consulta paga e dia da pasta dependem da etapa
 * Buscar contato (ou de ler o lead): ficam no menu, desativados, "em breve",
 * pra a gestão saber que vêm.
 */
function montarGrupos({
  visao,
  tribunais,
  devedores,
  donos,
  anoAtual,
  lote,
  semNota,
}: {
  visao: VisaoProspeccao;
  tribunais: Contagem[];
  devedores: Contagem[];
  donos: { id: string; nome: string }[];
  anoAtual: number;
  lote: string;
  semNota: boolean;
}): Grupo[] {
  const conta = (lista: Contagem[]): Opcao[] =>
    lista.map((t) => ({ valor: t.nome, rotulo: t.nome, qtd: t.qtd }));
  const ativo = (campo: keyof typeof OPCOES_ATIVO): Opcao[] => [
    ...OPCOES_ATIVO[campo].map((v) => ({ valor: v, rotulo: v })),
    NAO_IDENTIFICADO,
  ];
  const presentes = new Set(tribunais.map((t) => t.nome));
  const embreve = (chave: string, rotulo: string, icone: LucideIcon): Campo => ({
    chave: `embreve-${chave}`,
    rotulo,
    icone,
    tipo: 'embreve',
    dica: 'Depende da etapa Buscar contato.',
  });

  const processo: Campo[] = [
    {
      chave: 'tribunal',
      rotulo: 'Tribunal',
      icone: Landmark,
      tipo: 'multi',
      naBarra: true,
      busca: true,
      opcoes: conta(tribunais),
      atalhos: [{ rotulo: 'Nordeste', valores: NORDESTE.filter((s) => presentes.has(s)) }],
    },
    {
      chave: 'devedor',
      rotulo: 'Devedor',
      icone: Building2,
      tipo: 'multi',
      busca: true,
      opcoes: [...conta(devedores), NAO_IDENTIFICADO],
    },
    {
      chave: 'uf',
      rotulo: 'UF',
      icone: MapPin,
      tipo: 'multi',
      opcoes: conta(contarPorUf(tribunais)),
      dica: 'Os TRFs ficam de fora: atendem vários estados.',
    },
    { chave: 'esfera', rotulo: 'Esfera', icone: Layers, tipo: 'multi', opcoes: ativo('esfera') },
    { chave: 'tipo', rotulo: 'Tipo', icone: FileText, tipo: 'multi', opcoes: ativo('tipo') },
    { chave: 'natureza', rotulo: 'Natureza', icone: Tag, tipo: 'multi', opcoes: ativo('natureza') },
    {
      chave: 'alerta',
      rotulo: 'Alertas',
      icone: TriangleAlert,
      tipo: 'unico',
      opcoes: [
        { valor: 'com', rotulo: 'Com alerta grave' },
        { valor: 'sem', rotulo: 'Sem alerta grave' },
      ],
      dica: 'Grave: cessão, fundo, penhora ou pagamento no Diário.',
    },
    ...(semNota
      ? []
      : [
          {
            chave: 'nota',
            rotulo: 'Nota mínima',
            icone: Gauge,
            tipo: 'unico',
            opcoes: [80, 70, 60, 50, 30].map((n) => ({
              valor: String(n),
              rotulo: `${n} ou mais`,
            })),
          } satisfies Campo,
        ]),
  ];

  const credor: Campo[] = [
    embreve('contato', 'Contato', Phone),
    {
      chave: 'nome',
      rotulo: 'Tem nome do credor',
      icone: UserCheck,
      tipo: 'unico',
      opcoes: [
        { valor: 'sim', rotulo: 'Com nome' },
        { valor: 'nao', rotulo: 'Sem nome' },
      ],
      dica: 'O Distribuir pula quem está sem nome.',
    },
    embreve('falecido', 'Falecido / espólio', UserX),
    embreve('idade', 'Idade 60+ / 75+', Hourglass),
    embreve('consulta', 'Consulta ao tribunal feita', Receipt),
  ];

  const dinheiro: Campo[] = [
    {
      chave: 'faixa',
      rotulo: 'Valor',
      icone: Banknote,
      tipo: 'valor',
      naBarra: true,
      opcoes: FAIXAS_VALOR.map((f) => ({ valor: f.key, rotulo: f.label })),
    },
    {
      chave: 'loa',
      rotulo: 'Ano da LOA',
      icone: CalendarCheck,
      tipo: 'multi',
      opcoes: [
        ...[0, 1, 2, 3].map((d) => ({ valor: String(anoAtual + d), rotulo: String(anoAtual + d) })),
        NAO_IDENTIFICADO,
      ],
      dica: 'O Estado de Alagoas só começa a pagar no ano seguinte.',
    },
  ];

  const origem: Campo[] = [
    {
      chave: 'chegou',
      rotulo: 'Chegou',
      icone: Calendar,
      tipo: 'unico',
      opcoes: [
        { valor: 'hoje', rotulo: 'Hoje' },
        { valor: 'ontem', rotulo: 'Ontem' },
        { valor: 'semana', rotulo: 'Nos últimos 7 dias' },
      ],
    },
    {
      chave: 'origem',
      rotulo: 'Origem',
      icone: Inbox,
      tipo: 'unico',
      opcoes: [
        { valor: 'diario', rotulo: 'Diário (robô)' },
        { valor: 'planilha', rotulo: 'Planilha' },
      ],
    },
    {
      chave: 'lote',
      rotulo: 'Lote',
      icone: Package,
      // Sem lote na URL não há o que escolher: aparece desativado, com a dica.
      tipo: lote ? 'unico' : 'embreve',
      opcoes: lote ? [{ valor: lote, rotulo: rotuloLote(lote) }] : [],
      dica: lote ? undefined : 'Entra pelo aviso “Noite de…” e pela importação.',
    },
  ];

  const andamento: Campo[] = [
    {
      chave: 'status',
      rotulo: 'Situação',
      icone: CircleDot,
      tipo: 'multi',
      opcoes: Object.entries(STATUS_ROTULO).map(([valor, rotulo]) => ({
        valor,
        rotulo,
        desativada: !statusCabeNaVisao(visao, valor),
      })),
    },
    ...(donos.length
      ? [
          {
            chave: 'dono',
            rotulo: 'Distribuído para',
            icone: UserRound,
            tipo: 'unico',
            opcoes: donos.map((d) => ({ valor: d.id, rotulo: d.nome })),
          } satisfies Campo,
        ]
      : []),
    {
      chave: 'embreve-pasta',
      rotulo: 'Dia da pasta',
      icone: Folder,
      tipo: 'embreve',
      dica: 'O dia está no credor do CRM; falta trazer pra cá.',
    },
    {
      chave: 'obs',
      rotulo: 'Com observação',
      icone: MessageSquare,
      tipo: 'unico',
      opcoes: [
        { valor: 'sim', rotulo: 'Com observação' },
        { valor: 'nao', rotulo: 'Sem observação' },
      ],
    },
  ];

  return [
    { titulo: 'Processo', campos: processo },
    { titulo: 'Credor e contato', campos: credor },
    { titulo: 'Dinheiro', campos: dinheiro },
    { titulo: 'Origem e datas', campos: origem },
    { titulo: 'Andamento e equipe', campos: andamento },
  ];
}

/** "diario:2026-12-15" → "Noite de 15/12/2026"; lote de planilha importada fica como está. */
function rotuloLote(lote: string): string {
  if (lote.startsWith('conferida_')) return 'Planilha conferida';
  const m = /^diario:(\d{4})-(\d{2})-(\d{2})$/.exec(lote);
  return m ? `Noite de ${m[3]}/${m[2]}/${m[1]}` : lote;
}

// ---------------------------------------------------------------------------
// Linha de resumo e paginação
// ---------------------------------------------------------------------------

/**
 * "2.417 processos · R$ X nos K com valor · J sem valor", do recorte inteiro
 * (não só da página), mais a ordem e o que vier à direita (Marcar os N).
 */
export function ResumoRecorte({
  total,
  resumo,
  ordem,
  children,
}: {
  total: number;
  resumo: { comValor: number; soma: number } | null;
  ordem: Ordem;
  children?: ReactNode;
}) {
  const mudar = useMudarUrl();
  const ordemAtual = ORDENS.find((o) => o.key === ordem) ?? ORDENS[0];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-neutral-700">
      <span>
        <b className="font-semibold text-neutral-900 tabular-nums">{fmtNum(total)}</b>{' '}
        {total === 1 ? 'processo' : 'processos'}
      </span>
      {resumo && total > 0 && (
        <>
          <span className="text-neutral-500">·</span>
          {resumo.comValor > 0 ? (
            <span className="tabular-nums">
              <b className="font-semibold text-neutral-900">{fmtBRL(resumo.soma)}</b> nos{' '}
              {fmtNum(resumo.comValor)} com valor
            </span>
          ) : (
            <span>nenhum com valor ainda</span>
          )}
          {resumo.comValor > 0 && total - resumo.comValor > 0 && (
            <>
              <span className="text-neutral-500">·</span>
              <span className="tabular-nums">
                {fmtNum(total - resumo.comValor)} ainda sem valor
              </span>
            </>
          )}
        </>
      )}
      <div className="ml-auto flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-9 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 text-neutral-900 hover:bg-neutral-50">
            <ArrowDownWideNarrow className="size-4 text-neutral-500" />
            {ordemAtual.label}
            <ChevronDown className="size-4 text-neutral-400" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuRadioGroup
              value={ordem}
              // "melhores" é o padrão: some da URL pra o link ficar limpo.
              onValueChange={(v: string) => mudar({ ordem: v === 'melhores' ? null : v })}
            >
              {ORDENS.map((o) => (
                <DropdownMenuRadioItem key={o.key} value={o.key}>
                  {o.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {children}
      </div>
    </div>
  );
}

/** Páginas a mostrar: 1 … 4 5 6 … 49 (null = reticências). */
export function paginasVisiveis(atual: number, ultima: number): (number | null)[] {
  if (ultima <= 7) return Array.from({ length: ultima }, (_, i) => i + 1);
  const meio = [atual - 1, atual, atual + 1].filter((p) => p > 1 && p < ultima);
  const lista: (number | null)[] = [1];
  if (meio[0] > 2) lista.push(null);
  lista.push(...meio);
  if (meio[meio.length - 1] < ultima - 1) lista.push(null);
  lista.push(ultima);
  return lista;
}

export function Paginacao({
  total,
  pagina,
  porPagina,
  naPagina,
  nome = ['processo', 'processos'],
}: {
  total: number;
  pagina: number;
  porPagina: number;
  /** Quantas linhas vieram nesta página. */
  naPagina: number;
  /** Como chamar o que está sendo contado: um e vários. */
  nome?: [string, string];
}) {
  const mudar = useMudarUrl();
  const ultima = Math.max(1, Math.ceil(total / porPagina));
  const de = total === 0 ? 0 : (pagina - 1) * porPagina + 1;
  const ate = (pagina - 1) * porPagina + naPagina;
  const ir = (p: number) => mudar({ pagina: p > 1 ? String(p) : null }, true);
  return (
    <div className="flex flex-wrap items-center gap-3 px-1 text-sm text-neutral-700 tabular-nums">
      <span>
        Mostrando{' '}
        <b className="font-medium text-neutral-900">
          {fmtNum(de)}–{fmtNum(ate)}
        </b>{' '}
        de <b className="font-medium text-neutral-900">{fmtNum(total)}</b>{' '}
        {total === 1 ? nome[0] : nome[1]}
      </span>
      {ultima > 1 && (
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            aria-label="Página anterior"
            disabled={pagina <= 1}
            onClick={() => ir(pagina - 1)}
            className="grid size-9 place-content-center rounded-lg text-neutral-900 hover:bg-neutral-100 disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <ChevronLeft className="size-4" />
          </button>
          {paginasVisiveis(pagina, ultima).map((p, i) =>
            p === null ? (
              <span key={`r${i}`} className="w-6 text-center text-neutral-500">
                …
              </span>
            ) : (
              <Button
                key={p}
                type="button"
                variant={p === pagina ? 'default' : 'ghost'}
                onClick={() => ir(p)}
                aria-current={p === pagina ? 'page' : undefined}
                className="min-w-9 px-2 tabular-nums"
              >
                {fmtNum(p)}
              </Button>
            ),
          )}
          <button
            type="button"
            aria-label="Próxima página"
            disabled={pagina >= ultima}
            onClick={() => ir(pagina + 1)}
            className="grid size-9 place-content-center rounded-lg text-neutral-900 hover:bg-neutral-100 disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}
      <select
        value={porPagina}
        onChange={(e) => mudar({ por: e.target.value === '50' ? null : e.target.value })}
        aria-label="Processos por página"
        className={cn(
          'h-9 rounded-lg border border-neutral-200 bg-white px-2 text-neutral-900',
          ultima <= 1 && 'ml-auto',
        )}
      >
        {POR_PAGINA.map((n) => (
          <option key={n} value={n}>
            {n} por página
          </option>
        ))}
      </select>
    </div>
  );
}
