'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { Copy, Inbox, Search, X } from 'lucide-react';
import { Card } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { ItemConferencia } from '@/lib/conferencia/tipos';
import { mascararCnj } from '@/lib/djen/mappers';
import { interpretarBusca } from '@/lib/prospeccao/filtros-banco';
import { cn } from '@/lib/utils';
import { Paginacao } from '../../filtros-barra';
import { Avisos, Etiqueta } from '../etiqueta';
import {
  chaveDe,
  detalheDaVenda,
  fmtBRL,
  fmtNum,
  nomeDoCredor,
  rotuloDe,
  type Chave,
} from '../textos';
import { copiarNumero, PainelItem } from './painel-item';

/** A lista de precatórios: busca, tabela e o painel que abre no clique. */
export function Resultado({
  itens,
  total,
  situacao,
  q,
  pagina,
  porPagina,
  hoje,
}: {
  itens: ItemConferencia[];
  total: number;
  situacao: Chave | undefined;
  q: string;
  pagina: number;
  porPagina: number;
  hoje: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [aberto, setAberto] = useState<string | null>(null);
  // Outra página, cartão ou busca: fecha o painel, senão ele reabria na volta.
  const lista = `${situacao ?? ''}|${q}|${pagina}|${porPagina}`;
  const [listaAntes, setListaAntes] = useState(lista);
  if (lista !== listaAntes) {
    setListaAntes(lista);
    setAberto(null);
  }
  // Pela lista atual: a página se atualiza sozinha e o painel acompanha.
  const item = itens.find((i) => i.id === aberto);

  // No celular os cartões enchem a tela e a lista fica embaixo: sem isto, tocar
  // em um cartão parecia não fazer nada.
  const titulo = useRef<HTMLHeadingElement>(null);
  const situacaoAntes = useRef(situacao);
  useEffect(() => {
    if (situacaoAntes.current === situacao) return;
    situacaoAntes.current = situacao;
    const topo = titulo.current?.getBoundingClientRect().top ?? 0;
    if (topo > window.innerHeight - 200) titulo.current?.scrollIntoView({ behavior: 'smooth' });
  }, [situacao]);

  function mudar(mudancas: { q?: string | null; situacao?: null }) {
    const p = new URLSearchParams(sp.toString());
    p.delete('pagina');
    for (const [k, v] of Object.entries(mudancas)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    const qs = p.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  function buscar(texto: string) {
    if (texto.trim() && !interpretarBusca(texto)) {
      toast.error('Digite ao menos 3 dígitos do número ou 3 letras do nome.');
      return;
    }
    mudar({ q: texto.trim() || null });
  }

  function cliqueNaLinha(e: React.MouseEvent, id: string) {
    if ((e.target as HTMLElement).closest('button, a')) return;
    // Quem está selecionando o número para copiar não quer abrir o painel.
    if (window.getSelection()?.toString()) return;
    setAberto(id);
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          ref={titulo}
          className="scroll-mt-20 text-base font-semibold text-neutral-900 tabular-nums"
        >
          {situacao ? rotuloDe(situacao) : 'Todos'}: {fmtNum(total)}
          {situacao && (
            <button
              type="button"
              onClick={() => mudar({ situacao: null })}
              className="ml-3 text-sm font-medium text-sky-700 hover:underline"
            >
              Ver todos
            </button>
          )}
        </h2>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            buscar(String(new FormData(e.currentTarget).get('q') ?? ''));
          }}
          className="relative w-full sm:w-80"
        >
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-400"
            aria-hidden
          />
          <input
            // key: limpar a busca pela URL também limpa o campo.
            key={q}
            name="q"
            defaultValue={q}
            enterKeyHint="search"
            placeholder="Nome do credor ou número"
            aria-label="Buscar por nome do credor ou número"
            className="h-10 w-full rounded-lg border border-neutral-200 bg-white pr-9 pl-9 text-base outline-none placeholder:text-neutral-400 focus:border-neutral-900 sm:text-sm"
          />
          {q && (
            <button
              type="button"
              aria-label="Limpar busca"
              onClick={() => mudar({ q: null })}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-neutral-500 hover:text-neutral-900"
            >
              <X className="size-4" />
            </button>
          )}
        </form>
      </div>

      {itens.length === 0 ? (
        <Card className="items-center gap-3 p-10 text-center text-base text-neutral-800">
          <Inbox className="size-8 text-neutral-400" aria-hidden />
          <span>
            {q ? `Nada com “${q}”${situacao ? ' nesta situação' : ''}.` : 'Nenhum precatório aqui.'}
          </span>
          {q && situacao && (
            <button
              type="button"
              onClick={() => mudar({ situacao: null })}
              className="text-sm font-medium text-sky-700 hover:underline"
            >
              Procurar em todos
            </button>
          )}
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden p-0">
            <Table>
              <TableHeader>
                <TableRow className="text-xs">
                  <TableHead className="pl-4">Credor e precatório</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead>Orçamento</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead className="pr-4">Avisos</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {itens.map((i) => (
                  <Linha
                    key={i.id}
                    item={i}
                    aberta={i.id === aberto}
                    onAbrir={() => setAberto(i.id)}
                    onClick={(e) => cliqueNaLinha(e, i.id)}
                  />
                ))}
              </TableBody>
            </Table>
          </Card>
          <Paginacao
            total={total}
            pagina={pagina}
            porPagina={porPagina}
            naPagina={itens.length}
            nome={['linha', 'linhas']}
          />
        </>
      )}

      {item && <PainelItem item={item} hoje={hoje} onFechar={() => setAberto(null)} />}
    </section>
  );
}

function Linha({
  item: i,
  aberta,
  onAbrir,
  onClick,
}: {
  item: ItemConferencia;
  aberta: boolean;
  onAbrir: () => void;
  onClick: (e: React.MouseEvent) => void;
}) {
  const chave = chaveDe(i);
  const detalhe = detalheDaVenda(i);
  return (
    <TableRow
      onClick={onClick}
      aria-selected={aberta}
      className={cn(
        'cursor-pointer',
        aberta && 'bg-[#eef3ff] shadow-[inset_3px_0_0_#2f5fe3] hover:bg-[#eef3ff]',
      )}
    >
      <TableCell className="max-w-[340px] min-w-[250px] py-3 pl-4">
        {/* Botão de verdade: abre também pelo teclado. */}
        <button
          type="button"
          onClick={onAbrir}
          className={cn(
            'block max-w-full truncate text-left hover:underline',
            i.credor ? 'font-medium text-neutral-900' : 'text-neutral-600',
          )}
        >
          {nomeDoCredor(i)}
        </button>
        <span className="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-neutral-600">
          {mascararCnj(i.numero)}
          <button
            type="button"
            aria-label="Copiar número do precatório"
            title="Copiar"
            onClick={() => copiarNumero(i.numero)}
            className="rounded p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
          >
            <Copy className="size-3.5" />
          </button>
        </span>
        {/* No celular a coluna da situação fica fora da tela. */}
        <span className="mt-1 block sm:hidden">
          <Etiqueta situacao={chave} />
        </span>
      </TableCell>
      <TableCell className="text-right font-semibold whitespace-nowrap text-neutral-900 tabular-nums">
        {i.valor === null ? <span className="font-normal">sem valor</span> : fmtBRL(i.valor)}
      </TableCell>
      <TableCell className="text-neutral-800 tabular-nums">{i.orcamento ?? '-'}</TableCell>
      <TableCell className="w-[320px] max-w-[320px] min-w-[240px] py-3">
        <Etiqueta situacao={chave} />
        {detalhe && (
          // Duas linhas: nome de fundo é comprido e a data vem no fim.
          <div className="mt-1 line-clamp-2 text-sm whitespace-normal text-neutral-700">
            {detalhe}
          </div>
        )}
      </TableCell>
      <TableCell className="pr-4">
        <Avisos item={i} />
      </TableCell>
    </TableRow>
  );
}
