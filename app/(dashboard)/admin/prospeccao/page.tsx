import Link from 'next/link';
import { redirect } from 'next/navigation';
import { FileSpreadsheet, Newspaper } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
// DJEN é público, sem chave — não precisa de flag de "configurado".
// O batch de enriquecimento sempre roda; se um processo não tiver publicação
// desde set/2024, o item vira `not_found` — o broker sabe que precisa buscar
// por outro caminho.
import { cn } from '@/lib/utils';
import { hojeEmSaoPaulo, proximoDiaUtil, somarDias } from '@/lib/datas';
import { resolverOrdem } from '@/lib/prospeccao/nota';
import { lerTudo } from '@/lib/regras/executar';
import { FAIXAS_VALOR } from '@/lib/prospeccao/em-que-pe';
import { resolverVisao, STATUS_NA_FILA } from '@/lib/prospeccao/fila';
import { ProspeccaoTable } from './client-table';
import { ReconsolidarDialog } from './reconsolidar-dialog';
import { ImportForm } from './importar/import-form';
import { BuscaDiario } from './busca-diario';
import { TRIBUNAIS_DJEN } from '@/lib/djen/tribunais';
import { veBanco } from '@/lib/auth/perfis';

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
  tipo?: string;
  natureza?: string;
  esfera?: string;
  ordem?: string;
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

  if (!role || !veBanco(role)) {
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

  // Query com filtros. `nota` é a função nota_processo do banco (migration
  // 060), que o Supabase trata como uma coluna a mais: dá pra pedir e ordenar.
  const ordem = resolverOrdem(sp.ordem);
  let query = supabase
    .from('prospeccao_precatorios')
    .select(
      'id, numero_processo, tribunal, ente_devedor_nome, valor_face, vencimento_ano, vara_origem, judit_status, cedente_nome_provavel, advogado_nome, advogado_oab, red_flags, status, fonte_lote, lead_id, responsavel_id, qtd_rps, created_at, observacao, tipo_requisicao, natureza_credito, esfera, nota:nota_processo',
    );
  // "Melhores primeiro" (padrão): nota, e no empate o maior valor.
  if (ordem === 'melhores') query = query.order('nota_processo', { ascending: false });
  if (ordem !== 'recentes')
    query = query.order('valor_face', { ascending: false, nullsFirst: false });
  // Os do Diário chegam sem valor: entre eles, os que chegaram por último primeiro.
  query = query.order('created_at', { ascending: false }).limit(PAGE_SIZE);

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
  // Tipo de ativo (pedido do Renato, 15/12). "sem" = ainda não classificado.
  const filtroCampo = (coluna: string, valor: string | undefined, ok: readonly string[]) => {
    if (valor === 'sem') query = query.is(coluna, null);
    else if (valor && ok.includes(valor)) query = query.eq(coluna, valor);
  };
  filtroCampo('tipo_requisicao', sp.tipo, ['Precatório', 'RPV']);
  filtroCampo('natureza_credito', sp.natureza, ['Alimentar', 'Comum']);
  filtroCampo('esfera', sp.esfera, ['Federal', 'Estadual', 'Municipal']);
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

  // Distribuir (só admin e gestão): quem pode receber credores e quantos
  // novos cada um já tem por dia, pra a janela avisar quem passa da meta.
  const hoje = hojeEmSaoPaulo();
  const proximo = proximoDiaUtil(somarDias(hoje, 1));
  const dias = {
    hoje,
    proximo,
    proximoRotulo: proximo === somarDias(hoje, 1) ? 'Amanhã' : 'Segunda',
  };
  const podeDistribuir = role === 'admin' || role === 'gestao';
  const { data: usuarios } = podeDistribuir
    ? await supabase
        .from('usuarios')
        .select('id, nome, ativo, perfil:perfis(slug)')
        .order('nome')
        .returns<
          { id: string; nome: string | null; ativo: boolean; perfil: { slug: string } | null }[]
        >()
    : { data: null };
  const nomes = Object.fromEntries((usuarios ?? []).map((u) => [u.id, u.nome ?? 'Sem nome']));
  let equipe: { id: string; nome: string; novosPorDia: Record<string, number> }[] = [];
  if (podeDistribuir) {
    const novos = await lerTudo<{ dono_id: string | null; distribuido_para: string | null }>(
      'novos por dono',
      (de, ate) =>
        supabase
          .from('leads')
          .select('dono_id, distribuido_para')
          .eq('status', 'novo')
          .order('id')
          .range(de, ate),
    );
    const porDono = new Map<string, Record<string, number>>();
    for (const l of novos) {
      if (!l.dono_id) continue;
      // Credor sem dia (criado antes da distribuição) ou de dia que já passou
      // continua na etapa Novo: conta como de hoje.
      const dia = l.distribuido_para && l.distribuido_para > hoje ? l.distribuido_para : hoje;
      const m = porDono.get(l.dono_id) ?? {};
      m[dia] = (m[dia] ?? 0) + 1;
      porDono.set(l.dono_id, m);
    }
    // Recebe credor quem trabalha credor: gestão e Comercial (estagiários).
    // Admin (contas de teste), jurídico (não enxerga o CRM) e Broker/Parceiro
    // (de fora: traz os próprios credores) ficam de fora.
    equipe = (usuarios ?? [])
      .filter((u) => u.ativo && ['gestao', 'comercial'].includes(u.perfil?.slug ?? ''))
      .map((u) => ({
        id: u.id,
        nome: u.nome ?? 'Sem nome',
        novosPorDia: porDono.get(u.id) ?? {},
      }));
  }

  // Números do banco (pedido do Mateo em 03/12/2026: o banco agora é pra
  // guardar processo e separar quem dá pra procurar, não um funil de importação).
  // Calculado no banco (migration 058): o Supabase devolve no máximo 1.000
  // linhas por consulta, então somar/listar no app cortava os números.
  type Resumo = {
    total: number;
    novos_7d: number;
    com_valor: number;
    soma_valor: number;
    com_oficio: number;
    prontos: number;
    tribunais: { nome: string; qtd: number }[];
    devedores: { nome: string; qtd: number }[];
  };
  const { data: resumoBruto } = await supabase.rpc('resumo_banco_processos');
  const resumo = (resumoBruto ?? null) as Resumo | null;
  const total = resumo?.total ?? 0;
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

  const somaTotal = Number(resumo?.soma_valor ?? 0);

  const tribunais = (resumo?.tribunais ?? []).map((t) => t.nome);
  const devedores = (resumo?.devedores ?? []).map((d) => d.nome);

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
        ? `${somaTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 })} em ${(resumo?.com_valor ?? 0).toLocaleString('pt-BR')} com valor`
        : 'nenhum com valor informado',
      cor: 'text-neutral-900',
    },
    {
      label: 'Novos na semana',
      valor: resumo?.novos_7d ?? 0,
      detalhe: 'entraram nos últimos 7 dias',
      cor: 'text-sky-700',
    },
    {
      // "Enriquecidos" deu 100% depois do robô (tudo chega com os dados do
      // Diário). O que separa processo maduro é o ofício/RPV citado.
      label: 'Com ofício ou RPV',
      valor: resumo?.com_oficio ?? 0,
      detalhe: pct(resumo?.com_oficio ?? 0),
      cor: 'text-neutral-900',
    },
    {
      label: 'Prontos pra contato',
      valor: resumo?.prontos ?? 0,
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
        ordem={ordem}
        anoAtual={Number(hoje.slice(0, 4))}
        equipe={equipe}
        nomes={nomes}
        dias={dias}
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
          tipo: sp.tipo ?? '',
          natureza: sp.natureza ?? '',
          esfera: sp.esfera ?? '',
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
