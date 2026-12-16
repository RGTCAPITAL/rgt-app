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
import { resolverVisao, visoesDoPerfil, type VisaoProspeccao } from '@/lib/prospeccao/fila';
import {
  aplicarOps,
  lerFiltros,
  operacoesDaVisao,
  operacoesDoFiltro,
  resolverPaginacao,
} from '@/lib/prospeccao/filtros-banco';
import { ProspeccaoTable } from './client-table';
import { ReconsolidarDialog } from './reconsolidar-dialog';
import { ImportForm } from './importar/import-form';
import { BuscaDiario } from './busca-diario';
import { TRIBUNAIS_DJEN } from '@/lib/djen/tribunais';
import { veBanco } from '@/lib/auth/perfis';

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
  // Filtros novos do redesign (16/12/2026) e paginação.
  uf?: string;
  vmin?: string;
  vmax?: string;
  loa?: string;
  nota?: string;
  nome?: string;
  obs?: string;
  alerta?: string;
  dono?: string;
  pagina?: string;
  por?: string;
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

  // Visão (aba): broker abre na fila, admin e gestão em "Para distribuir", o
  // resto em "todos". O parâmetro na URL sempre vale — ver resolverVisao.
  const visao = resolverVisao(sp.visao, role, { lote: sp.lote });
  const filtros = lerFiltros((k) => {
    const v = (sp as Record<string, string | string[] | undefined>)[k];
    return Array.isArray(v) ? v[0] : v;
  });
  const { pagina, porPagina } = resolverPaginacao(sp.pagina, sp.por);

  // "Chegaram esta noite" = o lote da última noite em que o robô terminou.
  const { data: coletaNoite } = await supabase
    .from('diario_coletas')
    .select('dia')
    .eq('status', 'feito')
    .order('dia', { ascending: false })
    .limit(1)
    .maybeSingle<{ dia: string }>();
  const loteNoite = coletaNoite ? `diario:${coletaNoite.dia}` : null;

  const inicioHojeMs = new Date(`${hojeEmSaoPaulo()}T00:00:00-03:00`).getTime();
  const opsRecorte = [
    ...operacoesDaVisao(visao, { loteNoite }),
    ...operacoesDoFiltro(filtros, { inicioHojeMs }),
  ];

  // Query paginada no servidor, com o total exato do recorte (antes cortava
  // em 200 sem dizer). `nota` é a função nota_processo do banco (migration
  // 060), que o Supabase trata como uma coluna a mais: dá pra pedir e ordenar.
  const ordem = resolverOrdem(sp.ordem);
  let query = aplicarOps(
    supabase
      .from('prospeccao_precatorios')
      .select(
        'id, numero_processo, tribunal, ente_devedor_nome, valor_face, vencimento_ano, vara_origem, judit_status, cedente_nome_provavel, advogado_nome, advogado_oab, red_flags, status, fonte_lote, lead_id, responsavel_id, qtd_rps, created_at, observacao, tipo_requisicao, natureza_credito, esfera, nota:nota_processo',
        { count: 'exact' },
      ),
    opsRecorte,
  );
  // "Melhores primeiro" (padrão): nota, e no empate o maior valor.
  if (ordem === 'melhores') query = query.order('nota_processo', { ascending: false });
  if (ordem !== 'recentes')
    query = query.order('valor_face', { ascending: false, nullsFirst: false });
  // Os do Diário chegam sem valor: entre eles, os que chegaram por último
  // primeiro. O id desempata, senão a mesma linha cai em duas páginas.
  query = query.order('created_at', { ascending: false }).order('id');
  const de = (pagina - 1) * porPagina;
  const { data: rows, count, error: erroLista } = await query.range(de, de + porPagina - 1);
  // Página depois da última (filtro mudou com ?pagina= na URL): volta pra 1.
  if (erroLista?.code === 'PGRST103') {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp))
      if (typeof v === 'string' && v && k !== 'pagina') p.set(k, v);
    redirect(`/admin/prospeccao?${p.toString()}`);
  }
  const totalRecorte = count ?? 0;

  // Soma do recorte inteiro, não só da página. O PostgREST daqui não soma
  // (agregação desligada), então lê só o valor das linhas com valor, em
  // páginas de 1.000. Proposta de RPC em design/sql-proposto-filtros.sql.
  let resumoRecorte: { comValor: number; soma: number } | null = null;
  try {
    const comValor = await lerTudo<{ valor_face: number }>('soma do recorte', (a, b) =>
      aplicarOps(supabase.from('prospeccao_precatorios').select('id, valor_face'), opsRecorte)
        .not('valor_face', 'is', null)
        .order('id')
        .range(a, b),
    );
    resumoRecorte = {
      comValor: comValor.length,
      soma: comValor.reduce((acc, r) => acc + Number(r.valor_face), 0),
    };
  } catch {
    resumoRecorte = null;
  }

  // Contagem de cada aba, só com o recorte da visão (sem os chips): é o
  // tamanho da pergunta de trabalho, como na maquete.
  const abas = visoesDoPerfil(role);
  if (!abas.includes(visao)) abas.push(visao);
  const visoes: { key: VisaoProspeccao; qtd: number | null }[] = await Promise.all(
    abas.map(async (v) => {
      const { count: n } = await aplicarOps(
        supabase.from('prospeccao_precatorios').select('id', { count: 'exact', head: true }),
        operacoesDaVisao(v, { loteNoite }),
      );
      return { key: v, qtd: n ?? null };
    }),
  );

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

  // Opções do "+ Filtro" com a contagem do banco inteiro (migration 058).
  const tribunais = resumo?.tribunais ?? [];
  const devedores = resumo?.devedores ?? [];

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

  return (
    <div className="space-y-6">
      {/* Sem título: o nome da página já está no topo (pedido do Mateo em
          03/12/2026). Os quatro cartões de número viraram as abas (visões)
          em cima da lista (redesign de 16/12/2026). */}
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
        visoes={visoes}
        total={totalRecorte}
        resumoRecorte={resumoRecorte}
        pagina={pagina}
        porPagina={porPagina}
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
