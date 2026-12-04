'use client';

import { useMemo, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { ChevronDown, ExternalLink, Newspaper, Plus, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import {
  MAX_COMBINACOES,
  NORDESTE,
  PALAVRAS_DIARIO,
  type GrupoTribunal,
} from '@/lib/djen/tribunais';
import type { TomSituacao } from '@/lib/prospeccao/em-que-pe';
import { buscarNoDiario, trazerParaBanco, type ResultadoBuscaDiario } from './busca-diario-action';
import { useRouter } from 'next/navigation';
import { Download } from 'lucide-react';

/**
 * Aba "Buscar no Diário" do Banco de processos: tribunal, palavras-chave,
 * período e devedor, como o Renato pesquisa no comunica.pje.jus.br (reunião de
 * 03/12/2026). Mostra uma prévia do que existe; não grava nada.
 */

const isoDia = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const diasAtras = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDia(d);
};
const fmtData = (iso: string) => iso.split('-').reverse().join('/');

const DEVEDORES_SUGERIDOS = ['INSS', 'União', 'Estado de Alagoas', 'Estado de Pernambuco'];

const TOM_PONTO: Record<TomSituacao, string> = {
  bom: 'bg-green-600',
  atencao: 'bg-amber-500',
  ruim: 'bg-red-600',
  neutro: 'bg-neutral-300',
};

export function BuscaDiario({ tribunais }: { tribunais: GrupoTribunal[] }) {
  const [selTrib, setSelTrib] = useState<Set<string>>(new Set(['TRF5']));
  const [aberto, setAberto] = useState<string | null>(null);
  const [palavras, setPalavras] = useState<string[]>([PALAVRAS_DIARIO[0]]);
  const [extras, setExtras] = useState<string[]>([]);
  const [novaPalavra, setNovaPalavra] = useState('');
  const [inicio, setInicio] = useState(diasAtras(7));
  const [fim, setFim] = useState(diasAtras(0));
  const [devedor, setDevedor] = useState('');
  const [resultado, setResultado] = useState<ResultadoBuscaDiario | null>(null);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [trazendo, startTrazer] = useTransition();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const combinacoes = selTrib.size * palavras.length;
  const passou = combinacoes > MAX_COMBINACOES;

  const toggleTrib = (s: string) =>
    setSelTrib((x) => {
      const n = new Set(x);
      if (n.has(s)) n.delete(s);
      else n.add(s);
      return n;
    });
  const togglePalavra = (p: string) =>
    setPalavras((x) => (x.includes(p) ? x.filter((y) => y !== p) : [...x, p]));

  function adicionarPalavra() {
    const p = novaPalavra.trim();
    if (!p) return;
    if (![...PALAVRAS_DIARIO, ...extras].includes(p)) setExtras((x) => [...x, p]);
    if (!palavras.includes(p)) setPalavras((x) => [...x, p]);
    setNovaPalavra('');
  }

  function buscar() {
    startTransition(async () => {
      const r = await buscarNoDiario({
        tribunais: [...selTrib],
        palavras,
        inicio,
        fim,
        devedor,
      });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setResultado(r.data);
      // Já vem marcado tudo o que é novo e passa no filtro do robô.
      setMarcados(
        new Set(r.data.processos.filter((p) => p.dados && !p.jaNoBanco).map((p) => p.cnj)),
      );
      for (const e of r.data.erros) toast.error(e);
    });
  }

  const novos = useMemo(
    () => resultado?.processos.filter((p) => !p.jaNoBanco).length ?? 0,
    [resultado],
  );
  const traziveis = useMemo(
    () => resultado?.processos.filter((p) => p.dados && !p.jaNoBanco) ?? [],
    [resultado],
  );

  function alternar(cnj: string) {
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(cnj)) n.delete(cnj);
      else n.add(cnj);
      return n;
    });
  }

  function trazer() {
    const itens = traziveis.filter((p) => marcados.has(p.cnj)).map((p) => p.dados!);
    startTrazer(async () => {
      const r = await trazerParaBanco(itens);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(
        `${r.data.novos} ${r.data.novos === 1 ? 'processo entrou' : 'processos entraram'} no banco` +
          (r.data.jaNoBanco ? ` · ${r.data.jaNoBanco} já estavam lá` : ''),
      );
      const trazidos = new Set(itens.map((i) => i.numero_processo));
      setResultado((res) =>
        res
          ? {
              ...res,
              processos: res.processos.map((p) =>
                p.dados && trazidos.has(p.dados.numero_processo) ? { ...p, jaNoBanco: true } : p,
              ),
            }
          : res,
      );
      setMarcados(new Set());
      router.refresh();
    });
  }

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Onde e o quê */}
        <div className="space-y-6 p-6">
          <Campo titulo="Em quais tribunais">
            <div className="flex flex-wrap items-center gap-1.5">
              {[...selTrib].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => toggleTrib(s)}
                  className="flex items-center gap-1 rounded-md bg-sky-600 px-2 py-1 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  {s}
                  <X className="size-3" />
                </button>
              ))}
              {selTrib.size === 0 && (
                <span className="text-sm text-neutral-400">Nenhum tribunal escolhido</span>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {tribunais.map((g) => {
                const marcados = g.siglas.filter((s) => selTrib.has(s)).length;
                const estaAberto = aberto === g.titulo;
                return (
                  <button
                    key={g.titulo}
                    type="button"
                    onClick={() => setAberto(estaAberto ? null : g.titulo)}
                    className={`flex h-8 items-center gap-1.5 rounded-md border px-3 text-sm ${
                      estaAberto
                        ? 'border-sky-600 bg-sky-50 text-sky-700'
                        : 'border-neutral-200 text-neutral-700 hover:border-neutral-400'
                    }`}
                  >
                    {g.titulo}
                    {marcados > 0 && (
                      <span className="rounded bg-sky-600 px-1.5 text-[11px] font-semibold text-white">
                        {marcados}
                      </span>
                    )}
                    <ChevronDown
                      className={`size-3.5 transition-transform ${estaAberto ? 'rotate-180' : ''}`}
                    />
                  </button>
                );
              })}
              <span className="mx-1 h-5 w-px bg-neutral-200" />
              <button
                type="button"
                onClick={() => setSelTrib(new Set(NORDESTE))}
                className="text-sm font-medium text-sky-700 hover:underline"
              >
                Todo o Nordeste
              </button>
              {selTrib.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelTrib(new Set())}
                  className="text-sm text-neutral-500 hover:underline"
                >
                  Limpar
                </button>
              )}
            </div>
            {aberto && (
              <div className="mt-2 flex flex-wrap gap-1.5 rounded-lg border border-neutral-100 bg-neutral-50 p-3">
                {tribunais
                  .find((g) => g.titulo === aberto)
                  ?.siglas.map((s) => (
                    <Chip key={s} ativo={selTrib.has(s)} onClick={() => toggleTrib(s)}>
                      {s}
                    </Chip>
                  ))}
              </div>
            )}
          </Campo>

          <Campo titulo="Com quais palavras">
            <div className="flex flex-wrap gap-1.5">
              {[...PALAVRAS_DIARIO, ...extras].map((p) => (
                <Chip key={p} ativo={palavras.includes(p)} onClick={() => togglePalavra(p)}>
                  {p}
                </Chip>
              ))}
            </div>
            <div className="mt-2 flex max-w-md gap-2">
              <input
                value={novaPalavra}
                onChange={(e) => setNovaPalavra(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && adicionarPalavra()}
                placeholder="Outra palavra ou frase…"
                className="h-9 flex-1 rounded-md border border-neutral-200 px-3 text-sm outline-none focus:border-sky-600"
              />
              <Button variant="outline" size="sm" className="h-9" onClick={adicionarPalavra}>
                <Plus className="size-4" />
                Adicionar
              </Button>
            </div>
          </Campo>
        </div>

        {/* Quando, contra quem, e buscar */}
        <div className="flex flex-col gap-5 border-t border-neutral-100 bg-neutral-50 p-6 lg:border-t-0 lg:border-l">
          <Campo titulo="Publicado entre">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={inicio}
                onChange={(e) => setInicio(e.target.value)}
                className="h-9 rounded-md border border-neutral-200 bg-white px-2 text-sm"
              />
              <input
                type="date"
                value={fim}
                onChange={(e) => setFim(e.target.value)}
                className="h-9 rounded-md border border-neutral-200 bg-white px-2 text-sm"
              />
            </div>
            <div className="mt-2 flex gap-1.5">
              {(
                [
                  ['7 dias', 7],
                  ['15 dias', 15],
                  ['30 dias', 30],
                ] as const
              ).map(([l, n]) => {
                const ativo = inicio === diasAtras(n) && fim === diasAtras(0);
                return (
                  <button
                    key={l}
                    type="button"
                    onClick={() => {
                      setInicio(diasAtras(n));
                      setFim(diasAtras(0));
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      ativo
                        ? 'bg-white text-sky-700 shadow-sm ring-1 ring-sky-200'
                        : 'text-neutral-600 hover:bg-white'
                    }`}
                  >
                    {l}
                  </button>
                );
              })}
            </div>
          </Campo>

          <Campo titulo="Contra quem (opcional)">
            <input
              value={devedor}
              onChange={(e) => setDevedor(e.target.value)}
              list="devedores-sugeridos"
              placeholder="Ex.: INSS, União, Estado de Alagoas"
              className="h-9 w-full rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-sky-600"
            />
            <datalist id="devedores-sugeridos">
              {DEVEDORES_SUGERIDOS.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </Campo>

          <div className="mt-auto space-y-2">
            <Button
              onClick={buscar}
              disabled={pending || combinacoes === 0 || passou}
              className="h-11 w-full bg-sky-600 text-base font-semibold text-white hover:bg-sky-700"
            >
              {pending ? <Spinner /> : <Search className="size-4" />}
              {pending ? 'Buscando no Diário…' : 'Buscar no Diário'}
            </Button>
            <p className={`text-center text-xs ${passou ? 'text-red-700' : 'text-neutral-500'}`}>
              {combinacoes === 0
                ? 'Escolha tribunal e palavra'
                : passou
                  ? `${combinacoes} buscas: o limite por vez é ${MAX_COMBINACOES}`
                  : `${combinacoes} ${combinacoes === 1 ? 'busca' : 'buscas'} · cerca de ${Math.max(5, combinacoes * 4)} segundos`}
            </p>
          </div>
        </div>
      </div>

      {/* Atalho que já existia: alguém mandou um nome, isso vira precatório? */}
      <form
        action="/admin/prospeccao/buscar-por-nome"
        method="get"
        className="flex flex-wrap items-center gap-3 border-t border-neutral-100 px-6 py-3"
      >
        <span className="text-sm text-neutral-600">Recebeu só um nome por WhatsApp?</span>
        <input
          name="nome"
          required
          minLength={3}
          placeholder="Nome da pessoa"
          className="h-8 min-w-48 flex-1 rounded-md border border-neutral-200 px-3 text-sm outline-none focus:border-sky-600 sm:max-w-xs"
        />
        <Button type="submit" variant="outline" size="sm" className="h-8">
          Procurar pelo nome
        </Button>
      </form>

      <CardContent className="p-0">
        {resultado && (
          <div className="space-y-3 border-t border-neutral-100 p-6">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
              <span className="flex items-center gap-1.5 font-semibold text-neutral-900">
                <Newspaper className="size-4 text-sky-600" />
                {resultado.publicacoes.toLocaleString('pt-BR')} publicações no Diário
              </span>
              <span className="text-neutral-600">
                {resultado.processos.length} processos na prévia
              </span>
              <span className="text-green-700">{novos} novos</span>
              <span className="text-neutral-500">
                {resultado.processos.length - novos} já no banco
              </span>
            </div>
            {traziveis.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-sky-50 px-4 py-3">
                <span className="text-sm text-sky-900">
                  <strong>{traziveis.filter((p) => marcados.has(p.cnj)).length}</strong> de{' '}
                  {traziveis.length} novos marcados
                  <button
                    type="button"
                    onClick={() =>
                      setMarcados(
                        marcados.size === traziveis.length
                          ? new Set()
                          : new Set(traziveis.map((p) => p.cnj)),
                      )
                    }
                    className="ml-3 text-xs font-medium text-sky-700 hover:underline"
                  >
                    {marcados.size === traziveis.length ? 'Desmarcar todos' : 'Marcar todos'}
                  </button>
                </span>
                <Button
                  onClick={trazer}
                  disabled={trazendo || marcados.size === 0}
                  className="bg-sky-600 font-semibold text-white hover:bg-sky-700"
                >
                  {trazendo ? <Spinner /> : <Download className="size-4" />}
                  Trazer pro banco
                </Button>
              </div>
            )}
            {resultado.combinacoesCortadas > 0 && (
              <p className="rounded-md bg-amber-50 p-2.5 text-xs text-amber-800">
                A prévia mostra até 100 publicações por busca. Em {resultado.combinacoesCortadas}{' '}
                {resultado.combinacoesCortadas === 1 ? 'busca havia' : 'buscas havia'} mais que
                isso: diminua o período pra ver tudo.
              </p>
            )}
            {resultado.processos.length === 0 ? (
              <p className="text-sm text-neutral-500">Nenhum processo com esses filtros.</p>
            ) : (
              <div className="max-h-[480px] overflow-auto rounded-lg border border-neutral-200">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-neutral-50 text-xs text-neutral-500">
                    <tr>
                      <th className="w-8 px-3 py-2" />
                      <th className="px-3 py-2 text-left font-medium">Processo</th>
                      <th className="px-3 py-2 text-left font-medium">Credor</th>
                      <th className="px-3 py-2 text-left font-medium">Devedor</th>
                      <th className="px-3 py-2 text-left font-medium">Em que pé está</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {resultado.processos.map((p) => (
                      <tr key={p.cnj} className={p.jaNoBanco || !p.dados ? 'opacity-50' : ''}>
                        <td className="px-3 py-2 align-top">
                          {p.dados && !p.jaNoBanco && (
                            <input
                              type="checkbox"
                              checked={marcados.has(p.cnj)}
                              onChange={() => alternar(p.cnj)}
                              aria-label={`Trazer ${p.cnj}`}
                              className="mt-0.5 size-4"
                            />
                          )}
                        </td>
                        <td className="px-3 py-2 align-top">
                          <div className="font-mono text-xs whitespace-nowrap">{p.cnj}</div>
                          <div className="text-[11px] text-neutral-500">
                            {p.tribunal} · {fmtData(p.data)}
                            {p.jaNoBanco && ' · já no banco'}
                            {!p.jaNoBanco && p.fora && ` · fica de fora: ${p.fora}`}
                          </div>
                          {p.link && (
                            <a
                              href={p.link}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-[11px] text-sky-700 hover:underline"
                            >
                              ver publicação <ExternalLink className="size-3" />
                            </a>
                          )}
                        </td>
                        <td className="px-3 py-2 align-top">
                          <div className="font-medium">{p.credor ?? '—'}</div>
                          {p.advogado && (
                            <div className="text-[11px] text-neutral-500">Adv. {p.advogado}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 align-top text-xs">{p.devedor ?? '—'}</td>
                        <td className="px-3 py-2 align-top">
                          <div className="flex items-start gap-1.5 text-xs font-medium text-neutral-800">
                            <span
                              className={`mt-1 size-2 shrink-0 rounded-full ${TOM_PONTO[p.situacao.tom]}`}
                            />
                            {p.situacao.frase}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Campo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 text-sm font-semibold text-neutral-900">{titulo}</div>
      {children}
    </div>
  );
}

function Chip({
  ativo,
  onClick,
  children,
}: {
  ativo: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
        ativo
          ? 'border-sky-600 bg-sky-50 text-sky-700'
          : 'border-neutral-200 bg-white text-neutral-600 hover:border-neutral-400'
      }`}
    >
      {children}
    </button>
  );
}
