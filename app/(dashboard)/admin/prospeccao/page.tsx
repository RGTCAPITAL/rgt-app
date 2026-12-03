import Link from 'next/link';
import { redirect } from 'next/navigation';
import { FileSpreadsheet, Newspaper } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
// DJEN é público, sem chave — não precisa de flag de "configurado".
// O batch de enriquecimento sempre roda; se um processo não tiver publicação
// desde set/2024, o item vira `not_found` — o broker sabe que precisa buscar
// por outro caminho.
import { cn } from '@/lib/utils';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { FAIXAS_VALOR } from '@/lib/prospeccao/em-que-pe';
import { resolverVisao, STATUS_NA_FILA } from '@/lib/prospeccao/fila';
import { CODIGOS_ALERTA_GRAVE } from '@/lib/djen/red-flags';
import { ProspeccaoTable } from './client-table';
import { ReconsolidarDialog } from './reconsolidar-dialog';
import { ImportForm } from './importar/import-form';
import { BuscaDiario } from './busca-diario';
import { TRIBUNAIS_DJEN } from '@/lib/djen/tribunais';

const PAGE_SIZE = 200;

type SearchParams = {
  lote?: string;
  status?: string;
  q?: string;
  visao?: string;
  aba?: string;
  origem?: string;
  chegou?: string;
  tribunal?: string;
  faixa?: string;
  devedor?: string;
};

export default async function ProspeccaoPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: usuario } = await supabase
    .from('usuarios')
    .select('perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ perfil: { slug: string } | null }>();
  const role = usuario?.perfil?.slug;

  if (!role || !['admin', 'gestao', 'broker'].includes(role)) {
    return (
      <div className="mx-auto max-w-2xl">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          Sem permissão pra ver o banco de processos.
        </div>
      </div>
    );
  }

  // Broker abre na fila (só o que ainda pede ligação); admin e gestão abrem em
  // "todos". O parâmetro na URL sempre vale — ver resolverVisao.
  const visao = resolverVisao(sp.visao, role);

  // Query com filtros
  let query = supabase
    .from('prospeccao_precatorios')
    .select(
      'id, numero_processo, tribunal, ente_devedor_nome, valor_face, vencimento_ano, vara_origem, judit_status, cedente_nome_provavel, advogado_nome, advogado_oab, red_flags, status, fonte_lote, lead_id, responsavel_id, qtd_rps, created_at',
    )
    .order('valor_face', { ascending: false, nullsFirst: false })
    .limit(PAGE_SIZE);

  if (visao === 'fila') query = query.in('status', STATUS_NA_FILA);
  if (sp.lote) query = query.eq('fonte_lote', sp.lote);
  if (sp.origem === 'diario') query = query.like('fonte_lote', 'diario:%');
  if (sp.origem === 'planilha') query = query.not('fonte_lote', 'like', 'diario:%');
  const DIA = 24 * 3600 * 1000;
  const inicioHojeSP = new Date(`${hojeEmSaoPaulo()}T00:00:00-03:00`).getTime();
  if (sp.chegou === 'hoje') query = query.gte('created_at', new Date(inicioHojeSP).toISOString());
  if (sp.chegou === 'ontem')
    query = query
      .gte('created_at', new Date(inicioHojeSP - DIA).toISOString())
      .lt('created_at', new Date(inicioHojeSP).toISOString());
  if (sp.chegou === 'semana')
    query = query.gte('created_at', new Date(inicioHojeSP - 6 * DIA).toISOString());
  if (sp.status) query = query.eq('status', sp.status);
  if (sp.tribunal) query = query.eq('tribunal', sp.tribunal);
  if (sp.devedor) query = query.eq('ente_devedor_nome', sp.devedor);
  const faixa = FAIXAS_VALOR.find((f) => f.key === sp.faixa);
  if (faixa?.key === 'sem') query = query.is('valor_face', null);
  else if (faixa) {
    if (faixa.min !== null) query = query.gte('valor_face', faixa.min);
    if (faixa.max !== null) query = query.lt('valor_face', faixa.max);
  }
  if (sp.q) {
    const q = sp.q.replace(/\D/g, '');
    if (q.length >= 3) query = query.ilike('numero_processo', `%${q}%`);
  }

  const { data: rows } = await query;

  // Números do banco (pedido do Mateo em 03/12/2026: o banco agora é pra
  // guardar processo e separar quem dá pra procurar, não um funil de importação).
  const desde7 = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const contar = () =>
    supabase.from('prospeccao_precatorios').select('id', { count: 'exact', head: true });
  const [
    { count: total },
    { count: novos7 },
    { count: enriquecidos },
    { count: prontos },
    { data: somaLinhas },
  ] = await Promise.all([
    contar(),
    contar().gte('created_at', desde7),
    contar().eq('judit_status', 'ok'),
    // Prontos pra contato: na fila, com credor identificado e sem alerta grave
    // (cessão, fundo, pagamento, penhora) — o que a gestão pode distribuir.
    contar()
      .in('status', STATUS_NA_FILA)
      .not('cedente_nome_provavel', 'is', null)
      .not('red_flags', 'ov', `{${[...CODIGOS_ALERTA_GRAVE].join(',')}}`),
    supabase.from('prospeccao_precatorios').select('valor_face').limit(10000),
  ]);
  // O que o robô trouxe na última noite que ele rodou (diario_coletas).
  const { data: ultimaColeta } = await supabase
    .from('diario_coletas')
    .select('dia')
    .eq('status', 'feito')
    .order('dia', { ascending: false })
    .limit(1)
    .maybeSingle<{ dia: string }>();
  const { data: coletasDoDia } = ultimaColeta
    ? await supabase
        .from('diario_coletas')
        .select('tribunal, novos, status')
        .eq('dia', ultimaColeta.dia)
        .returns<{ tribunal: string; novos: number | null; status: string }[]>()
    : { data: null };
  const noite = ultimaColeta
    ? {
        dia: ultimaColeta.dia,
        novos: (coletasDoDia ?? []).reduce((a, c) => a + (c.novos ?? 0), 0),
        top: (coletasDoDia ?? [])
          .filter((c) => (c.novos ?? 0) > 0)
          .sort((a, b) => (b.novos ?? 0) - (a.novos ?? 0))
          .slice(0, 5),
        pendentes: (coletasDoDia ?? []).filter((c) => c.status !== 'feito').length,
      }
    : null;

  const somaTotal = (somaLinhas ?? []).reduce((acc, r) => acc + Number(r.valor_face ?? 0), 0);

  // Lotes disponíveis (pra filtro)
  const { data: opcoesData } = await supabase
    .from('prospeccao_precatorios')
    .select('fonte_lote, tribunal, ente_devedor_nome')
    .limit(5000);
  const unicos = (k: 'tribunal' | 'ente_devedor_nome') =>
    Array.from(
      new Set((opcoesData ?? []).map((l) => l[k]).filter((v): v is string => Boolean(v))),
    ).sort();
  const tribunais = unicos('tribunal');
  const devedores = unicos('ente_devedor_nome');

  const canImport = role === 'admin' || role === 'gestao';
  const aba = sp.aba === 'planilha' && canImport ? 'planilha' : 'diario';
  const linkAba = (a: string) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (v && k !== 'aba') p.set(k, v);
    p.set('aba', a);
    return `/admin/prospeccao?${p.toString()}`;
  };

  // DJEN sempre disponível: a flag só preserva o formato da prop da tabela.
  const djenOn = true;

  const pct = (n: number | null) =>
    total ? `${Math.round(((n ?? 0) / total) * 100)}% do banco` : '—';
  const numeros = [
    {
      label: 'Processos no banco',
      valor: total ?? 0,
      detalhe: somaTotal
        ? `${somaTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 })} em valor`
        : 'sem valor informado',
      cor: 'text-neutral-900',
    },
    {
      label: 'Novos na semana',
      valor: novos7 ?? 0,
      detalhe: 'entraram nos últimos 7 dias',
      cor: 'text-sky-700',
    },
    {
      label: 'Enriquecidos',
      valor: enriquecidos ?? 0,
      detalhe: pct(enriquecidos),
      cor: 'text-neutral-900',
    },
    {
      label: 'Prontos pra contato',
      valor: prontos ?? 0,
      detalhe: 'credor achado, sem alerta grave',
      cor: 'text-green-700',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Sem título: o nome da página já está no topo (pedido do Mateo em
          03/12/2026). Primeiro o retrato do banco; depois as duas formas de
          trazer processo (abas); embaixo, a lista. */}
      <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-neutral-200 bg-white lg:grid-cols-4">
        {numeros.map((n, idx) => (
          <div
            key={n.label}
            className={cn(
              'px-5 py-4',
              idx > 0 && 'lg:border-l lg:border-neutral-100',
              idx % 2 === 1 && 'border-l border-neutral-100',
              idx >= 2 && 'border-t border-neutral-100 lg:border-t-0',
            )}
          >
            <div className="text-xs font-medium text-neutral-500">{n.label}</div>
            <div className={cn('mt-1 text-3xl font-semibold tabular-nums', n.cor)}>
              {n.valor.toLocaleString('pt-BR')}
            </div>
            <div className="mt-0.5 text-xs text-neutral-400">{n.detalhe}</div>
          </div>
        ))}
      </div>

      {noite && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-sky-200 bg-sky-50 px-5 py-3 text-sm">
          <span className="font-semibold text-sky-900">
            Noite de {noite.dia.split('-').reverse().join('/')}:{' '}
            {noite.novos.toLocaleString('pt-BR')} processos novos
          </span>
          <span className="text-sky-800">
            {noite.top.map((t) => `${t.tribunal} ${t.novos}`).join(' · ')}
          </span>
          {noite.pendentes > 0 && (
            <span className="text-amber-700">{noite.pendentes} tribunais ainda na fila</span>
          )}
          <Link
            href={`/admin/prospeccao?lote=${encodeURIComponent(`diario:${noite.dia}`)}`}
            className="ml-auto font-medium text-sky-700 hover:underline"
          >
            Ver os novos →
          </Link>
        </div>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav className="inline-flex rounded-xl bg-neutral-100 p-1">
            <AbaLink href={linkAba('diario')} ativa={aba === 'diario'} icone={Newspaper}>
              Buscar no Diário
            </AbaLink>
            {canImport && (
              <AbaLink
                href={linkAba('planilha')}
                ativa={aba === 'planilha'}
                icone={FileSpreadsheet}
              >
                Importar planilha
              </AbaLink>
            )}
          </nav>
          {/* "Recalcular credores" mexe na base inteira de uma vez: só admin. */}
          {role === 'admin' && <ReconsolidarDialog />}
        </div>
        {aba === 'diario' ? <BuscaDiario tribunais={TRIBUNAIS_DJEN} /> : <ImportForm embutido />}
      </section>

      <ProspeccaoTable
        rows={rows ?? []}
        tribunais={tribunais}
        devedores={devedores}
        filtros={{
          lote: sp.lote ?? '',
          origem: sp.origem ?? '',
          chegou: sp.chegou ?? '',
          status: sp.status ?? '',
          q: sp.q ?? '',
          visao,
          tribunal: sp.tribunal ?? '',
          faixa: sp.faixa ?? '',
          devedor: sp.devedor ?? '',
        }}
        role={role}
        juditOn={djenOn}
      />
    </div>
  );
}

function AbaLink({
  href,
  ativa,
  icone: Icone,
  children,
}: {
  href: string;
  ativa: boolean;
  icone: typeof Newspaper;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors',
        ativa ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-500 hover:text-neutral-900',
      )}
    >
      <Icone className={cn('size-4', ativa && 'text-sky-600')} />
      {children}
    </Link>
  );
}
