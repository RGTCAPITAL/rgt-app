import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  Briefcase,
  AlertTriangle,
  CircleDollarSign,
  TrendingUp,
  Sparkles,
  Plus,
  Inbox,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { labelEtapa } from '@/lib/workflow';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { lerEmLotes, lerTudo } from '@/lib/regras/executar';
import { contar } from '@/lib/crm/pastas';
import { lerLinhasPastas, pastasDaEquipe } from '@/lib/crm/carregar-pastas';
import { operacoesPorEtapa, totalAberto } from '@/lib/painel/painel';
import {
  diasDesde,
  inicioDoPeriodo,
  lerPeriodo,
  meiaNoiteSP,
  metaDoPeriodo,
  montarAtencao,
  montarMudancas,
  passouDoPrazo,
  placarDoPeriodo,
  quandoCurto,
  reais,
  resumirTrabalho,
  situacaoPessoa,
  type AtividadeLida,
  type ColetaLida,
  type Movimento,
  type OpAberta,
  type PassoOperacaoLido,
} from '@/lib/painel/painel-dono';
import { TIPOS_ATIVO } from './operacoes/nova/schemas';
import {
  EquipeHoje,
  HeroInicio,
  ICONES_REGUA,
  OQueMudou,
  OperacoesAndamento,
  PedeAtencao,
  ReguaDoFluxo,
  type LinhaEquipe,
  type LinhaOpTabela,
} from './_painel/painel-dono';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { KpiTile, SectionHero, classeBotaoTopo } from '@/components/ui/section-hero';
import { cn } from '@/lib/utils';

type UsuarioComPerfil = {
  nome: string | null;
  perfis: { slug: string; nome: string } | null;
};

/** Operação aberta como o painel do dono lê. */
type OpLida = {
  id: string;
  numero_processo: string;
  cedente_nome: string;
  tipo: string;
  etapa_atual: string;
  valor_total: number | string | null;
  updated_at: string;
  dono: { nome: string | null } | null;
};

type OpResumo = {
  id: string;
  numero_processo: string;
  cedente_nome: string;
  tipo: string;
  etapa_atual: string;
  valor_total: number;
  preco_aceito: boolean | null;
  updated_at: string;
  dono: { nome: string | null } | null;
};

function fmtBRL(v: number): string {
  return Number(v).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    // Com centavos: o Renato pediu a vírgula nos valores (03/12/2026).
    minimumFractionDigits: 2,
  });
}
function fmtRel(iso: string): string {
  const d = new Date(iso);
  const dias = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (dias === 0) return 'hoje';
  if (dias === 1) return 'ontem';
  if (dias < 30) return `há ${dias}d`;
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
function classesEtapa(etapa: string): string {
  if (etapa === 'finalizada')
    return 'border-transparent bg-emerald-100 text-emerald-800 hover:bg-emerald-100';
  if (etapa === 'cancelada') return 'border-transparent bg-red-100 text-red-800 hover:bg-red-100';
  if (etapa === 'pagamento')
    return 'border-transparent bg-blue-100 text-blue-800 hover:bg-blue-100';
  return 'border-transparent bg-neutral-100 text-neutral-700 hover:bg-neutral-100';
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string | string[] }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: usuario } = await supabase
    .from('usuarios')
    .select('nome, perfis(slug, nome)')
    .eq('id', user.id)
    .single<UsuarioComPerfil>();

  const perfil = usuario?.perfis?.slug ?? null;
  const primeiroNome = (usuario?.nome ?? '').split(' ')[0] || null;

  if (!perfil) {
    return (
      <div className="mx-auto max-w-2xl">
        <h1 className="text-4xl font-semibold tracking-tight">Bem-vindo</h1>
        <div className="mt-6 flex gap-3 rounded-md border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <AlertTriangle className="size-5 shrink-0" />
          <div>
            <h3 className="font-semibold">Aguardando definição de perfil</h3>
            <p className="mt-2">
              Sua conta foi criada mas ainda não tem perfil. Peça pro admin te promover em{' '}
              <code>/admin/usuarios</code>.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ===== JURÍDICO =====
  if (perfil === 'juridico') {
    const { data: ddJuridica } = await supabase
      .from('operacoes')
      .select(
        'id, numero_processo, cedente_nome, tipo, etapa_atual, valor_total, preco_aceito, updated_at, dono:usuarios!operacoes_dono_id_fkey(nome)',
      )
      .eq('etapa_atual', 'due_diligence_juridica')
      // Só as dele: mostrava as de outro advogado como "aguardando seu parecer".
      .eq('juridico_id', user.id)
      .order('updated_at', { ascending: true })
      .limit(20)
      .returns<OpResumo[]>();

    const { count: totalDD } = await supabase
      .from('operacoes')
      .select('id', { count: 'exact', head: true })
      .eq('etapa_atual', 'due_diligence_juridica')
      .eq('juridico_id', user.id);

    return (
      <div>
        <Header primeiroNome={primeiroNome} perfilLabel={usuario?.perfis?.nome ?? 'Jurídico'} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <KpiTile
            label="Em DD Jurídica"
            value={String(totalDD ?? 0)}
            sub="aguardando seu parecer"
            icon={Briefcase}
            tom="violeta"
          />
          <KpiTile
            label="Valor total em análise"
            value={fmtBRL((ddJuridica ?? []).reduce((a, o) => a + Number(o.valor_total || 0), 0))}
            sub={`${ddJuridica?.length ?? 0} operações listadas abaixo`}
            icon={CircleDollarSign}
            tom="verde"
          />
        </div>
        <SectionOps
          titulo="Sua fila de due diligence"
          icon={Briefcase}
          ops={ddJuridica ?? []}
          vazio="Nenhuma operação aguardando parecer jurídico agora."
        />
      </div>
    );
  }

  // ===== COMERCIAL: o dia dele começa no "Hoje" (lista + mensagem pronta) =====
  if (perfil === 'comercial') redirect('/hoje');

  // ===== BROKER (só as operações dele) =====
  if (perfil === 'broker') {
    const { data: minhas } = await supabase
      .from('operacoes')
      .select(
        'id, numero_processo, cedente_nome, tipo, etapa_atual, valor_total, preco_aceito, updated_at, dono:usuarios!operacoes_dono_id_fkey(nome)',
      )
      .order('updated_at', { ascending: false })
      .limit(10)
      .returns<OpResumo[]>();

    const emAndamento = (minhas ?? []).filter(
      (o) => o.etapa_atual !== 'finalizada' && o.etapa_atual !== 'cancelada',
    );
    const valorTotalPipeline = emAndamento.reduce((a, o) => a + Number(o.valor_total || 0), 0);
    const finalizadas = (minhas ?? []).filter((o) => o.etapa_atual === 'finalizada').length;

    return (
      <div>
        <Header primeiroNome={primeiroNome} perfilLabel="Broker" cta />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <KpiTile
            label="Em andamento"
            value={String(emAndamento.length)}
            sub="operações suas ativas"
            icon={Briefcase}
            tom="azul"
          />
          <KpiTile
            label="Pipeline"
            value={fmtBRL(valorTotalPipeline)}
            sub="valor total em andamento"
            icon={TrendingUp}
            tom="verde"
          />
          <KpiTile
            label="Finalizadas (recentes)"
            value={String(finalizadas)}
            sub="nas últimas 10"
            icon={CircleDollarSign}
            tom="violeta"
          />
        </div>
        <SectionOps
          titulo="Suas operações recentes"
          icon={Sparkles}
          ops={(minhas ?? []).slice(0, 5)}
          vazio="Você ainda não cadastrou nenhuma operação. Comece pelo botão acima."
        />
      </div>
    );
  }

  // ===== ADMIN / GESTÃO: painel do dono =====
  // Do Banco de processos ao pagamento numa tela só: o Renato "tem que ver
  // tudo o que está rolando" (reunião de 03/12). Redesign de 16/12: o que pede
  // decisão no topo, régua única do fluxo, equipe e "o que mudou" no período.
  const agora = new Date();
  const hoje = hojeEmSaoPaulo(agora);
  const periodo = lerPeriodo((await searchParams).periodo);
  const inicio = meiaNoiteSP(inicioDoPeriodo(periodo, hoje));
  const inicioHoje = meiaNoiteSP(hoje);
  const seteDiasAtras = new Date(agora.getTime() - 7 * 86400000).toISOString();

  const [
    linhasCredores,
    opsAbertas,
    banco,
    bancoSemana,
    leadsExtras,
    atividades,
    mensagens,
    passos,
    coletas,
    ultimaColeta,
  ] = await Promise.all([
    lerLinhasPastas(supabase),
    lerTudo<OpLida>('operacoes', (de, ate) =>
      supabase
        .from('operacoes')
        .select(
          'id, numero_processo, cedente_nome, tipo, etapa_atual, valor_total, updated_at, dono:usuarios!operacoes_dono_id_fkey(nome)',
        )
        .not('etapa_atual', 'in', '(finalizada,cancelada)')
        .order('id')
        .range(de, ate),
    ),
    supabase.from('prospeccao_precatorios').select('id', { count: 'exact', head: true }),
    supabase
      .from('prospeccao_precatorios')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', seteDiasAtras),
    // Valores que as pastas não trazem: soma das propostas enviadas e dos
    // processos dos credores sem dono.
    lerTudo<{
      dono_id: string | null;
      status: string;
      valor_processo: number | string | null;
      valor_proposta_indicativa: number | string | null;
      created_at: string;
    }>('leads (valores)', (de, ate) =>
      supabase
        .from('leads')
        .select('dono_id, status, valor_processo, valor_proposta_indicativa, created_at')
        .neq('status', 'perdido')
        .or('dono_id.is.null,status.eq.proposta_enviada')
        .order('id')
        .range(de, ate),
    ),
    // Daqui pra baixo é o período: se falhar, a seção só fica vazia.
    supabase
      .from('lead_atividades')
      .select(
        'tipo, de, para, detalhe, created_at, lead_id, autor_id, autor:usuarios(nome), lead:leads(nome, valor_proposta_indicativa)',
      )
      .gte('created_at', inicio)
      .order('created_at', { ascending: false })
      .limit(5000)
      .returns<(AtividadeLida & { lead_id: string; autor_id: string | null })[]>(),
    supabase
      .from('whatsapp_mensagens')
      .select('autor_id, lead_id, created_at')
      .eq('direcao', 'saida')
      .not('autor_id', 'is', null)
      .gte('created_at', inicio)
      .limit(5000)
      .returns<{ autor_id: string; lead_id: string | null; created_at: string }[]>(),
    supabase
      .from('etapas_operacao')
      .select(
        'etapa, entrou_em, autorizado_por:usuarios(nome), operacao:operacoes(cedente_nome, valor_total)',
      )
      .gte('entrou_em', inicio)
      .order('entrou_em', { ascending: false })
      .limit(500)
      .returns<PassoOperacaoLido[]>(),
    supabase
      .from('diario_coletas')
      .select('terminado_em, novos')
      .eq('status', 'feito')
      .gte('terminado_em', inicio)
      .limit(2000)
      .returns<ColetaLida[]>(),
    supabase
      .from('diario_coletas')
      .select('terminado_em')
      .eq('status', 'feito')
      .order('terminado_em', { ascending: false })
      .limit(1)
      .maybeSingle<{ terminado_em: string | null }>(),
  ]);

  // Quando cada operação aberta entrou na etapa em que está (dias na etapa).
  const idsAbertas = opsAbertas.map((o) => o.id);
  const entradas = idsAbertas.length
    ? await lerEmLotes<{ operacao_id: string; entrou_em: string }>(
        'etapas_operacao (atual)',
        idsAbertas,
        (lote, de, ate) =>
          supabase
            .from('etapas_operacao')
            .select('operacao_id, entrou_em')
            .in('operacao_id', lote)
            .is('saiu_em', null)
            .order('id')
            .range(de, ate),
      )
    : [];
  const entrouEm = new Map(entradas.map((e) => [e.operacao_id, e.entrou_em]));

  const { pastas } = await pastasDaEquipe(supabase, linhasCredores, hoje);

  // ── Régua (agora) ──
  const etapasOps = operacoesPorEtapa(opsAbertas);
  const aberto = totalAberto(etapasOps);
  const pagar = etapasOps.find((e) => e.etapa === 'pagamento') ?? { qtd: 0, valor: 0 };
  const comDono = contar(
    linhasCredores.filter((l) => l.dono_id),
    hoje,
  );
  const emConversa = linhasCredores.filter(
    (l) => l.status === 'em_contato' || l.status === 'qualificado',
  ).length;
  const propostas = leadsExtras.filter((l) => l.status === 'proposta_enviada');
  const valorPropostas = propostas.reduce(
    (s, l) => s + (Number(l.valor_proposta_indicativa) || 0),
    0,
  );
  const semDonoLinhas = leadsExtras.filter((l) => !l.dono_id);
  const semDono = {
    qtd: semDonoLinhas.length,
    valor: semDonoLinhas.reduce((s, l) => s + (Number(l.valor_processo) || 0), 0),
    maisAntigo: semDonoLinhas.reduce<string | null>(
      (m, l) => (!m || l.created_at < m ? l.created_at : m),
      null,
    ),
  };

  // ── Atenção (agora) ──
  const ops: OpAberta[] = opsAbertas.map((o) => ({
    id: o.id,
    numero_processo: o.numero_processo,
    cedente_nome: o.cedente_nome,
    etapa_atual: o.etapa_atual,
    valor_total: o.valor_total,
    desde: entrouEm.get(o.id) ?? o.updated_at,
    dono: o.dono?.nome ?? null,
  }));
  const atencao = montarAtencao(ops, semDono, agora);
  const ultimoRobo = ultimaColeta.data?.terminado_em ?? null;
  const roboAtrasado = !ultimoRobo || diasDesde(ultimoRobo, agora) >= 2;
  const rodape = {
    texto: ultimoRobo
      ? `Robô do Diário rodou por último ${quandoCurto(ultimoRobo, hoje)}${roboAtrasado ? ' · está parado há mais de um dia' : ''}`
      : 'O robô do Diário ainda não rodou nenhuma vez',
    alerta: roboAtrasado,
  };

  // ── Operações (agora): as mais paradas primeiro ──
  const linhasTabela: LinhaOpTabela[] = opsAbertas
    .map((o) => ({
      id: o.id,
      credor: o.cedente_nome,
      detalhe: [o.numero_processo, TIPOS_ATIVO.find((t) => t.value === o.tipo)?.label]
        .filter(Boolean)
        .join(' · '),
      etapa: o.etapa_atual,
      etapaLabel: labelEtapa(o.etapa_atual),
      dias: diasDesde(entrouEm.get(o.id) ?? o.updated_at, agora),
      valor: Number(o.valor_total) || 0,
    }))
    .sort(
      (a, b) =>
        Number(passouDoPrazo(b.etapa, b.dias)) - Number(passouDoPrazo(a.etapa, a.dias)) ||
        b.dias - a.dias,
    )
    .slice(0, 8);

  // ── Equipe e o que mudou (período) ──
  const listaAtividades = atividades.data ?? [];
  const movimentos: Movimento[] = [
    ...listaAtividades.map((a) => ({
      autor_id: a.autor_id,
      lead_id: a.lead_id,
      tipo: a.tipo,
      created_at: a.created_at,
    })),
    ...(mensagens.data ?? []).map((m) => ({ ...m, tipo: 'mensagem' })),
  ];
  const noPeriodo = resumirTrabalho(movimentos, inicio);
  const deHoje = resumirTrabalho(movimentos, inicioHoje);
  const meta = metaDoPeriodo(periodo, hoje);
  const horaSP = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
  });
  const equipe: LinhaEquipe[] = pastas
    .filter((p) => p.chave !== 'todos' && p.chave !== 'sem-dono')
    .map((p) => {
      const t = noPeriodo.porPessoa[p.chave];
      const ultimoHoje = deHoje.porPessoa[p.chave]?.ultimo ?? null;
      return {
        id: p.chave,
        nome: p.nome,
        naPasta: p.ativos,
        feitos: t?.credores ?? 0,
        meta,
        mensagens: t?.mensagens ?? 0,
        etapas: t?.etapas ?? 0,
        situacao: situacaoPessoa(ultimoHoje, agora),
        ultimoHoje: ultimoHoje ? horaSP.format(new Date(ultimoHoje)) : null,
      };
    })
    // Quem trabalhou mais no período primeiro; pasta vazia por último.
    .sort((a, b) => b.feitos - a.feitos || b.naPasta - a.naPasta);

  const listaPassos = passos.data ?? [];
  const placar = placarDoPeriodo(listaAtividades, listaPassos);
  const mudancas = montarMudancas(listaAtividades, listaPassos, coletas.data ?? []);

  return (
    <div>
      <HeroInicio
        primeiroNome={primeiroNome}
        agora={agora}
        pendencias={atencao.length}
        trabalhados={deHoje.credoresDaEquipe}
        nasPastas={comDono.ativos}
        periodo={periodo}
      />

      <ReguaDoFluxo
        passos={[
          {
            titulo: 'Banco de processos',
            valor: banco.count ?? 0,
            sub: bancoSemana.count ? `+${num(bancoSemana.count)} na semana` : 'nada novo na semana',
            subTom: bancoSemana.count ? 'bom' : undefined,
            href: '/admin/prospeccao',
            icon: ICONES_REGUA.banco,
          },
          {
            titulo: 'Nas pastas',
            valor: comDono.ativos,
            sub: semDono.qtd > 0 ? `+${num(semDono.qtd)} sem dono` : 'todos com dono',
            subTom: semDono.qtd > 0 ? 'alerta' : undefined,
            href: semDono.qtd > 0 ? '/crm?dono=sem-dono' : '/crm',
            icon: ICONES_REGUA.pastas,
          },
          {
            titulo: 'Em conversa',
            valor: emConversa,
            sub: `${num(comDono.novos)} ${comDono.novos === 1 ? 'novo esperando' : 'novos esperando'}`,
            href: '/crm',
            icon: ICONES_REGUA.conversa,
          },
          {
            titulo: 'Proposta enviada',
            valor: propostas.length,
            sub: reais(valorPropostas),
            href: '/crm',
            icon: ICONES_REGUA.proposta,
          },
          {
            titulo: 'Operações abertas',
            valor: aberto.qtd,
            sub: reais(aberto.valor),
            href: '/operacoes',
            icon: ICONES_REGUA.operacoes,
          },
          {
            titulo: 'Prontas pra pagar',
            valor: pagar.qtd,
            sub: reais(pagar.valor),
            href: '/operacoes?etapa=pagamento',
            icon: ICONES_REGUA.pagar,
          },
        ]}
      />

      <div className="mt-6 grid grid-cols-1 gap-7 lg:grid-cols-12 lg:gap-6">
        <div className="min-w-0 lg:col-span-7">
          <PedeAtencao itens={atencao} rodape={rodape} />
          <OperacoesAndamento linhas={linhasTabela} total={aberto} />
        </div>
        <aside className="min-w-0 space-y-7 lg:col-span-5">
          <EquipeHoje pessoas={equipe} periodo={periodo} />
          <OQueMudou periodo={periodo} placar={placar} eventos={mudancas} hoje={hoje} />
        </aside>
      </div>
    </div>
  );
}

// ───────── UI ─────────

function num(n: number): string {
  return n.toLocaleString('pt-BR');
}

type LucideIcon = React.ComponentType<{ className?: string }>;

function Header({
  primeiroNome,
  perfilLabel,
  cta,
}: {
  primeiroNome: string | null;
  perfilLabel: string;
  cta?: boolean;
}) {
  return (
    <SectionHero
      title={primeiroNome ? `Olá, ${primeiroNome}` : 'Bem-vindo'}
      subtitle={`Painel ${perfilLabel}`}
      tom="inicio"
      action={
        cta ? (
          <Link href="/operacoes/nova" className={classeBotaoTopo('inicio')}>
            <Plus className="size-4" />
            Nova operação
          </Link>
        ) : undefined
      }
    />
  );
}

function SectionOps({
  titulo,
  descricao,
  ops,
  vazio,
  icon: Icon,
  color = 'neutral',
}: {
  titulo: string;
  descricao?: string;
  ops: OpResumo[];
  vazio: string;
  icon: LucideIcon;
  color?: 'emerald' | 'amber' | 'blue' | 'violet' | 'neutral';
}) {
  const headerBg: Record<string, string> = {
    emerald: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-800',
    blue: 'bg-blue-50 text-blue-700',
    violet: 'bg-violet-50 text-violet-700',
    neutral: 'bg-neutral-50 text-neutral-700',
  };
  const borderColor: Record<string, string> = {
    emerald: 'border-l-emerald-500',
    amber: 'border-l-amber-500',
    blue: 'border-l-blue-500',
    violet: 'border-l-violet-500',
    neutral: 'border-l-neutral-400',
  };
  const iconBg: Record<string, string> = {
    emerald: 'bg-emerald-100 text-emerald-700',
    amber: 'bg-amber-100 text-amber-700',
    blue: 'bg-blue-100 text-blue-700',
    violet: 'bg-violet-100 text-violet-700',
    neutral: 'bg-neutral-200 text-neutral-700',
  };

  return (
    <section className="mt-8">
      <div
        className={cn(
          'mb-3 flex items-center gap-3 rounded-lg border-l-4 px-4 py-3',
          headerBg[color],
          borderColor[color],
        )}
      >
        <span className={cn('flex size-8 items-center justify-center rounded-full', iconBg[color])}>
          <Icon className="size-4" />
        </span>
        <div>
          <h2 className="text-sm font-semibold">{titulo}</h2>
          {descricao && <p className="text-xs opacity-80">{descricao}</p>}
        </div>
      </div>
      {ops.length === 0 ? (
        vazio ? (
          <Card className="items-center py-10 text-center">
            <CardContent className="flex flex-col items-center gap-2">
              <div className="flex size-10 items-center justify-center rounded-full bg-neutral-100">
                <Inbox className="size-5 text-neutral-500" />
              </div>
              <p className="text-sm text-neutral-600">{vazio}</p>
            </CardContent>
          </Card>
        ) : null
      ) : (
        <Card>
          <div className="divide-y divide-neutral-100">
            {ops.map((op) => (
              <Link
                key={op.id}
                href={`/operacoes/${op.id}`}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 transition-colors hover:bg-emerald-50/60 sm:flex-nowrap"
              >
                <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                  <div className="font-medium break-all text-neutral-900">{op.numero_processo}</div>
                  <div className="truncate text-xs text-neutral-500">
                    {op.cedente_nome} ·{' '}
                    {TIPOS_ATIVO.find((t) => t.value === op.tipo)?.label ?? op.tipo}
                  </div>
                </div>
                <div className="shrink-0 sm:text-right">
                  <div className="font-medium text-neutral-900">
                    {fmtBRL(Number(op.valor_total))}
                  </div>
                  <div className="text-xs text-neutral-500">{op.dono?.nome ?? '—'}</div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  <Badge className={classesEtapa(op.etapa_atual)}>
                    {labelEtapa(op.etapa_atual)}
                  </Badge>
                  <span className="text-[10px] tracking-wide text-neutral-400 uppercase">
                    {fmtRel(op.updated_at)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </Card>
      )}
    </section>
  );
}
