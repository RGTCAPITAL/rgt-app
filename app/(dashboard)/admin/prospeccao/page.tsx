import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Download, SearchCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { comVendas, conferenciaDisponivel } from '@/lib/conferencia/carregar';
// DJEN é público, sem chave — não precisa de flag de "configurado".
// O batch de enriquecimento sempre roda; se um processo não tiver publicação
// desde set/2024, o item vira `not_found` — o broker sabe que precisa buscar
// por outro caminho.
import { hojeEmSaoPaulo } from '@/lib/datas';
import { proximaPasta } from '@/lib/prospeccao/distribuir';
import { resolverOrdem } from '@/lib/prospeccao/nota';
import { lerEmLotes, lerTudo } from '@/lib/regras/executar';
import {
  ehVisaoIA,
  resolverVisao,
  visoesDoPerfil,
  type VisaoProspeccao,
} from '@/lib/prospeccao/fila';
import {
  cabeNoValor,
  contarListas,
  lerListasIA,
  ordenarItens,
  type ItemIA,
} from '@/lib/prospeccao/listas-ia';
import {
  aplicarOps,
  lerFiltros,
  operacoesDaVisao,
  operacoesDoFiltro,
  resolverPaginacao,
} from '@/lib/prospeccao/filtros-banco';
import { ProspeccaoTable, type LinhaBanco } from './client-table';
import { ReconsolidarDialog } from './reconsolidar-dialog';
import { FaixaNoite, PastasAmanha } from './topo-banco';
import { podeReceber } from './quem-recebe';
import { veBanco } from '@/lib/auth/perfis';
import { idsDaBusca } from '@/lib/busca-programada/resumo';
import type { TriagemDaTela } from '@/lib/triagem/schema';
import { SectionHero, classeBotaoTopo } from '@/components/ui/section-hero';
import { ComoFunciona } from '@/components/ui/como-funciona';

// `nota` é a função nota_processo do banco (migration 060), que o Supabase
// trata como uma coluna a mais: dá pra pedir e ordenar.
const CAMPOS_LINHA =
  'id, numero_processo, tribunal, ente_devedor_nome, valor_face, vencimento_ano, vara_origem, judit_status, cedente_nome_provavel, advogado_nome, advogado_oab, red_flags, status, fonte_lote, lead_id, responsavel_id, qtd_rps, created_at, observacao, tipo_requisicao, natureza_credito, esfera, nota:nota_processo';

/** A análise da IA roda numa server action desta página e leva até ~1 min. */
export const maxDuration = 300;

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
  /** Só o que uma busca programada trouxe (vale nas listas da IA). */
  busca?: string;
  pagina?: string;
  por?: string;
};

export default async function ProspeccaoPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  // As abas "Buscar no Diário" / "Importar planilha" viraram a página Trazer
  // processos (redesign de 16/12/2026): link antigo cai na fonte certa.
  if (sp.aba === 'diario' || sp.aba === 'planilha')
    redirect(`/admin/prospeccao/trazer?fonte=${sp.aba}`);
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

  const podeConferir =
    (role === 'admin' || role === 'gestao') && (await conferenciaDisponivel(supabase));
  // O número do precatório é por onde se acha a venda (comVendas, mais abaixo).
  const camposLinha = podeConferir ? `${CAMPOS_LINHA}, numero_precatorio` : CAMPOS_LINHA;

  // Visão (aba): broker abre na fila, admin e gestão em "Prontos para
  // distribuir". O parâmetro na URL sempre vale — ver resolverVisao.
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

  const ordem = resolverOrdem(sp.ordem);
  const de = (pagina - 1) * porPagina;
  const irPraPrimeiraPagina = () => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp))
      if (typeof v === 'string' && v && k !== 'pagina') p.set(k, v);
    return redirect(`/admin/prospeccao?${p.toString()}`);
  };

  // Listas da IA: quem entra, a ordem e o valor saem da última leitura de cada
  // processo, não de uma coluna do Banco. Erro aqui aparece na tela: lista
  // vazia por falha parece "não tem ninguém pronto".
  const abas = visoesDoPerfil(role);
  if (!abas.includes(visao)) abas.push(visao);
  let itensIA: ItemIA[] = [];
  let erroIA = false;
  let nomeDaBusca: string | null = null;
  if (abas.some(ehVisaoIA)) {
    try {
      itensIA = await lerListasIA(supabase);
      if (sp.busca && /^[0-9a-f-]{36}$/i.test(sp.busca)) {
        const { data: busca } = await supabase
          .from('buscas_programadas')
          .select('nome')
          .eq('id', sp.busca)
          .maybeSingle<{ nome: string }>();
        if (busca) {
          const ids = await idsDaBusca(supabase, sp.busca);
          itensIA = itensIA.filter((i) => ids.has(i.id));
          nomeDaBusca = busca.nome;
        }
      }
    } catch (e) {
      console.error('[banco] listas da IA:', e);
      erroIA = true;
    }
  }

  let rows: LinhaBanco[] | null = null;
  let totalRecorte = 0;
  let resumoRecorte: { comValor: number; soma: number } | null = null;
  const itensDaPagina: Record<string, ItemIA> = {};
  if (ehVisaoIA(visao)) {
    const daLista = itensIA.filter((i) => i.visao === visao && cabeNoValor(i, filtros));
    const opsSemValor = [
      ...operacoesDaVisao(visao, { loteNoite }),
      ...operacoesDoFiltro({ ...filtros, faixa: [], vmin: null, vmax: null }, { inicioHojeMs }),
    ];
    const noRecorte = new Set(
      (
        await lerEmLotes<{ id: string }>(
          'recorte da lista da IA',
          daLista.map((i) => i.id),
          (lote, a, b) =>
            aplicarOps(supabase.from('prospeccao_precatorios').select('id'), opsSemValor)
              .in('id', lote)
              .order('id')
              .range(a, b),
        )
      ).map((l) => l.id),
    );
    const itens = ordenarItens(
      daLista.filter((i) => noRecorte.has(i.id)),
      ordem,
    );
    totalRecorte = itens.length;
    if (pagina > 1 && de >= totalRecorte) irPraPrimeiraPagina();
    const comValor = itens.filter((i) => i.valor !== null);
    resumoRecorte = {
      comValor: comValor.length,
      soma: comValor.reduce((acc, i) => acc + (i.valor ?? 0), 0),
    };
    const daPagina = itens.slice(de, de + porPagina);
    for (const i of daPagina) itensDaPagina[i.id] = i;
    const { data, error } = await supabase
      .from('prospeccao_precatorios')
      .select(camposLinha)
      .in(
        'id',
        daPagina.map((i) => i.id),
      )
      .returns<LinhaBanco[]>();
    if (error) {
      console.error('[banco] linhas da lista da IA:', error.message);
      erroIA = true;
    }
    const porId = new Map((data ?? []).map((r) => [r.id, r]));
    rows = daPagina.flatMap((i) => porId.get(i.id) ?? []);
  } else {
    // Query paginada no servidor, com o total exato do recorte (antes cortava
    // em 200 sem dizer).
    let query = aplicarOps(
      supabase.from('prospeccao_precatorios').select(camposLinha, { count: 'exact' }),
      opsRecorte,
    );
    // "Melhores primeiro" (padrão): nota, e no empate o maior valor.
    if (ordem === 'melhores') query = query.order('nota_processo', { ascending: false });
    if (ordem !== 'recentes')
      query = query.order('valor_face', { ascending: false, nullsFirst: false });
    // Os do Diário chegam sem valor: entre eles, os que chegaram por último
    // primeiro. O id desempata, senão a mesma linha cai em duas páginas.
    query = query.order('created_at', { ascending: false }).order('id');
    const lista = await query.range(de, de + porPagina - 1).returns<LinhaBanco[]>();
    // Página depois da última (filtro mudou com ?pagina= na URL): volta pra 1.
    if (lista.error?.code === 'PGRST103') irPraPrimeiraPagina();
    rows = lista.data;
    totalRecorte = lista.count ?? 0;

    // Soma do recorte inteiro, não só da página. O PostgREST daqui não soma
    // (agregação desligada), então lê só o valor das linhas com valor, em
    // páginas de 1.000. Proposta de RPC em design/sql-proposto-filtros.sql.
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
  }

  if (podeConferir && rows) rows = await comVendas(supabase, rows);

  // A leitura mais nova da IA de cada processo da página. `null` = quem está
  // olhando não vê a análise, ou a tabela ainda não existe no banco: a tela
  // esconde a seção em vez de mostrar um botão que não funciona.
  let triagens: Record<string, TriagemDaTela> | null = null;
  if (role === 'admin' || role === 'gestao') {
    const { data: lidas, error: erroTriagens } = await supabase
      .from('processo_triagens')
      .select('prospeccao_id, decisao, resultado, created_at')
      .in(
        'prospeccao_id',
        (rows ?? []).map((r) => r.id),
      )
      .not('decisao', 'is', null)
      .order('created_at', { ascending: true })
      .returns<TriagemDaTela[]>();
    if (!erroTriagens) triagens = Object.fromEntries(lidas.map((t) => [t.prospeccao_id, t]));
  }

  // Contagem de cada aba, só com o recorte da visão (sem os chips): é o
  // tamanho da pergunta de trabalho, como na maquete.
  const contagemIA = erroIA ? null : contarListas(itensIA);
  const visoes: { key: VisaoProspeccao; qtd: number | null }[] = await Promise.all(
    abas.map(async (v) => {
      if (ehVisaoIA(v)) return { key: v, qtd: contagemIA?.[v] ?? null };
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
  const pasta = proximaPasta(hoje);
  const dias = { hoje, proximo: pasta.dia, proximoRotulo: pasta.rotulo };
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
  // O filtro "Distribuído para" continua com a gestão: até 23/12/2026 ela
  // também recebia, e o credor mandado antes tem que ser achado.
  const donosFiltro = (usuarios ?? [])
    .filter((u) => u.ativo && ['gestao', 'comercial'].includes(u.perfil?.slug ?? ''))
    .map((u) => ({ id: u.id, nome: u.nome ?? 'Sem nome' }));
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
    equipe = (usuarios ?? []).filter(podeReceber).map((u) => ({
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

  // DJEN sempre disponível: a flag só preserva o formato da prop da tabela.
  const djenOn = true;

  return (
    <div className="space-y-6">
      {/* Topo do redesign de 16/12/2026: as formas de trazer processo saíram
          daqui (página Trazer processos); fica o que importa pra distribuir. */}
      <SectionHero
        title="Banco de processos"
        subtitle="Confira os prontos e distribua para a equipe."
        tom="banco"
        lado={
          podeDistribuir ? (
            <PastasAmanha equipe={equipe} dia={dias.proximo} rotulo={dias.proximoRotulo} />
          ) : undefined
        }
        action={
          <div className="flex items-start gap-2">
            {/* Um embaixo do outro quando a faixa está cheia: lado a lado
                espremiam o título. */}
            <div className="flex flex-col gap-2 sm:flex-row xl:flex-col">
              <Link href="/admin/prospeccao/trazer" className={classeBotaoTopo('banco')}>
                <Download className="size-4" />
                Trazer processos
              </Link>
              {podeConferir && (
                <Link href="/admin/prospeccao/conferir" className={classeBotaoTopo('banco')}>
                  <SearchCheck className="size-4" />
                  Conferir planilha
                </Link>
              )}
            </div>
            {/* "Recalcular credores" mexe na base inteira de uma vez: só admin. */}
            {role === 'admin' && <ReconsolidarDialog noMenu />}
          </div>
        }
      >
        <div className="space-y-3">
          {noite && <FaixaNoite noite={noite} />}
          <ComoFunciona sobreCor>
            Os processos chegam do Diário toda noite. A IA lê cada um e separa os que valem a
            ligação. Você confere os prontos e distribui para a pasta de quem vai ligar.
          </ComoFunciona>
        </div>
      </SectionHero>

      {nomeDaBusca && ehVisaoIA(visao) && (
        <p className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          Mostrando só o que veio da busca <strong>{nomeDaBusca}</strong>.{' '}
          <Link
            href={`/admin/prospeccao?visao=${visao}`}
            className="font-medium text-sky-700 underline underline-offset-2"
          >
            Ver todos
          </Link>
        </p>
      )}

      <ProspeccaoTable
        rows={rows ?? []}
        triagens={triagens}
        itensIA={itensDaPagina}
        erroIA={erroIA}
        qtdProntos={contagemIA?.prontos ?? 0}
        ordem={ordem}
        anoAtual={Number(hoje.slice(0, 4))}
        equipe={equipe}
        donosFiltro={donosFiltro}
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
