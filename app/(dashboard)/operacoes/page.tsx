import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, ArrowRight, FileUp, Plus } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { SeloExemplo } from '@/components/ui/selo-exemplo';
import { ESFERAS, NATUREZAS, TIPOS_ATIVO } from './nova/schemas';
import { buttonVariants } from '@/components/ui/button';
import { SectionHero, classeBotaoTopo } from '@/components/ui/section-hero';
import { ComoFunciona } from '@/components/ui/como-funciona';
import { ICONE, TOPO } from '@/components/ui/tons';
import { cn } from '@/lib/utils';
import { veSoOSeu } from '@/lib/auth/perfis';
import { estaComGestao } from '@/lib/fluxo/frase-agora';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { itensDoBloco, situacaoBloco } from '@/lib/documentos/blocos';
import { caixaTitulo, devedorCurto } from '@/lib/prospeccao/devedor-curto';
import {
  ETAPAS_TODAS,
  PRAZO_ETAPA,
  aplicarFiltrosOp,
  contarVisoes,
  diasNaEtapa,
  docsPendentes,
  esperando,
  filtrosAtivosOp,
  lerFiltrosOperacoes,
  montarFunil,
  montarGruposOp,
  ordenarOp,
  resumoTopo,
  rotuloEtapa,
  sinalPrazo,
  tribunalCurto,
  type Agora,
  type OperacaoFiltravel,
} from '@/lib/operacoes/filtros-operacoes';
import { BarraOperacoes, VisoesOperacoes } from './barra-operacoes';

const PAGE_SIZE = 50;

type OperacaoRow = {
  id: string;
  numero_processo: string;
  cedente_nome: string;
  cedente_cpf: string | null;
  cedente_estado_civil: string | null;
  cedente_data_nascimento: string | null;
  tribunal: string;
  esfera: string;
  tipo: string;
  natureza: string;
  valor_total: number;
  preco_proposto: number | null;
  preco_aceito: boolean | null;
  loa: number | null;
  etapa_atual: string;
  is_exemplo: boolean;
  created_at: string;
  updated_at: string;
  dono_id: string | null;
  juridico_id: string | null;
  responsavel_atual_id: string | null;
  ente_devedor: { nome: string } | null;
};

type Linha = OperacaoFiltravel & { is_exemplo: boolean };

const fmtBRL = (v: number) =>
  Number(v).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
  });
const fmtNum = (n: number) => n.toLocaleString('pt-BR');

function iniciais(nome: string): string {
  const p = nome
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/);
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? (p[p.length - 1]?.[0] ?? '') : '')).toUpperCase();
}

export default async function OperacoesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const get = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const filtros = lerFiltrosOperacoes(get);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  // O perfil vem antes: a busca do jurídico é só das operações em que ele é o
  // advogado (achado 1b, 22/12/2026), e as contagens saem dela.
  const { data: usuario } = await supabase
    .from('usuarios')
    .select('perfil:perfis(slug, permissoes)')
    .eq('id', user.id)
    .single<{ perfil: { slug: string; permissoes: Record<string, unknown> | null } | null }>();
  const perfil = usuario?.perfil?.slug ?? '';
  const ehJuridico = perfil === 'juridico';

  // São poucas operações: a lista carrega todas (a RLS já recorta o que a
  // pessoa vê) e filtra em memória, pra cada opção do filtro ter contagem.
  let buscaOps = supabase
    .from('operacoes')
    .select(
      `id, numero_processo, cedente_nome, cedente_cpf, cedente_estado_civil, cedente_data_nascimento,
       tribunal, esfera, tipo, natureza, valor_total, preco_proposto, preco_aceito, loa,
       etapa_atual, is_exemplo, created_at, updated_at, dono_id, juridico_id, responsavel_atual_id,
       ente_devedor:entes_devedores(nome)`,
    )
    .order('updated_at', { ascending: false })
    .limit(2000);
  if (ehJuridico) buscaOps = buscaOps.eq('juridico_id', user.id);

  const [{ data: opsBrutas, error }, { data: pessoasBrutas }] = await Promise.all([
    buscaOps.returns<OperacaoRow[]>(),
    supabase.from('usuarios').select('id, nome').returns<{ id: string; nome: string | null }[]>(),
  ]);

  const podeMunicipal = Boolean(usuario?.perfil?.permissoes?.['pode_esfera_municipal']);
  const esferasVisiveis = podeMunicipal ? ESFERAS : ESFERAS.filter((e) => e.value !== 'municipal');
  // Quem só vê as suas não precisa da coluna Dono.
  const isBroker = veSoOSeu(usuario?.perfil?.slug);

  const ops = opsBrutas ?? [];
  const ids = ops.map((o) => o.id);
  const [{ data: etapas }, { data: docs }, { count: qualificados }] = await Promise.all([
    ids.length
      ? supabase
          .from('etapas_operacao')
          .select('operacao_id, etapa, entrou_em, saiu_em')
          .in('operacao_id', ids)
          .order('entrou_em')
          .returns<
            { operacao_id: string; etapa: string; entrou_em: string; saiu_em: string | null }[]
          >()
      : Promise.resolve({ data: [] }),
    ids.length
      ? supabase
          .from('documentos')
          .select('operacao_id, tipo')
          .in('operacao_id', ids)
          .returns<{ operacao_id: string; tipo: string }[]>()
      : Promise.resolve({ data: [] }),
    // Só pra lista vazia: quantos credores do CRM já podem virar operação.
    ids.length || ehJuridico
      ? Promise.resolve({ count: null })
      : supabase
          .from('leads')
          .select('id', { count: 'exact', head: true })
          .in('status', ['qualificado', 'proposta_enviada']),
  ]);

  const hoje = hojeEmSaoPaulo();
  const agora: Agora = { ms: Date.now(), hoje, userId: user.id };
  const pessoas = (pessoasBrutas ?? []).map((p) => ({ id: p.id, nome: p.nome ?? 'Sem nome' }));
  const nomeDe = (id: string | null) => (id ? pessoas.find((p) => p.id === id)?.nome : null);

  type EtapaLinha = {
    operacao_id: string;
    etapa: string;
    entrou_em: string;
    saiu_em: string | null;
  };
  const etapasPorOp = new Map<string, EtapaLinha[]>();
  for (const e of (etapas ?? []) as EtapaLinha[]) {
    const l = etapasPorOp.get(e.operacao_id) ?? [];
    l.push(e);
    etapasPorOp.set(e.operacao_id, l);
  }
  const docsPorOp = new Map<string, Set<string>>();
  for (const d of (docs ?? []) as { operacao_id: string; tipo: string }[]) {
    const s = docsPorOp.get(d.operacao_id) ?? new Set<string>();
    s.add(d.tipo);
    docsPorOp.set(d.operacao_id, s);
  }

  const linhas: Linha[] = ops.map((o) => {
    const hist = etapasPorOp.get(o.id) ?? [];
    const atual = [...hist].reverse().find((h) => h.etapa === o.etapa_atual && !h.saiu_em);
    const tipos = docsPorOp.get(o.id) ?? new Set<string>();
    const ctx = {
      tipoAtivo: o.tipo,
      estadoCivil: o.cedente_estado_civil,
      dataNascimento: o.cedente_data_nascimento,
      hojeIso: hoje,
    };
    const sit = (b: 'cedente' | 'certidoes') => {
      const s = situacaoBloco(itensDoBloco(b, ctx), tipos);
      return { enviados: s.enviados, total: s.total, completo: s.completo };
    };
    return {
      id: o.id,
      numero_processo: o.numero_processo,
      cedente_nome: o.cedente_nome,
      cpf: (o.cedente_cpf ?? '').replace(/\D/g, ''),
      tribunal: o.tribunal ?? '',
      esfera: o.esfera,
      tipo: o.tipo,
      natureza: o.natureza,
      valor_total: Number(o.valor_total || 0),
      preco_proposto: o.preco_proposto,
      preco_aceito: o.preco_aceito,
      loa: o.loa,
      etapa_atual: o.etapa_atual,
      created_at: o.created_at,
      dono_id: o.dono_id,
      juridico_id: o.juridico_id,
      // No Pagamento quem cuida é a gestão, sem uma pessoa: igual à tela da operação.
      com_quem_id: estaComGestao(perfil, o.etapa_atual)
        ? null
        : (o.responsavel_atual_id ?? o.dono_id),
      // Sem histórico da etapa (operação antiga), conta da última mudança.
      entrou_na_etapa: atual?.entrou_em ?? o.updated_at,
      aceita_em: hist.find((h) => h.etapa === 'due_diligence_juridica')?.entrou_em ?? null,
      paga_em: hist.find((h) => h.etapa === 'finalizada')?.entrou_em ?? null,
      devedor: o.ente_devedor?.nome ?? null,
      docs_cedente: sit('cedente'),
      docs_certidoes: sit('certidoes'),
      is_exemplo: o.is_exemplo,
    };
  });

  const resumo = resumoTopo(linhas, agora);
  const funil = montarFunil(linhas, agora);
  const contagens = contarVisoes(linhas, filtros, agora);
  const grupos = montarGruposOp({
    ops: linhas,
    filtros,
    agora,
    pessoas,
    tipos: TIPOS_ATIVO,
    esferas: esferasVisiveis,
    rotuloNatureza: (v) => NATUREZAS.find((n) => n.value === v)?.label ?? v,
  });
  const ativos = filtrosAtivosOp(filtros);
  const filtradas = ordenarOp(aplicarFiltrosOp(linhas, filtros, agora), filtros.ordem, agora);
  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / PAGE_SIZE));
  const page = Math.min(filtros.page, totalPaginas);
  const pagina = filtradas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const semNenhuma = !error && linhas.length === 0;

  // Link do funil: marca só aquela etapa (tirar = clicar de novo).
  const hrefEtapa = (etapa: string) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === 'string') p.set(k, v);
    p.delete('page');
    p.delete('visao');
    if (filtros.etapa.length === 1 && filtros.etapa[0] === etapa) p.delete('etapa');
    else p.set('etapa', etapa);
    const qs = p.toString();
    return qs ? `/operacoes?${qs}` : '/operacoes';
  };

  const botaoNova = ehJuridico ? null : (
    <Link href="/operacoes/nova" className={classeBotaoTopo('operacoes')}>
      <Plus className="size-4" />
      Nova operação
    </Link>
  );

  if (semNenhuma) {
    return (
      <div>
        <SectionHero
          title="Operações"
          subtitle="Do aceite do credor ao pagamento."
          tom="operacoes"
          action={botaoNova}
        />
        {ehJuridico ? <VazioDoJuridico /> : <EstadoVazio qualificados={qualificados ?? 0} />}
      </div>
    );
  }

  return (
    <div>
      <SectionHero
        title="Operações"
        // Só aparece quando tem coisa com a pessoa (até 8 palavras, 22/12/2026).
        subtitle={
          resumo.comVoce > 0
            ? `${fmtNum(resumo.comVoce)} ${resumo.comVoce === 1 ? 'está' : 'estão'} com você.`
            : undefined
        }
        tom="operacoes"
        lado={
          <div className="flex overflow-hidden rounded-xl border border-white/15 bg-white/10">
            <NumeroTopo rotulo="Em andamento" valor={fmtNum(resumo.emAndamento)} />
            <NumeroTopo rotulo="Em carteira · ofícios" valor={fmtBRL(resumo.carteira)} />
            <NumeroTopo
              rotulo="Paradas"
              valor={fmtNum(resumo.paradas)}
              sub={resumo.paradas > 0 ? 'passaram do prazo' : undefined}
            />
          </div>
        }
        action={botaoNova}
      />

      {/* Funil das 7 etapas: clicar marca a etapa (o mesmo `?etapa=` de antes). */}
      <div className="mb-8">
        <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm sm:grid-cols-4 xl:grid-cols-7">
          {funil.map((e) => {
            const marcada = filtros.etapa.includes(e.etapa);
            const maior = Math.max(1, ...funil.map((x) => x.qtd));
            return (
              <Link
                key={e.etapa}
                href={hrefEtapa(e.etapa)}
                scroll={false}
                className={cn(
                  'border-neutral-100 px-4 py-5 transition-colors not-last:border-r hover:bg-neutral-50',
                  marcada && 'bg-neutral-50 ring-1 ring-neutral-900 ring-inset',
                )}
              >
                <div className="truncate text-sm text-neutral-600">{e.rotulo}</div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="text-2xl font-semibold text-neutral-900 tabular-nums">
                    {fmtNum(e.qtd)}
                  </span>
                  {e.paradas > 0 && (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                      {fmtNum(e.paradas)} {e.paradas === 1 ? 'parada' : 'paradas'}
                    </span>
                  )}
                </div>
                {/* Barra na cor da área (enfeite, não sinal). */}
                <div className="mt-3 h-1.5 rounded-full bg-neutral-100">
                  <div
                    className={cn('h-1.5 rounded-full', TOPO.operacoes)}
                    style={{ width: `${(e.qtd / maior) * 100}%` }}
                  />
                </div>
                {/* Valor sem truncate: os centavos nunca somem; se não couber, quebra. */}
                <div className="mt-3 text-sm font-medium break-words text-neutral-800 tabular-nums">
                  {fmtBRL(e.valor)}
                </div>
              </Link>
            );
          })}
        </div>
        <ComoFunciona
          titulo="Como ler estes números"
          className="mt-3"
          topicos={[
            {
              titulo: 'Os cartões',
              texto:
                'Cada cartão é uma etapa: quantas operações estão nela e a soma do valor dos ofícios (o valor de face, não o preço). Clique num cartão para ver só aquela etapa.',
            },
            {
              titulo: 'Prazo de cada etapa',
              texto: `O prazo conta de quando a operação entrou na etapa. Passou do prazo, ela fica parada: ${funil.map((e) => `${e.rotulo} ${PRAZO_ETAPA[e.etapa]} dias`).join(' · ')}.`,
            },
          ]}
        />
      </div>

      <div className="space-y-4">
        <VisoesOperacoes visao={filtros.visao} contagens={contagens} />
        <BarraOperacoes grupos={grupos} filtros={filtros} ativos={ativos} />
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Erro ao carregar operações: {error.message}
        </div>
      )}

      {!error && filtradas.length === 0 && (
        <div className="mt-4 rounded-xl border border-dashed border-neutral-300 bg-white p-10 text-center text-sm text-neutral-700">
          Nenhuma operação nesta visão
          {ativos.length > 0 ? ' com esses filtros' : ''}.
          {ativos.length > 0 && (
            <>
              {' '}
              <Link href="/operacoes" className="font-medium text-neutral-900 underline">
                Ver todas em andamento
              </Link>
            </>
          )}
        </div>
      )}

      {!error && filtradas.length > 0 && (
        <TabelaOperacoes linhas={pagina} agora={agora} nomeDe={nomeDe} isBroker={isBroker} />
      )}

      {totalPaginas > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm text-neutral-600">
          <span>
            Página {page} de {totalPaginas} · {fmtNum(filtradas.length)} operações
          </span>
          <div className="flex gap-2">
            <PageLink sp={sp} page={page - 1} disabled={page === 1}>
              <ArrowLeft className="size-3.5" />
              Anterior
            </PageLink>
            <PageLink sp={sp} page={page + 1} disabled={page === totalPaginas}>
              Próxima
              <ArrowRight className="size-3.5" />
            </PageLink>
          </div>
        </div>
      )}
    </div>
  );
}

function NumeroTopo({ rotulo, valor, sub }: { rotulo: string; valor: string; sub?: string }) {
  return (
    <div className="border-white/15 px-5 py-3 not-last:border-r">
      <div className="text-xs font-medium tracking-wide whitespace-nowrap text-white uppercase">
        {rotulo}
      </div>
      <div className="mt-1 text-2xl font-semibold whitespace-nowrap tabular-nums">{valor}</div>
      {sub && <div className="mt-0.5 text-sm text-white">{sub}</div>}
    </div>
  );
}

function TabelaOperacoes({
  linhas,
  agora,
  nomeDe,
  isBroker,
}: {
  linhas: Linha[];
  agora: Agora;
  nomeDe: (id: string | null) => string | null | undefined;
  isBroker: boolean;
}) {
  // Agrupado por etapa, como na maquete; cabeçalho de grupo com soma.
  const grupos = ETAPAS_TODAS.map((e) => ({
    etapa: e.value,
    linhas: linhas.filter((l) => l.etapa_atual === e.value),
  })).filter((g) => g.linhas.length > 0);
  const colunas = isBroker ? 6 : 7;

  return (
    <div className="mt-4 overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
      <table className="w-full min-w-[960px] text-sm">
        <thead>
          <tr className="border-b border-neutral-200 text-left text-xs font-semibold tracking-wider text-neutral-500 uppercase">
            <th className="px-4 py-3 font-semibold">Credor · processo</th>
            <th className="px-3 py-3 font-semibold">Devedor</th>
            <th className="px-3 py-3 font-semibold">Com quem</th>
            <th className="px-3 py-3 font-semibold">Na etapa</th>
            <th className="px-3 py-3 font-semibold">Falta</th>
            {!isBroker && <th className="px-3 py-3 font-semibold">Dono</th>}
            <th className="px-4 py-3 text-right font-semibold">Valor · preço</th>
          </tr>
        </thead>
        {grupos.map((g) => {
          const soma = g.linhas.reduce((s, l) => s + l.valor_total, 0);
          const prazo = PRAZO_ETAPA[g.etapa];
          return (
            <tbody key={g.etapa} className="border-b border-neutral-100 last:border-b-0">
              <tr className="bg-neutral-50/70">
                <td colSpan={colunas - 1} className="px-4 py-3 text-sm">
                  <span className="font-semibold text-neutral-900">{rotuloEtapa(g.etapa)}</span>
                  <span className="ml-2 text-neutral-500 tabular-nums">{g.linhas.length}</span>
                  {prazo !== undefined && (
                    <span className="ml-2 text-neutral-500">· prazo {prazo} dias</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right text-sm font-medium text-neutral-700 tabular-nums">
                  {fmtBRL(soma)}
                </td>
              </tr>
              {g.linhas.map((l) => (
                <LinhaOperacao key={l.id} l={l} agora={agora} nomeDe={nomeDe} isBroker={isBroker} />
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

function LinhaOperacao({
  l,
  agora,
  nomeDe,
  isBroker,
}: {
  l: Linha;
  agora: Agora;
  nomeDe: (id: string | null) => string | null | undefined;
  isBroker: boolean;
}) {
  const href = `/operacoes/${l.id}`;
  const dias = diasNaEtapa(l, agora);
  const prazo = PRAZO_ETAPA[l.etapa_atual];
  const sinal = sinalPrazo(l, agora);
  const ehVoce = l.com_quem_id === agora.userId;
  const comQuem = l.com_quem_id === null ? 'Gestão' : (nomeDe(l.com_quem_id) ?? '—');
  const pend = docsPendentes(l);
  const esp = esperando(l);
  const devedor = devedorCurto(l.devedor);

  let falta: { titulo: string; sub?: string; alerta?: boolean } | null = null;
  if (esp === 'credor') falta = { titulo: 'Esperando o credor', sub: 'proposta sem aceite' };
  else if (l.etapa_atual === 'precificacao') falta = { titulo: 'Definir o preço' };
  else if (pend.includes('cedente'))
    falta = {
      titulo: 'Documentos do cedente',
      sub: `${l.docs_cedente.enviados} de ${l.docs_cedente.total}`,
      alerta: true,
    };
  else if (pend.includes('certidoes'))
    falta = {
      titulo: 'Certidões e Serasa',
      sub: `${l.docs_certidoes.enviados} de ${l.docs_certidoes.total}`,
      alerta: true,
    };
  else if (l.etapa_atual === 'finalizada') falta = { titulo: 'Paga' };
  else if (l.etapa_atual === 'cancelada') falta = { titulo: 'Encerrada' };

  return (
    <tr className="group border-t border-neutral-100 hover:bg-neutral-50/60">
      <td className="max-w-[320px] px-4 py-3">
        <Link href={href} className="block">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-medium text-neutral-900 group-hover:underline">
              {caixaTitulo(l.cedente_nome)}
            </span>
            {l.is_exemplo && <SeloExemplo />}
          </span>
          <span className="mt-0.5 block font-mono text-xs text-neutral-500">
            {l.numero_processo}
          </span>
        </Link>
      </td>
      <td className="max-w-[200px] px-3 py-3">
        {/* Sem truncate: o nome curto do devedor aparece inteiro, sem depender do mouse. */}
        <div className="text-neutral-800" title={l.devedor ?? undefined}>
          {devedor || '—'}
        </div>
        <div className="mt-0.5 text-xs text-neutral-500">{tribunalCurto(l.tribunal)}</div>
      </td>
      <td className="px-3 py-3">
        {l.etapa_atual === 'finalizada' || l.etapa_atual === 'cancelada' ? (
          <span className="text-neutral-400">—</span>
        ) : (
          <span className="inline-flex items-center gap-2 whitespace-nowrap">
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                ehVoce ? 'bg-neutral-200 text-neutral-700' : 'bg-neutral-900 text-white',
              )}
            >
              {iniciais(comQuem)}
            </span>
            <span className="max-w-[140px] truncate text-neutral-800">
              {ehVoce ? 'Você' : comQuem}
            </span>
          </span>
        )}
      </td>
      <td className="px-3 py-3 whitespace-nowrap">
        {prazo === undefined ? (
          <span className="text-neutral-400">—</span>
        ) : (
          <div className="w-24">
            <div className="flex items-baseline gap-1 text-sm tabular-nums">
              <span
                className={cn(
                  'font-semibold',
                  sinal === 'estourado' ? 'text-red-700' : 'text-neutral-900',
                )}
              >
                {dias}d
              </span>
              <span className="text-neutral-500">/ {prazo}d</span>
            </div>
            <div className="mt-1.5 h-1.5 rounded-full bg-neutral-100">
              <div
                className={cn(
                  'h-1.5 rounded-full',
                  sinal === 'estourado'
                    ? 'bg-red-600'
                    : sinal === 'vence'
                      ? 'bg-amber-500'
                      : 'bg-neutral-400',
                )}
                style={{ width: `${Math.min(100, (dias / prazo) * 100)}%` }}
              />
            </div>
            {sinal === 'estourado' && (
              <span className="mt-1.5 inline-block rounded bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-700">
                {dias - prazo}d de atraso
              </span>
            )}
          </div>
        )}
      </td>
      <td className="max-w-[200px] px-3 py-3">
        {falta ? (
          <>
            <div className="truncate text-neutral-800">{falta.titulo}</div>
            {falta.sub && (
              <div
                className={cn(
                  'mt-0.5 text-xs',
                  falta.alerta ? 'font-medium text-amber-700' : 'text-neutral-500',
                )}
              >
                {falta.sub}
              </div>
            )}
          </>
        ) : (
          <span className="text-neutral-400">—</span>
        )}
      </td>
      {!isBroker && (
        <td className="max-w-[140px] truncate px-3 py-3 text-neutral-700">
          {nomeDe(l.dono_id) ?? '—'}
        </td>
      )}
      <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
        <div className="font-medium text-neutral-900">{fmtBRL(l.valor_total)}</div>
        {l.preco_proposto !== null && (
          // Preço aceito em verde (fechado); proposto fica neutro.
          <div
            className={cn(
              'mt-0.5 text-xs',
              l.preco_aceito ? 'font-medium text-green-700' : 'text-neutral-500',
            )}
          >
            {l.preco_aceito ? 'aceito ' : 'proposto '}
            {fmtBRL(l.preco_proposto)}
          </div>
        )}
      </td>
    </tr>
  );
}

/** Lista vazia do jurídico: ele não cria operação, só recebe. */
function VazioDoJuridico() {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-10 text-center shadow-sm">
      <h2 className="text-lg font-semibold text-neutral-900">Nenhuma operação com você agora.</h2>
      <p className="mt-2 text-sm text-neutral-700">
        Quando enviarem uma para você, ela aparece aqui e o sino avisa.
      </p>
    </div>
  );
}

/** Lista vazia: de onde vem uma operação (hoje são poucas ou nenhuma). */
function EstadoVazio({ qualificados }: { qualificados: number }) {
  const passos = [
    {
      titulo: 'Credor qualificado no CRM',
      texto: 'No cartão do credor, clique em “Operação”. Os dados vêm junto.',
    },
    {
      titulo: 'Preço e proposta',
      texto: 'A plataforma calcula o líquido e sugere o preço pela LOA.',
    },
    {
      titulo: 'Jurídico → fiscal → compra',
      // Regra de negócio: fica visível, curta e escura.
      texto: 'A due diligence só começa depois do aceite do credor.',
    },
  ];
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-8 shadow-sm sm:p-10">
      <div className="text-xs font-semibold tracking-wider text-neutral-500 uppercase">
        Ainda não há operações
      </div>
      <h2 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-900">
        Uma operação nasce quando o credor topa conversar sobre a venda
      </h2>
      <ComoFunciona className="mt-3">
        Aqui você acompanha cada compra do começo ao fim: quanto vale, em que etapa está, com quem
        está e o que falta. Cada etapa passa a bola sozinha para a próxima pessoa.
      </ComoFunciona>
      <ol className="mt-8 grid gap-4 md:grid-cols-3">
        {passos.map((p, i) => (
          <li key={p.titulo} className="rounded-xl border border-neutral-200 p-5">
            <span
              className={cn(
                'flex size-8 items-center justify-center rounded-full text-sm font-semibold',
                ICONE.operacoes,
              )}
            >
              {i + 1}
            </span>
            <div className="mt-3 text-base font-semibold text-neutral-900">{p.titulo}</div>
            <p className="mt-1 text-sm text-neutral-700">{p.texto}</p>
            {i === 0 && qualificados > 0 && (
              <Link
                href="/crm?etapa=qualificado,proposta_enviada"
                className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-sky-700 underline-offset-2 hover:underline"
              >
                {fmtNum(qualificados)}{' '}
                {qualificados === 1
                  ? 'credor qualificado esperando'
                  : 'credores qualificados esperando'}
                <ArrowRight className="size-3.5" />
              </Link>
            )}
          </li>
        ))}
      </ol>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Link href="/operacoes/nova" className={cn(buttonVariants({ size: 'lg' }))}>
          <FileUp className="size-4" />
          Cadastrar a partir do ofício
        </Link>
        <Link href="/crm" className={cn(buttonVariants({ variant: 'outline', size: 'lg' }))}>
          Ir para o CRM
        </Link>
      </div>
    </div>
  );
}

function PageLink({
  sp,
  page,
  disabled,
  children,
}: {
  sp: Record<string, string | string[] | undefined>;
  page: number;
  disabled: boolean;
  children: React.ReactNode;
}) {
  if (disabled) {
    return (
      <span
        className={cn(
          buttonVariants({ variant: 'outline', size: 'sm' }),
          'pointer-events-none opacity-40',
        )}
      >
        {children}
      </span>
    );
  }
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === 'string') search.set(k, v);
  search.set('page', String(page));
  return (
    <Link
      href={`/operacoes?${search.toString()}`}
      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
    >
      {children}
    </Link>
  );
}
