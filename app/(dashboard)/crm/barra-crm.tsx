'use client';

/**
 * Visões e barra de filtros do CRM (maquete crm-1). Mesmo desenho da barra do
 * Banco de processos (admin/prospeccao/filtros-barra.tsx): abas com contagem,
 * busca, chips só do que está em uso, "+ Filtro" (tecla F) e Ordem. A
 * diferença: o Banco filtra no banco (são ~10 mil processos); o CRM carrega a
 * pasta inteira e filtra em memória, então todo campo mostra quantos credores
 * cada opção tem e a URL muda sem recarregar a página.
 */

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Popover } from '@base-ui/react/popover';
import {
  ArrowDownWideNarrow,
  Banknote,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  CircleDot,
  Columns3,
  FileText,
  Folder,
  Gavel,
  Hourglass,
  Landmark,
  Layers,
  List,
  ListFilter,
  LogIn,
  Phone,
  PhoneOff,
  Scale,
  Search,
  Send,
  Tag,
  UserRound,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { STATUS_LEAD, labelOrigem } from '@/lib/leads';
import {
  FAIXAS_VALOR_CRM,
  ORDENS_CRM,
  PARAMS_FILTRO_CRM,
  SEPARADOR_CRM,
  VISOES_CRM,
  cabeNaVisao,
  campoProcesso,
  casaCampo,
  casaFiltros,
  devedorDoLead,
  filtrosAtivosCrm,
  lerFiltrosCrm,
  motivoDoLead,
  type Agora,
  type FiltrosCrm,
  type LeadFiltravel,
  type OrdemCrm,
  type ParamFiltroCrm,
  type VisaoCrm,
} from '@/lib/crm/filtros-crm';
import { cn } from '@/lib/utils';

const fmtNum = (n: number) => n.toLocaleString('pt-BR');
const fmtBRL = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });

/**
 * Escreve na URL sem ir ao servidor: os filtros são aplicados aqui no
 * navegador, e o useSearchParams acompanha o pushState (Next 14.1+). A pasta
 * (`dono`) é a exceção: ela muda o que o servidor carrega, e vai por Link.
 */
export function useMudarUrlCrm() {
  const pathname = usePathname() ?? '/crm';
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

export function useFiltrosCrm(): FiltrosCrm {
  const sp = useSearchParams();
  return useMemo(() => lerFiltrosCrm((k) => sp.get(k)), [sp]);
}

// ---------------------------------------------------------------------------
// Campos do "+ Filtro"
// ---------------------------------------------------------------------------

type Opcao = { valor: string; rotulo: string; qtd: number };

type Campo = {
  chave: ParamFiltroCrm | 'dono';
  rotulo: string;
  icone: LucideIcon;
  /** unico = escolhe um (rádio); multi = marca vários. */
  tipo: 'multi' | 'unico' | 'valor';
  opcoes: Opcao[];
  /** Pasta: muda o que o servidor carrega, vai por link. */
  hrefDe?: (valor: string | null) => string;
  /** Lista longa (devedor, tribunal): mostra as primeiras e "ver todos". */
  longa?: boolean;
  dica?: string;
};

type Grupo = { titulo: string; campos: Campo[] };

export type PastaOpcao = { chave: string; nome: string; qtd: number };

function valoresDe(f: FiltrosCrm, chave: ParamFiltroCrm): string[] {
  const v = f[chave];
  if (Array.isArray(v)) return v;
  if (v === null || v === '') return [];
  return [String(v)];
}

function juntar(chave: ParamFiltroCrm, valores: string[]): string | null {
  return valores.length ? valores.join(SEPARADOR_CRM[chave] ?? ',') : null;
}

/**
 * Monta os campos com as contagens. Cada opção conta os credores que ficam
 * com ela marcada, mantidos os outros filtros e a visão (o próprio campo sai
 * da conta, senão as opções não marcadas dariam sempre zero).
 */
function montarGrupos({
  leads,
  filtros,
  agora,
  pastas,
  hrefPasta,
}: {
  leads: readonly LeadFiltravel[];
  filtros: FiltrosCrm;
  agora: Agora;
  pastas: PastaOpcao[];
  hrefPasta: (chave: string | null) => string;
}): Grupo[] {
  const naVisao = leads.filter((l) => cabeNaVisao(filtros.visao, l, agora));
  const base = (campo: ParamFiltroCrm) =>
    naVisao.filter((l) => casaFiltros(l, filtros, agora, campo));
  // Conta como se só aquele valor estivesse marcado no campo.
  const contar = (campo: ParamFiltroCrm, valor: string, extra?: Partial<FiltrosCrm>) => {
    const f: FiltrosCrm = {
      ...filtros,
      ...(Array.isArray(filtros[campo]) ? { [campo]: [valor] } : { [campo]: valor }),
      ...extra,
    } as FiltrosCrm;
    return base(campo).filter((l) => casaCampo(l, campo, f, agora)).length;
  };
  const op = (campo: ParamFiltroCrm, valor: string, rotulo: string): Opcao => ({
    valor,
    rotulo,
    qtd:
      campo === 'parado' || campo === 'proposta'
        ? (() => {
            const f = { ...filtros, [campo]: Number(valor) } as FiltrosCrm;
            return base(campo).filter((l) => casaCampo(l, campo, f, agora)).length;
          })()
        : contar(campo, valor),
  });
  // Opções tiradas dos próprios credores (devedor, tribunal, LOA, motivo).
  const distintos = (
    campo: ParamFiltroCrm,
    de: (l: LeadFiltravel) => string | null,
    rotuloSem = 'Não identificado',
    ordenar: 'qtd' | 'valor' = 'qtd',
  ): Opcao[] => {
    const qtd = new Map<string, number>();
    for (const l of base(campo)) {
      const v = de(l);
      if (v !== null) qtd.set(v, (qtd.get(v) ?? 0) + 1);
    }
    // Opção marcada que zerou continua na lista, pra dar pra desmarcar.
    for (const v of valoresDe(filtros, campo)) if (!qtd.has(v)) qtd.set(v, 0);
    return [...qtd.entries()]
      .sort((a, b) =>
        a[0] === 'sem'
          ? 1
          : b[0] === 'sem'
            ? -1
            : ordenar === 'qtd'
              ? b[1] - a[1]
              : a[0].localeCompare(b[0]),
      )
      .map(([valor, n]) => ({ valor, rotulo: valor === 'sem' ? rotuloSem : valor, qtd: n }));
  };

  const origens = [...new Set([...leads.map((l) => l.origem), ...filtros.origem])];

  return [
    {
      titulo: 'Andamento',
      campos: [
        {
          chave: 'etapa',
          rotulo: 'Etapa',
          icone: Columns3,
          tipo: 'multi',
          dica: 'No quadro, as colunas fora da etapa ficam apagadas.',
          opcoes: STATUS_LEAD.map((s) => op('etapa', s.value, s.label)),
        },
        {
          chave: 'retorno',
          rotulo: 'Retorno',
          icone: CalendarClock,
          tipo: 'multi',
          opcoes: [
            op('retorno', 'hoje', 'Hoje'),
            op('retorno', 'atrasado', 'Atrasado'),
            op('retorno', 'proximos', 'Próximos 7 dias'),
            op('retorno', 'sem', 'Sem retorno marcado'),
          ],
        },
        {
          chave: 'parado',
          rotulo: 'Parado na mesma etapa',
          icone: Hourglass,
          tipo: 'unico',
          opcoes: [
            op('parado', '7', 'Há mais de 7 dias'),
            op('parado', '14', 'Há mais de 14 dias'),
          ],
        },
        {
          chave: 'primeiro',
          rotulo: 'Primeiro contato',
          icone: CircleDot,
          tipo: 'unico',
          dica: 'Pelo WhatsApp da RGT. Quem chamou pelo próprio celular move o cartão.',
          opcoes: [
            op('primeiro', 'sem', 'Sem primeiro contato'),
            op('primeiro', 'ja', 'Já contatado'),
          ],
        },
        {
          chave: 'proposta',
          rotulo: 'Proposta sem resposta',
          icone: Send,
          tipo: 'unico',
          opcoes: [
            op('proposta', '3', 'Há mais de 3 dias'),
            op('proposta', '7', 'Há mais de 7 dias'),
          ],
        },
      ],
    },
    {
      titulo: 'Pasta',
      campos: [
        ...(pastas.length
          ? [
              {
                chave: 'dono' as const,
                rotulo: 'Dono',
                icone: UserRound,
                tipo: 'unico' as const,
                hrefDe: hrefPasta,
                dica: 'Também nas pastas do topo.',
                opcoes: pastas.map((p) => ({ valor: p.chave, rotulo: p.nome, qtd: p.qtd })),
              },
            ]
          : []),
        {
          chave: 'dia',
          rotulo: 'Dia da pasta',
          icone: CalendarDays,
          tipo: 'multi',
          dica: 'Amanhã = distribuído pra um dia que ainda não chegou.',
          opcoes: [op('dia', 'hoje', 'Hoje'), op('dia', 'amanha', 'Amanhã ou depois')],
        },
      ],
    },
    {
      titulo: 'Fechamento',
      campos: [
        {
          chave: 'perda',
          rotulo: 'Motivo da perda',
          icone: XCircle,
          tipo: 'multi',
          longa: true,
          opcoes: distintos('perda', (l) => (l.status === 'perdido' ? motivoDoLead(l) : null)),
        },
        {
          chave: 'fechado',
          rotulo: 'Ganho ou perdido em',
          icone: CalendarDays,
          tipo: 'unico',
          opcoes: [
            op('fechado', 'mes', 'Este mês'),
            op('fechado', 'mes-passado', 'Mês passado'),
            op('fechado', 'trimestre', 'Este trimestre'),
          ],
        },
      ],
    },
    {
      titulo: 'Credor e contato',
      campos: [
        {
          chave: 'contato',
          rotulo: 'Contato',
          icone: Phone,
          tipo: 'multi',
          opcoes: [op('contato', 'com', 'Com telefone'), op('contato', 'sem', 'Sem telefone')],
        },
        {
          chave: 'origem',
          rotulo: 'Origem',
          icone: LogIn,
          tipo: 'multi',
          opcoes: origens.map((o) => op('origem', o, labelOrigem(o))),
        },
      ],
    },
    {
      titulo: 'Processo',
      campos: [
        {
          chave: 'devedor',
          rotulo: 'Devedor',
          icone: Landmark,
          tipo: 'multi',
          longa: true,
          opcoes: distintos('devedor', devedorDoLead),
        },
        {
          chave: 'faixa',
          rotulo: 'Valor',
          icone: Banknote,
          tipo: 'valor',
          dica: 'Valor da proposta; sem proposta, o do processo.',
          opcoes: FAIXAS_VALOR_CRM.map((fx) => op('faixa', fx.key, fx.rotulo)),
        },
        {
          chave: 'tipo',
          rotulo: 'Tipo',
          icone: FileText,
          tipo: 'multi',
          opcoes: distintos('tipo', (l) => campoProcesso(l, 'tipo')),
        },
      ],
    },
    {
      titulo: '',
      campos: [
        {
          chave: 'tribunal',
          rotulo: 'Tribunal',
          icone: Gavel,
          tipo: 'multi',
          longa: true,
          opcoes: distintos('tribunal', (l) => campoProcesso(l, 'tribunal')),
        },
        {
          chave: 'natureza',
          rotulo: 'Natureza',
          icone: Scale,
          tipo: 'multi',
          opcoes: distintos('natureza', (l) => campoProcesso(l, 'natureza')),
        },
        {
          chave: 'esfera',
          rotulo: 'Esfera',
          icone: Layers,
          tipo: 'multi',
          opcoes: distintos('esfera', (l) => campoProcesso(l, 'esfera')),
        },
        {
          chave: 'loa',
          rotulo: 'LOA (ano de pagamento)',
          icone: Tag,
          tipo: 'multi',
          opcoes: distintos('loa', (l) => campoProcesso(l, 'loa'), 'Não identificado', 'valor'),
        },
      ],
    },
  ];
}

// ---------------------------------------------------------------------------
// Visões
// ---------------------------------------------------------------------------

export function VisoesCrm({
  visao,
  contagens,
}: {
  visao: VisaoCrm;
  contagens: Record<VisaoCrm, number>;
}) {
  const mudar = useMudarUrlCrm();
  return (
    <nav className="flex items-end gap-0.5 overflow-x-auto border-b border-neutral-200 whitespace-nowrap">
      {VISOES_CRM.map((v) => {
        const ativa = v.key === visao;
        const qtd = contagens[v.key];
        // Âmbar quando tem coisa pra cobrar (atrasado, parado, sem resposta).
        const alerta = qtd > 0 && v.key !== 'todos' && v.key !== 'retorno-hoje';
        return (
          <button
            key={v.key}
            type="button"
            onClick={() => mudar({ visao: v.key === 'todos' ? null : v.key })}
            className={cn(
              'relative flex h-10 items-center gap-2 px-2.5 text-[13px]',
              ativa ? 'font-semibold text-neutral-900' : 'text-neutral-500 hover:text-neutral-900',
            )}
          >
            {v.rotulo}
            <span
              className={cn(
                'rounded px-1.5 text-xs tabular-nums',
                alerta
                  ? 'bg-amber-50 font-medium text-amber-800'
                  : ativa
                    ? 'bg-neutral-100 font-medium text-neutral-600'
                    : 'text-neutral-400',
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

export function BarraCrm({
  leads,
  agora,
  pastas,
  hrefPasta,
  nomePasta,
  donoAtual,
  modo,
}: {
  /** Todos os credores carregados (a pasta inteira). */
  leads: readonly LeadFiltravel[];
  agora: Agora;
  /** Pastas pro campo Dono; vazio pra quem só vê a própria. */
  pastas: PastaOpcao[];
  hrefPasta: (chave: string | null) => string;
  nomePasta: string;
  donoAtual: string | null;
  modo: 'quadro' | 'lista';
}) {
  const filtros = useFiltrosCrm();
  const mudar = useMudarUrlCrm();
  const ativos = filtrosAtivosCrm(filtros);
  const [menuAberto, setMenuAberto] = useState(false);
  const busca = useRef<HTMLInputElement>(null);
  const barra = useRef<HTMLDivElement>(null);

  const grupos = useMemo(
    () => montarGrupos({ leads, filtros, agora, pastas, hrefPasta }),
    [leads, filtros, agora, pastas, hrefPasta],
  );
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

  // Na barra: Devedor e Valor sempre (maquete crm-1); depois os outros em uso.
  const fixos: ParamFiltroCrm[] = ['devedor', 'faixa'];
  const chipsAtivos = campos
    .map((c) => c.chave)
    .filter(
      (k): k is ParamFiltroCrm =>
        k !== 'dono' && (ativos as string[]).includes(k) && !fixos.includes(k as ParamFiltroCrm),
    );
  const semTelefone = leads.filter(
    (l) =>
      !l.telefone &&
      cabeNaVisao(filtros.visao, l, agora) &&
      casaFiltros(l, filtros, agora, 'contato'),
  ).length;
  const atalhoSemTelefone = filtros.contato.length === 1 && filtros.contato[0] === 'sem';
  const ordemAtual = ORDENS_CRM.find((o) => o.key === filtros.ordem) ?? ORDENS_CRM[0];

  return (
    <div ref={barra} className="flex flex-wrap items-center gap-2">
      <div className="flex h-8 items-center gap-0.5 rounded-lg border border-neutral-200 bg-white p-0.5 text-[13px]">
        {(
          [
            ['quadro', 'Quadro', Columns3],
            ['lista', 'Lista', List],
          ] as const
        ).map(([k, rotulo, Icone]) => (
          <button
            key={k}
            type="button"
            onClick={() => mudar({ modo: k === 'quadro' ? null : k })}
            aria-pressed={modo === k}
            className={cn(
              'flex h-full items-center gap-1.5 rounded-md px-2',
              modo === k
                ? 'bg-neutral-100 font-medium text-neutral-900'
                : 'text-neutral-500 hover:text-neutral-900',
            )}
          >
            <Icone className="size-3.5" />
            {rotulo}
          </button>
        ))}
      </div>

      <div className="relative w-64 shrink-0">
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
          placeholder="Nome, CPF ou processo"
          aria-label="Buscar credor por nome, CPF ou número do processo"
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
      <div className="mx-0.5 h-5 w-px bg-neutral-200" />

      {donoAtual && campo('dono') && <ChipPasta nome={nomePasta} href={hrefPasta(null)} />}
      {fixos.map((k) => {
        const c = campo(k);
        return c ? <Chip key={k} campo={c} filtros={filtros} /> : null;
      })}
      {chipsAtivos.map((k) => {
        const c = campo(k);
        return c ? <Chip key={k} campo={c} filtros={filtros} /> : null;
      })}
      {semTelefone > 0 && !filtros.contato.length && (
        <button
          type="button"
          onClick={() => mudar({ contato: 'sem' })}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-neutral-300 bg-white px-2.5 text-[13px] text-neutral-500 hover:text-neutral-900"
        >
          <PhoneOff className="size-3.5" />
          Sem telefone
          <span className="text-xs text-neutral-400 tabular-nums">{fmtNum(semTelefone)}</span>
        </button>
      )}

      <MenuFiltro
        aberto={menuAberto}
        setAberto={setMenuAberto}
        grupos={grupos}
        filtros={filtros}
        ancora={barra}
        nomePasta={nomePasta}
      />
      {(ativos.length > 0 || atalhoSemTelefone) && (
        <button
          type="button"
          onClick={() => mudar(Object.fromEntries(PARAMS_FILTRO_CRM.map((k) => [k, null])))}
          className="h-8 px-1.5 text-[13px] text-neutral-500 underline-offset-2 hover:text-neutral-900 hover:underline"
        >
          Limpar
        </button>
      )}

      <div className="ml-auto">
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] text-neutral-700 hover:bg-neutral-100">
            <ArrowDownWideNarrow className="size-3.5 text-neutral-500" />
            {ordemAtual.rotulo}
            <ChevronDown className="size-3.5 text-neutral-400" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuRadioGroup
              value={filtros.ordem}
              // "Maior valor" é o padrão: some da URL pro link ficar limpo.
              onValueChange={(v: string) => mudar({ ordem: v === 'valor' ? null : v })}
            >
              {ORDENS_CRM.map((o) => (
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

/** Pasta aberta vira chip (tirar = voltar pra Todas). Vai ao servidor: é Link. */
function ChipPasta({ nome, href }: { nome: string; href: string }) {
  return (
    <span className="inline-flex h-8 shrink-0 items-center overflow-hidden rounded-lg border border-neutral-200 bg-white text-[13px] whitespace-nowrap">
      <span className="flex h-full items-center gap-1.5 px-2.5">
        <Folder className="size-3.5 text-neutral-400" />
        <span className="text-neutral-500">Pasta</span>
        <span className="max-w-48 truncate font-medium text-neutral-900">{nome}</span>
      </span>
      <Link
        href={href}
        aria-label="Voltar pra todas as pastas"
        className="flex h-full items-center border-l border-neutral-100 px-2 text-neutral-400 hover:bg-neutral-50 hover:text-neutral-900"
      >
        <X className="size-3.5" />
      </Link>
    </span>
  );
}

function resumoDoCampo(campo: Campo, f: FiltrosCrm): string {
  if (campo.chave === 'dono') return '';
  const valores = valoresDe(f, campo.chave);
  const partes = valores.map((v) => campo.opcoes.find((o) => o.valor === v)?.rotulo ?? v);
  if (campo.tipo === 'valor') {
    if (f.vmin !== null && f.vmax !== null) partes.push(`${fmtBRL(f.vmin)} a ${fmtBRL(f.vmax)}`);
    else if (f.vmin !== null) partes.push(`a partir de ${fmtBRL(f.vmin)}`);
    else if (f.vmax !== null) partes.push(`até ${fmtBRL(f.vmax)}`);
  }
  return partes.join(', ');
}

function Chip({ campo, filtros }: { campo: Campo; filtros: FiltrosCrm }) {
  const mudar = useMudarUrlCrm();
  const [aberto, setAberto] = useState(false);
  const chave = campo.chave as ParamFiltroCrm;
  const texto = resumoDoCampo(campo, filtros);
  const emUso = texto !== '';
  const limpar = () =>
    mudar(campo.tipo === 'valor' ? { faixa: null, vmin: null, vmax: null } : { [chave]: null });

  return (
    <Popover.Root open={aberto} onOpenChange={setAberto}>
      <div
        className={cn(
          'inline-flex h-8 shrink-0 items-center overflow-hidden rounded-lg border bg-white text-[13px] whitespace-nowrap',
          emUso ? 'border-neutral-200' : 'border-dashed border-neutral-300',
        )}
      >
        <Popover.Trigger
          className={cn(
            'flex h-full items-center gap-1.5 px-2.5',
            emUso ? 'hover:bg-neutral-50' : 'text-neutral-500 hover:text-neutral-900',
          )}
        >
          {emUso ? (
            <>
              <span className="text-neutral-500">{campo.rotulo}:</span>
              <span className="max-w-64 truncate font-medium text-neutral-900 tabular-nums">
                {texto}
              </span>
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
            onClick={limpar}
            className="h-full border-l border-neutral-100 px-2 text-neutral-400 hover:bg-neutral-50 hover:text-neutral-900"
          >
            <X className="size-3.5" />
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
  ancora,
  nomePasta,
}: {
  aberto: boolean;
  setAberto: (v: boolean) => void;
  grupos: Grupo[];
  filtros: FiltrosCrm;
  ancora: RefObject<HTMLDivElement | null>;
  nomePasta: string;
}) {
  const mudar = useMudarUrlCrm();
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
  // Cinco colunas, como na maquete: Andamento | Pasta + Fechamento | Credor | Processo | Processo.
  const colunas = [[0], [1, 2], [3], [4], [5]].map((ids) =>
    ids.map((i) => visiveis[i]).filter((g) => g && g.campos.length > 0),
  );
  const nenhum = visiveis.every((g) => g.campos.length === 0);

  return (
    <Popover.Root
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (!v) setTermo('');
      }}
    >
      <Popover.Trigger className="flex h-8 items-center gap-1.5 rounded-lg bg-neutral-900 px-2.5 text-[13px] font-medium text-white hover:bg-neutral-800">
        <ListFilter className="size-3.5" />
        Filtro
        <kbd className="ml-0.5 rounded border border-white/25 px-1 text-[10.5px] text-white/70">
          F
        </kbd>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          anchor={ancora}
          side="bottom"
          align="start"
          sideOffset={6}
          className="z-50"
        >
          <Popover.Popup className="w-[min(1150px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-2xl outline-none">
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
                <span className="font-medium text-neutral-600">{nomePasta}</span>
              </span>
            </div>
            <div className="grid max-h-[65vh] grid-cols-1 gap-x-4 overflow-y-auto p-3 sm:grid-cols-3 lg:grid-cols-5">
              {colunas.map((col, i) => (
                <div key={i} className="space-y-3">
                  {col.map((g, j) => (
                    <div key={j}>
                      {/* A 2ª coluna de Processo não tem título: só alinha. */}
                      <div className="flex h-6 items-center px-1.5 text-[10.5px] font-semibold tracking-[0.08em] text-neutral-400 uppercase">
                        {g.titulo}
                      </div>
                      <div className="space-y-3">
                        {g.campos.map((c) => (
                          <BlocoCampo key={c.chave} campo={c} filtros={filtros} termo={t} limite />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
              {nenhum && (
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
              {ORDENS_CRM.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  onClick={() => mudar({ ordem: o.key === 'valor' ? null : (o.key as OrdemCrm) })}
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
              {filtrosAtivosCrm(filtros).length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    mudar(Object.fromEntries(PARAMS_FILTRO_CRM.map((k) => [k, null])));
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

const LIMITE_LONGA = 6;

/** Um campo com as opções marcáveis. Marcar já aplica (não tem botão Aplicar). */
function BlocoCampo({
  campo,
  filtros,
  termo,
  limite,
}: {
  campo: Campo;
  filtros: FiltrosCrm;
  termo: string;
  /** No menu grande a lista longa mostra as primeiras; no chip, todas. */
  limite: boolean;
}) {
  const mudar = useMudarUrlCrm();
  const sp = useSearchParams();
  const [todas, setTodas] = useState(false);
  const chave = campo.chave;
  const atuais = chave === 'dono' ? [sp.get('dono') ?? ''] : valoresDe(filtros, chave);
  const casaTermo = !termo || campo.rotulo.toLowerCase().includes(termo);
  const opcoes = campo.opcoes.filter((o) => casaTermo || o.rotulo.toLowerCase().includes(termo));
  const cortar = limite && campo.longa && !todas && !termo && opcoes.length > LIMITE_LONGA + 1;
  const mostradas = cortar ? opcoes.slice(0, LIMITE_LONGA) : opcoes;

  function alternar(valor: string) {
    if (chave === 'dono') return;
    if (campo.tipo === 'unico') {
      mudar({ [chave]: atuais.includes(valor) ? null : valor });
      return;
    }
    const novos = atuais.includes(valor) ? atuais.filter((v) => v !== valor) : [...atuais, valor];
    mudar({ [chave]: juntar(chave, novos) });
  }

  return (
    <div>
      <div className="flex h-6 items-center gap-1.5 px-1.5 text-[12.5px] font-semibold text-neutral-900">
        <campo.icone className="size-3.5 text-neutral-400" />
        <span className="truncate">{campo.rotulo}</span>
      </div>
      <div className="space-y-px">
        {mostradas.map((o) => {
          const marcado = atuais.includes(o.valor);
          const classe = cn(
            'flex h-[26px] w-full cursor-pointer items-center gap-2 rounded-md px-1.5 text-left text-[12.5px] hover:bg-neutral-50',
            marcado ? 'font-medium text-neutral-900' : 'text-neutral-700',
          );
          const marca = (
            <span
              className={cn(
                'flex size-3.5 shrink-0 items-center justify-center border',
                campo.tipo === 'unico' ? 'rounded-full' : 'rounded-[3px]',
                marcado ? 'border-neutral-900 bg-neutral-900' : 'border-neutral-300 bg-white',
              )}
            >
              {marcado && <span className="size-1.5 rounded-full bg-white" />}
            </span>
          );
          const conteudo = (
            <>
              {marca}
              <span className="min-w-0 flex-1 truncate" title={o.rotulo}>
                {o.rotulo}
              </span>
              <span className="text-[11.5px] font-normal text-neutral-400 tabular-nums">
                {fmtNum(o.qtd)}
              </span>
            </>
          );
          // Dono (pasta) troca o que o servidor carrega: é link de verdade.
          return campo.hrefDe ? (
            <Link
              key={o.valor}
              href={campo.hrefDe(marcado ? null : o.valor)}
              scroll={false}
              className={classe}
            >
              {conteudo}
            </Link>
          ) : (
            <button
              key={o.valor}
              type="button"
              role={campo.tipo === 'unico' ? 'radio' : 'checkbox'}
              aria-checked={marcado}
              onClick={() => alternar(o.valor)}
              className={classe}
            >
              {conteudo}
            </button>
          );
        })}
        {opcoes.length === 0 && (
          <div className="px-1.5 py-1 text-[12px] text-neutral-400">
            Nenhum credor com isso ainda
          </div>
        )}
        {cortar && (
          <button
            type="button"
            onClick={() => setTodas(true)}
            className="h-[26px] px-1.5 text-[12px] text-neutral-500 hover:text-neutral-900"
          >
            Ver todos ({fmtNum(opcoes.length)})
          </button>
        )}
      </div>
      {campo.tipo === 'valor' && <EntreValores filtros={filtros} />}
      {campo.dica && (
        <p className="mt-1 px-1.5 text-[11px] leading-snug text-neutral-400">{campo.dica}</p>
      )}
    </div>
  );
}

/** "Entre R$ __ e R$ __": aplica no Enter ou ao sair do campo. */
function EntreValores({ filtros }: { filtros: FiltrosCrm }) {
  const mudar = useMudarUrlCrm();
  const n = (s: string) => {
    const limpo = s.replace(/[R$\s.]/g, '').replace(',', '.');
    return limpo && Number.isFinite(Number(limpo)) ? String(Number(limpo)) : null;
  };
  const campo = (k: 'vmin' | 'vmax', ph: string) => (
    <input
      key={`${k}-${filtros[k]}`}
      inputMode="decimal"
      defaultValue={filtros[k] !== null ? String(filtros[k]).replace('.', ',') : ''}
      onKeyDown={(e) => e.key === 'Enter' && mudar({ [k]: n(e.currentTarget.value) })}
      onBlur={(e) => {
        const v = n(e.currentTarget.value);
        if (v !== (filtros[k] !== null ? String(filtros[k]) : null)) mudar({ [k]: v });
      }}
      placeholder={ph}
      aria-label={k === 'vmin' ? 'Valor mínimo em reais' : 'Valor máximo em reais'}
      className="h-7 w-full min-w-0 rounded-md border border-neutral-200 bg-white px-1.5 text-[12px] tabular-nums outline-none focus:border-neutral-900"
    />
  );
  return (
    <div className="mt-1 flex items-center gap-1 px-1.5 text-[12px] text-neutral-500">
      <span className="shrink-0">Entre R$</span>
      {campo('vmin', '0,00')}
      <span className="shrink-0">e</span>
      {campo('vmax', '0,00')}
    </div>
  );
}
