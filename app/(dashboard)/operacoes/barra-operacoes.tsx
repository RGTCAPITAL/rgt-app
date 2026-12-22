'use client';

/**
 * Visões e barra de filtros da lista de Operações (maquete operacoes-lista-1).
 * Mesmo desenho do Banco e do CRM (admin/prospeccao/filtros-barra.tsx,
 * crm/barra-crm.tsx): abas com contagem, busca, chips só do que está em uso,
 * "+ Filtro" (tecla F) e Ordem. Os campos e as contagens vêm prontos do
 * servidor (lib/operacoes/filtros-operacoes.ts); aqui só desenha e escreve na
 * URL, que recarrega a lista no servidor.
 */

import { useEffect, useRef, useState, type RefObject } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Popover } from '@base-ui/react/popover';
import {
  ArrowDownWideNarrow,
  Banknote,
  CalendarDays,
  ChevronDown,
  Columns3,
  FileText,
  FolderOpen,
  Gavel,
  Hourglass,
  Landmark,
  Layers,
  ListFilter,
  Scale,
  Search,
  Tag,
  UserRound,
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
import { buttonVariants } from '@/components/ui/button';
import {
  ORDENS_OPERACOES,
  PARAMS_FILTRO_OP,
  SEPARADOR_OP,
  VISOES_OPERACOES,
  type CampoFiltro,
  type FiltrosOperacoes,
  type GrupoFiltro,
  type ParamFiltroOp,
  type VisaoOperacoes,
} from '@/lib/operacoes/filtros-operacoes';
import { cn } from '@/lib/utils';

const fmtNum = (n: number) => n.toLocaleString('pt-BR');
const fmtBRL = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });

const ICONES: Record<ParamFiltroOp, LucideIcon> = {
  q: Search,
  etapa: Columns3,
  esfera: Layers,
  tipo: FileText,
  com: UserRound,
  dono: Users,
  advogado: Scale,
  prazo: Hourglass,
  docs: FolderOpen,
  esperando: Hourglass,
  devedor: Landmark,
  tribunal: Gavel,
  natureza: Tag,
  loa: Tag,
  faixa: Banknote,
  vmin: Banknote,
  vmax: Banknote,
  criada: CalendarDays,
  aceita: CalendarDays,
  paga: CalendarDays,
};

/** Escreve na URL e volta pra página 1 (o recorte mudou). */
function useMudarUrl() {
  const router = useRouter();
  const pathname = usePathname() ?? '/operacoes';
  const sp = useSearchParams();
  return (mudancas: Record<string, string | null>) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(mudancas)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    p.delete('page');
    const qs = p.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
}

function valoresDe(f: FiltrosOperacoes, chave: ParamFiltroOp): string[] {
  const v = f[chave];
  if (Array.isArray(v)) return v;
  if (v === null || v === '') return [];
  return [String(v)];
}

function juntar(chave: ParamFiltroOp, valores: string[]): string | null {
  return valores.length ? valores.join(SEPARADOR_OP[chave] ?? ',') : null;
}

// ---------------------------------------------------------------------------
// Visões
// ---------------------------------------------------------------------------

export function VisoesOperacoes({
  visao,
  contagens,
}: {
  visao: VisaoOperacoes;
  contagens: Record<VisaoOperacoes, number>;
}) {
  const mudar = useMudarUrl();
  const sp = useSearchParams();
  return (
    <nav className="flex items-end gap-0.5 overflow-x-auto border-b border-neutral-200 whitespace-nowrap">
      {VISOES_OPERACOES.map((v) => {
        const ativa = v.key === visao;
        const qtd = contagens[v.key];
        // Âmbar quando tem coisa pra cobrar; vermelho quando já passou do prazo.
        const sinal =
          qtd > 0 && v.key === 'paradas'
            ? 'vermelho'
            : qtd > 0 && v.key === 'vencem'
              ? 'ambar'
              : null;
        return (
          <button
            key={v.key}
            type="button"
            onClick={() =>
              // "Em andamento" é o padrão e some da URL, menos quando há etapa
              // marcada (aí a falta de visão quer dizer "Todas", ver lerFiltros).
              mudar({ visao: v.key === 'andamento' && !sp.get('etapa') ? null : v.key })
            }
            className={cn(
              'relative flex h-11 items-center gap-2 px-3 text-sm',
              ativa ? 'font-semibold text-neutral-900' : 'text-neutral-500 hover:text-neutral-900',
            )}
          >
            {sinal && (
              <span
                className={cn(
                  'size-1.5 rounded-full',
                  sinal === 'vermelho' ? 'bg-red-600' : 'bg-amber-500',
                )}
              />
            )}
            {v.rotulo}
            <span
              className={cn(
                'rounded px-1.5 text-xs tabular-nums',
                ativa ? 'bg-neutral-100 font-medium text-neutral-700' : 'text-neutral-500',
              )}
            >
              {fmtNum(qtd)}
            </span>
            {ativa && (
              <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-neutral-900" />
            )}
          </button>
        );
      })}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Barra
// ---------------------------------------------------------------------------

export function BarraOperacoes({
  grupos,
  filtros,
  ativos,
}: {
  grupos: GrupoFiltro[];
  filtros: FiltrosOperacoes;
  ativos: ParamFiltroOp[];
}) {
  const mudar = useMudarUrl();
  const [menuAberto, setMenuAberto] = useState(false);
  const busca = useRef<HTMLInputElement>(null);
  const barra = useRef<HTMLDivElement>(null);
  const campos = grupos.flatMap((g) => g.campos);
  const campo = (k: string) => campos.find((c) => c.chave === k);

  // "/" vai pra busca e "F" abre o "+ Filtro", fora de campo de texto (igual ao Banco).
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

  // Na barra: Com quem está e Tipo sempre (maquete); depois os outros em uso.
  const fixos: ParamFiltroOp[] = ['com', 'tipo'];
  const chipsAtivos = campos
    .map((c) => c.chave)
    .filter((k) => k !== 'q' && ativos.includes(k) && !fixos.includes(k));
  const ordemAtual = ORDENS_OPERACOES.find((o) => o.key === filtros.ordem) ?? ORDENS_OPERACOES[0];

  return (
    <div ref={barra} className="flex flex-wrap items-center gap-2">
      <div className="relative w-72 shrink-0">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-neutral-400" />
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
          placeholder="Nome, CPF ou nº do processo"
          aria-label="Buscar operação por nome do credor, CPF ou número do processo"
          className="h-9 w-full rounded-lg border border-neutral-200 bg-white pr-8 pl-8 text-sm outline-none placeholder:text-neutral-400 focus:border-neutral-900"
        />
        {filtros.q ? (
          <button
            type="button"
            aria-label="Limpar busca"
            onClick={() => mudar({ q: null })}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-neutral-500 hover:text-neutral-900"
          >
            <X className="size-3.5" />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-neutral-200 px-1 text-xs text-neutral-500">
            /
          </kbd>
        )}
      </div>
      <div className="mx-0.5 h-5 w-px bg-neutral-200" />

      {[...fixos, ...chipsAtivos].map((k) => {
        const c = campo(k);
        return c ? <Chip key={k} campo={c} filtros={filtros} /> : null;
      })}

      <MenuFiltro
        aberto={menuAberto}
        setAberto={setMenuAberto}
        grupos={grupos}
        filtros={filtros}
        ativos={ativos}
        ancora={barra}
      />
      {ativos.length > 0 && (
        <button
          type="button"
          onClick={() => mudar(Object.fromEntries(PARAMS_FILTRO_OP.map((k) => [k, null])))}
          className="h-9 px-2 text-sm text-neutral-700 underline-offset-2 hover:text-neutral-900 hover:underline"
        >
          Limpar
        </button>
      )}

      <div className="ml-auto">
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-neutral-700 hover:bg-neutral-100">
            <ArrowDownWideNarrow className="size-4 text-neutral-500" />
            Por etapa · {ordemAtual.rotulo.toLowerCase()}
            <ChevronDown className="size-4 text-neutral-400" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuRadioGroup
              value={filtros.ordem}
              // "Dias na etapa" é o padrão: some da URL pro link ficar limpo.
              onValueChange={(v: string) => mudar({ ordem: v === 'dias' ? null : v })}
            >
              {ORDENS_OPERACOES.map((o) => (
                <DropdownMenuRadioItem key={o.key} value={o.key}>
                  {o.rotulo}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function resumoDoCampo(campo: CampoFiltro, f: FiltrosOperacoes): string {
  const partes = valoresDe(f, campo.chave).map(
    (v) => campo.opcoes.find((o) => o.valor === v)?.rotulo ?? v,
  );
  if (campo.tipo === 'valor') {
    if (f.vmin !== null && f.vmax !== null) partes.push(`${fmtBRL(f.vmin)} a ${fmtBRL(f.vmax)}`);
    else if (f.vmin !== null) partes.push(`a partir de ${fmtBRL(f.vmin)}`);
    else if (f.vmax !== null) partes.push(`até ${fmtBRL(f.vmax)}`);
  }
  return partes.join(', ');
}

function Chip({ campo, filtros }: { campo: CampoFiltro; filtros: FiltrosOperacoes }) {
  const mudar = useMudarUrl();
  const [aberto, setAberto] = useState(false);
  const texto = resumoDoCampo(campo, filtros);
  const emUso = texto !== '';
  const Icone = ICONES[campo.chave];
  const limpar = () =>
    mudar(
      campo.tipo === 'valor' ? { faixa: null, vmin: null, vmax: null } : { [campo.chave]: null },
    );

  return (
    <Popover.Root open={aberto} onOpenChange={setAberto}>
      <div
        className={cn(
          'inline-flex min-h-9 max-w-full shrink-0 items-stretch overflow-hidden rounded-lg border bg-white text-sm',
          emUso ? 'border-neutral-300' : 'border-dashed border-neutral-300',
        )}
      >
        <Popover.Trigger
          className={cn(
            'flex min-w-0 items-center gap-1.5 px-3 py-1.5 text-left',
            emUso
              ? 'hover:bg-neutral-50'
              : 'whitespace-nowrap text-neutral-700 hover:text-neutral-900',
          )}
        >
          {emUso ? (
            <>
              <span className="shrink-0 whitespace-nowrap text-neutral-500">{campo.rotulo}:</span>
              {/* Sem truncate: o filtro em uso (e os centavos de valor) aparece inteiro;
                  se for longo, quebra a linha dentro do chip. */}
              <span className="min-w-0 font-medium break-words text-neutral-900 tabular-nums">
                {texto}
              </span>
            </>
          ) : (
            <>
              <Icone className="size-4 text-neutral-500" />
              {campo.rotulo}
            </>
          )}
        </Popover.Trigger>
        {emUso && (
          <button
            type="button"
            aria-label={`Tirar o filtro ${campo.rotulo}`}
            onClick={limpar}
            className="shrink-0 border-l border-neutral-200 px-2.5 text-neutral-500 hover:bg-neutral-50 hover:text-neutral-900"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-50">
          <Popover.Popup className="max-h-[70vh] w-72 overflow-y-auto rounded-xl border border-neutral-200 bg-white p-2 shadow-xl outline-none">
            <BlocoCampo campo={campo} filtros={filtros} termo="" limite={false} />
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
  ativos,
  ancora,
}: {
  aberto: boolean;
  setAberto: (v: boolean) => void;
  grupos: GrupoFiltro[];
  filtros: FiltrosOperacoes;
  ativos: ParamFiltroOp[];
  ancora: RefObject<HTMLDivElement | null>;
}) {
  const mudar = useMudarUrl();
  const [termo, setTermo] = useState('');
  const t = termo.trim().toLowerCase();
  // O termo procura no nome do campo e nas opções ("Alagoas" acha o devedor).
  const visiveis = grupos.map((g) => ({
    ...g,
    campos: g.campos.filter(
      (c) =>
        !t ||
        c.rotulo.toLowerCase().includes(t) ||
        c.opcoes.some((o) => o.rotulo.toLowerCase().includes(t)),
    ),
  }));
  const nenhum = visiveis.every((g) => g.campos.length === 0);

  return (
    <Popover.Root
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (!v) setTermo('');
      }}
    >
      <Popover.Trigger className={buttonVariants()}>
        <ListFilter className="size-4" />
        Filtro
        <kbd className="ml-0.5 rounded border border-white/30 px-1 text-xs text-white">F</kbd>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          anchor={ancora}
          side="bottom"
          align="start"
          sideOffset={6}
          className="z-50"
        >
          <Popover.Popup className="w-[min(1000px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-2xl outline-none">
            <div className="flex h-12 items-center gap-2 border-b border-neutral-100 px-4">
              <Search className="size-4 text-neutral-400" />
              <input
                autoFocus
                value={termo}
                onChange={(e) => setTermo(e.target.value)}
                placeholder="Filtrar por…"
                className="h-full flex-1 text-sm outline-none placeholder:text-neutral-400"
              />
              <span className="text-xs whitespace-nowrap text-neutral-500">
                contagens desta visão
              </span>
            </div>
            <div className="grid max-h-[65vh] grid-cols-1 gap-x-6 gap-y-4 overflow-y-auto p-4 sm:grid-cols-2 lg:grid-cols-4">
              {visiveis
                .filter((g) => g.campos.length > 0)
                .map((g) => (
                  <div key={g.titulo}>
                    <div className="flex h-7 items-center px-1.5 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
                      {g.titulo}
                    </div>
                    <div className="space-y-4">
                      {g.campos.map((c) => (
                        <BlocoCampo key={c.chave} campo={c} filtros={filtros} termo={t} limite />
                      ))}
                    </div>
                  </div>
                ))}
              {nenhum && (
                <div className="col-span-full px-2 py-6 text-sm text-neutral-700">
                  Nenhum campo com “{termo}”.
                </div>
              )}
            </div>
            <div className="flex h-12 items-center gap-2 border-t border-neutral-100 bg-neutral-50/60 px-4 text-sm whitespace-nowrap">
              <span className="flex items-center gap-1.5 text-neutral-500">
                <ArrowDownWideNarrow className="size-4" />
                Ordem:
              </span>
              {ORDENS_OPERACOES.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  onClick={() => mudar({ ordem: o.key === 'dias' ? null : o.key })}
                  className={cn(
                    'h-8 rounded-md px-2.5',
                    filtros.ordem === o.key
                      ? 'bg-white font-medium text-neutral-900 shadow-sm'
                      : 'text-neutral-600 hover:text-neutral-900',
                  )}
                >
                  {o.rotulo}
                </button>
              ))}
              {ativos.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    mudar(Object.fromEntries(PARAMS_FILTRO_OP.map((k) => [k, null])));
                    setAberto(false);
                  }}
                  className="ml-auto h-8 rounded-md px-2.5 text-neutral-700 hover:text-neutral-900"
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

const LIMITE_LONGA = 6;

/** Um campo com as opções marcáveis. Marcar já aplica (não tem botão Aplicar). */
function BlocoCampo({
  campo,
  filtros,
  termo,
  limite,
}: {
  campo: CampoFiltro;
  filtros: FiltrosOperacoes;
  termo: string;
  limite: boolean;
}) {
  const mudar = useMudarUrl();
  const [todas, setTodas] = useState(false);
  const chave = campo.chave;
  const atuais = valoresDe(filtros, chave);
  const Icone = ICONES[chave];
  const casaTermo = !termo || campo.rotulo.toLowerCase().includes(termo);
  const opcoes = campo.opcoes.filter((o) => casaTermo || o.rotulo.toLowerCase().includes(termo));
  const cortar = limite && campo.longa && !todas && !termo && opcoes.length > LIMITE_LONGA + 1;
  const mostradas = cortar ? opcoes.slice(0, LIMITE_LONGA) : opcoes;

  function alternar(valor: string) {
    if (campo.tipo === 'unico') {
      mudar({ [chave]: atuais.includes(valor) ? null : valor });
      return;
    }
    const novos = atuais.includes(valor) ? atuais.filter((v) => v !== valor) : [...atuais, valor];
    mudar({ [chave]: juntar(chave, novos) });
  }

  return (
    <div>
      <div className="flex h-7 items-center gap-1.5 px-1.5 text-sm font-semibold text-neutral-900">
        <Icone className="size-4 text-neutral-400" />
        <span className="truncate">{campo.rotulo}</span>
      </div>
      <div className="space-y-px">
        {mostradas.map((o) => {
          const marcado = atuais.includes(o.valor);
          return (
            <button
              key={o.valor}
              type="button"
              role={campo.tipo === 'unico' ? 'radio' : 'checkbox'}
              aria-checked={marcado}
              onClick={() => alternar(o.valor)}
              className={cn(
                'flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-neutral-50',
                marcado ? 'font-medium text-neutral-900' : 'text-neutral-700',
              )}
            >
              <span
                className={cn(
                  'flex size-4 shrink-0 items-center justify-center border',
                  campo.tipo === 'unico' ? 'rounded-full' : 'rounded-[3px]',
                  marcado ? 'border-neutral-900 bg-neutral-900' : 'border-neutral-300 bg-white',
                )}
              >
                {marcado && <span className="size-1.5 rounded-full bg-white" />}
              </span>
              {/* Sem truncate: nome inteiro (e faixa de valor com centavos), sem depender do mouse. */}
              <span className="min-w-0 flex-1 break-words">{o.rotulo}</span>
              <span className="text-xs font-normal text-neutral-500 tabular-nums">
                {fmtNum(o.qtd)}
              </span>
            </button>
          );
        })}
        {opcoes.length === 0 && (
          <div className="px-1.5 py-1 text-sm text-neutral-500">Nenhuma ainda</div>
        )}
        {cortar && (
          <button
            type="button"
            onClick={() => setTodas(true)}
            className="h-8 px-1.5 text-sm font-medium text-sky-700 hover:text-sky-800 hover:underline"
          >
            Ver todos ({fmtNum(opcoes.length)})
          </button>
        )}
      </div>
      {campo.tipo === 'valor' && <EntreValores filtros={filtros} />}
      {campo.dica && (
        <p className="mt-1.5 px-1.5 text-sm leading-snug text-neutral-700">{campo.dica}</p>
      )}
    </div>
  );
}

/** "Entre R$ __ e R$ __": aplica no Enter ou ao sair do campo. */
function EntreValores({ filtros }: { filtros: FiltrosOperacoes }) {
  const mudar = useMudarUrl();
  const n = (s: string) => {
    const limpo = s.replace(/[R$\s.]/g, '').replace(',', '.');
    return limpo && Number.isFinite(Number(limpo)) ? String(Number(limpo)) : null;
  };
  const campo = (k: 'vmin' | 'vmax') => (
    <input
      key={`${k}-${filtros[k]}`}
      inputMode="decimal"
      defaultValue={filtros[k] !== null ? String(filtros[k]).replace('.', ',') : ''}
      onKeyDown={(e) => e.key === 'Enter' && mudar({ [k]: n(e.currentTarget.value) })}
      onBlur={(e) => {
        const v = n(e.currentTarget.value);
        if (v !== (filtros[k] !== null ? String(filtros[k]) : null)) mudar({ [k]: v });
      }}
      placeholder="0,00"
      aria-label={k === 'vmin' ? 'Valor mínimo em reais' : 'Valor máximo em reais'}
      className="h-8 w-full min-w-0 rounded-md border border-neutral-200 bg-white px-2 text-sm tabular-nums outline-none placeholder:text-neutral-400 focus:border-neutral-900"
    />
  );
  return (
    <div className="mt-2 flex items-center gap-1.5 px-1.5 text-sm text-neutral-700">
      <span className="shrink-0">Entre R$</span>
      {campo('vmin')}
      <span className="shrink-0">e</span>
      {campo('vmax')}
    </div>
  );
}
