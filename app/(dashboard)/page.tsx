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
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { labelEtapa } from '@/lib/workflow';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { lerEmLotes, lerTudo } from '@/lib/regras/executar';
import { contar } from '@/lib/crm/pastas';
import { semIdaEVolta } from '@/lib/crm/ida-e-volta';
import { lerLinhasPastas, pastasDaEquipe } from '@/lib/crm/carregar-pastas';
import {
  desdeQuandoEspera,
  diasNoCalendario,
  haQuantosDias,
  montarEquipe,
  resumirEspera,
  type TarefaLida,
} from '@/lib/equipe/medidas';
import {
  caminhoNoPeriodo,
  historicoLimpo,
  operacaoDoCredor,
  operacoesPorProcesso,
  semPropostaRepetida,
  type MudancaCredor,
  type OperacaoLida,
  type PassoComPreco,
} from '@/lib/painel/caminho';
import { operacoesPorEtapa, totalAberto } from '@/lib/painel/painel';
import {
  diasDesde,
  esperandoParecer,
  inicioDoPeriodo,
  lerPeriodo,
  meiaNoiteSP,
  metaDoPeriodo,
  montarAtencao,
  montarMudancas,
  passouDoPrazo,
  quandoCurto,
  reais,
  resumirTrabalho,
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
  type LinhaOpTabela,
} from './_painel/painel-dono';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { KpiTile, SectionHero, classeBotaoTopo } from '@/components/ui/section-hero';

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
  preco_proposto: number | string | null;
  preco_aceito: boolean | null;
  updated_at: string;
  juridico_id: string | null;
  responsavel_atual_id: string | null;
  dono: { nome: string | null } | null;
  responsavel: { nome: string | null } | null;
};

/** Linha de lead_atividades do período, com quem fez. */
type AtividadeDoPeriodo = AtividadeLida & { lead_id: string; autor_id: string | null };

type OpResumo = {
  id: string;
  numero_processo: string;
  cedente_nome: string;
  tipo: string;
  etapa_atual: string;
  valor_total: number;
  preco_aceito: boolean | null;
  updated_at: string;
  /** Desde quando espera a pessoa; sem isso, a lista mostra a última mudança. */
  desde?: string;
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
    return 'border-transparent bg-green-50 text-green-700 hover:bg-green-50';
  if (etapa === 'cancelada') return 'border-transparent bg-red-50 text-red-700 hover:bg-red-50';
  if (etapa === 'pagamento') return 'border-transparent bg-sky-50 text-sky-700 hover:bg-sky-50';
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
    // Só as dele: mostrava as de outro advogado como "aguardando seu parecer".
    const minhas = await lerTudo<
      OpResumo & { juridico_id: string | null; responsavel_atual_id: string | null }
    >('operacoes (parecer)', (de, ate) =>
      supabase
        .from('operacoes')
        .select(
          'id, numero_processo, cedente_nome, tipo, etapa_atual, valor_total, preco_aceito, updated_at, juridico_id, responsavel_atual_id, dono:usuarios!operacoes_dono_id_fkey(nome)',
        )
        .eq('etapa_atual', 'due_diligence_juridica')
        .eq('juridico_id', user.id)
        .order('id')
        .range(de, ate),
    );
    // A que ele devolveu está com o estagiário: não espera parecer.
    const comigo = minhas.filter(esperandoParecer);
    const devolvidas = minhas.length - comigo.length;
    const ids = comigo.map((o) => o.id);
    const [entrouEm, tarefas] = await Promise.all([
      lerEntradas(supabase, ids),
      lerTarefasDeParecer(supabase, ids),
    ]);
    // A que espera há mais tempo primeiro.
    const fila = comigo
      .map((o) => ({ ...o, desde: desdeQuandoEspera(o, entrouEm.get(o.id), tarefas) }))
      .sort((a, b) => Date.parse(a.desde) - Date.parse(b.desde));
    const espera = resumirEspera(
      fila.map((o) => o.desde),
      new Date(),
    );

    return (
      <div>
        <Header primeiroNome={primeiroNome} perfilLabel={usuario?.perfis?.nome ?? 'Jurídico'} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <KpiTile
            label="Esperando seu parecer"
            value={String(espera.qtd)}
            sub={espera.espera ?? undefined}
            subAlerta={espera.atrasada}
            icon={Briefcase}
            tom="violeta"
          />
          <KpiTile
            label="Valor total em análise"
            value={fmtBRL(fila.reduce((a, o) => a + Number(o.valor_total || 0), 0))}
            sub={`${fila.length} ${fila.length === 1 ? 'operação listada' : 'operações listadas'} abaixo`}
            icon={CircleDollarSign}
            tom="verde"
          />
        </div>
        <SectionOps
          titulo="Sua fila de due diligence"
          icon={Briefcase}
          ops={fila}
          vazio="Nenhuma operação esperando seu parecer agora."
        />
        {devolvidas > 0 && (
          <p className="mt-3 text-sm text-neutral-700 tabular-nums">
            Com o estagiário: {devolvidas}
          </p>
        )}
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
          vazio="Nenhuma operação ainda. Use o botão Nova operação, no alto."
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
    opsTodas,
    banco,
    bancoSemana,
    leadsExtras,
    mudancasCredor,
    distribuicoes,
    outrosMovimentos,
    mensagens,
    andaram,
    coletas,
    ultimaColeta,
  ] = await Promise.all([
    lerLinhasPastas(supabase),
    lerTudo<OpLida>('operacoes', (de, ate) =>
      supabase
        .from('operacoes')
        .select(
          'id, numero_processo, cedente_nome, tipo, etapa_atual, valor_total, preco_proposto, preco_aceito, updated_at, juridico_id, responsavel_atual_id, dono:usuarios!operacoes_dono_id_fkey(nome), responsavel:usuarios!operacoes_responsavel_atual_id_fkey(nome)',
        )
        .not('etapa_atual', 'in', '(finalizada,cancelada)')
        .order('id')
        .range(de, ate),
    ),
    // Todas, até as encerradas: diz se o credor do CRM já tem operação.
    lerTudo<OperacaoLida>('operacoes (processos)', (de, ate) =>
      supabase
        .from('operacoes')
        .select('id, numero_processo, cedente_nome, cedente_cpf')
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
      id: string;
      dono_id: string | null;
      nome: string | null;
      cpf_cnpj: string | null;
      operacao_id: string | null;
      numero_processo: string | null;
      status: string;
      valor_processo: number | string | null;
      valor_proposta_indicativa: number | string | null;
      created_at: string;
    }>('leads (valores)', (de, ate) =>
      supabase
        .from('leads')
        .select(
          'id, dono_id, nome, cpf_cnpj, operacao_id, numero_processo, status, valor_processo, valor_proposta_indicativa, created_at',
        )
        .neq('status', 'perdido')
        .or('dono_id.is.null,status.eq.proposta_enviada')
        .order('id')
        .range(de, ate),
    ),
    // Daqui pra baixo é o período, página por página: o banco corta em 1000
    // sem avisar. Se uma leitura falhar, a tela pede para tentar de novo: um
    // "0 compras pagas" que é falha de leitura seria pior do que nada.
    lerTudo<AtividadeDoPeriodo & MudancaCredor>('lead_atividades (etapa)', (de, ate) =>
      supabase
        .from('lead_atividades')
        .select(
          'tipo, de, para, detalhe, created_at, lead_id, autor_id, autor:usuarios(nome), lead:leads(nome, cpf_cnpj, valor_proposta_indicativa, operacao_id, numero_processo)',
        )
        .eq('tipo', 'etapa')
        .gte('created_at', inicio)
        .order('created_at')
        .order('id')
        .range(de, ate),
    ),
    semDerrubar(
      lerTudo<Omit<AtividadeDoPeriodo, 'lead'>>('lead_atividades (distribuição)', (de, ate) =>
        supabase
          .from('lead_atividades')
          .select('tipo, de, para, detalhe, created_at, lead_id, autor_id, autor:usuarios(nome)')
          .eq('tipo', 'recebeu')
          .eq('detalhe', 'distribuido')
          .gte('created_at', inicio)
          .order('created_at')
          .order('id')
          .range(de, ate),
      ),
    ),
    lerTudo<Movimento>('lead_atividades (trabalho)', (de, ate) =>
      supabase
        .from('lead_atividades')
        .select('autor_id, lead_id, tipo, created_at')
        .in('tipo', ['abriu', 'dados'])
        .gte('created_at', inicio)
        .order('created_at')
        .order('id')
        .range(de, ate),
    ),
    lerTudo<Omit<Movimento, 'tipo'>>('whatsapp_mensagens (equipe)', (de, ate) =>
      supabase
        .from('whatsapp_mensagens')
        .select('autor_id, lead_id, created_at')
        .eq('direcao', 'saida')
        .not('autor_id', 'is', null)
        .gte('created_at', inicio)
        .order('created_at')
        .order('id')
        .range(de, ate),
    ),
    lerTudo<{ operacao_id: string }>('etapas_operacao (período)', (de, ate) =>
      supabase
        .from('etapas_operacao')
        .select('operacao_id')
        .gte('entrou_em', inicio)
        .order('id')
        .range(de, ate),
    ),
    semDerrubar(
      lerTudo<ColetaLida>('diario_coletas (período)', (de, ate) =>
        supabase
          .from('diario_coletas')
          .select('terminado_em, novos')
          .eq('status', 'feito')
          .gte('terminado_em', inicio)
          .order('id')
          .range(de, ate),
      ),
    ),
    supabase
      .from('diario_coletas')
      .select('terminado_em')
      .eq('status', 'feito')
      .order('terminado_em', { ascending: false })
      .limit(1)
      .maybeSingle<{ terminado_em: string | null }>(),
  ]);

  // Quando cada operação aberta entrou na etapa em que está (dias na etapa) e,
  // das que estão com o advogado, quando chegaram para ele.
  const comAdvogado = opsAbertas.filter(esperandoParecer);
  const [entrouEm, tarefasParecer, historico] = await Promise.all([
    lerEntradas(
      supabase,
      opsAbertas.map((o) => o.id),
    ),
    lerTarefasDeParecer(
      supabase,
      comAdvogado.map((o) => o.id),
    ),
    // O histórico inteiro das operações que andaram: a etapa anterior diz se
    // ela avançou, voltou ou foi reaberta.
    lerEmLotes<PassoOperacaoLido & PassoComPreco>(
      'etapas_operacao (histórico)',
      [...new Set(andaram.map((a) => a.operacao_id))],
      (lote, de, ate) =>
        supabase
          .from('etapas_operacao')
          .select(
            'operacao_id, etapa, entrou_em, autorizado_por_id, autorizado_por:usuarios(nome), operacao:operacoes(cedente_nome, preco_proposto)',
          )
          .in('operacao_id', lote)
          .order('entrou_em')
          .order('id')
          .range(de, ate),
    ),
  ]);

  const chegouAoAdvogado = new Map(
    comAdvogado.map((o) => [o.id, desdeQuandoEspera(o, entrouEm.get(o.id), tarefasParecer)]),
  );

  const { pastas, pessoas } = await pastasDaEquipe(supabase, linhasCredores, hoje);

  // ── Régua (agora) ──
  const etapasOps = operacoesPorEtapa(opsAbertas);
  const aberto = totalAberto(etapasOps);
  // Pelo preço: é o dinheiro que a RGT vai pagar, o mesmo de "Compras pagas".
  const pagar = opsAbertas.filter((o) => o.etapa_atual === 'pagamento');
  const comDono = contar(
    linhasCredores.filter((l) => l.dono_id),
    hoje,
  );
  const emConversa = linhasCredores.filter(
    (l) => l.status === 'em_contato' || l.status === 'qualificado',
  ).length;
  // Proposta mandada e sem resposta: a da operação e a marcada só no CRM.
  const opsEsperando = opsAbertas.filter(
    (o) => o.etapa_atual === 'aceite' && o.preco_proposto !== null && o.preco_aceito === null,
  );
  const operacaoDoProcesso = operacoesPorProcesso(opsTodas);
  const soNoCrm = leadsExtras.filter(
    (l) => l.status === 'proposta_enviada' && !operacaoDoCredor(l, operacaoDoProcesso),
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
  const ops: OpAberta[] = opsAbertas.map((o) => {
    const chegou = chegouAoAdvogado.get(o.id);
    return {
      id: o.id,
      numero_processo: o.numero_processo,
      cedente_nome: o.cedente_nome,
      etapa_atual: o.etapa_atual,
      valor_total: o.valor_total,
      desde: entrouEm.get(o.id) ?? o.updated_at,
      preco_aceito: o.preco_aceito,
      juridico_id: o.juridico_id,
      responsavel_atual_id: o.responsavel_atual_id,
      com: (o.responsavel ?? o.dono)?.nome ?? null,
      comHa: chegou ? haQuantosDias(diasNoCalendario(chegou, agora)) : null,
    };
  });
  const atencao = montarAtencao(ops, semDono, agora);
  const ultimoRobo = ultimaColeta.data?.terminado_em ?? null;
  const roboAtrasado = !ultimoRobo || diasDesde(ultimoRobo, agora) >= 2;
  // Limpeza visual (22/12/2026): o rodapé do robô só aparece quando ele atrasa.
  // Rodando em dia, não aparece texto.
  const rodape = roboAtrasado
    ? {
        texto: ultimoRobo
          ? `Robô do Diário parado desde ${quandoCurto(ultimoRobo, hoje)}`
          : 'O robô do Diário ainda não rodou',
        alerta: true,
      }
    : null;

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
  // Clique errado e desfeito não conta como movimento.
  // Voltar para Perdido pede motivo: quem tirou de lá e devolveu falou com ele.
  const mudancas = semIdaEVolta(mudancasCredor, (_, volta) => volta.para !== 'perdido');
  const movimentos: Movimento[] = [
    ...mudancas,
    ...outrosMovimentos,
    ...mensagens.map((m) => ({ ...m, tipo: 'mensagem' })),
  ];
  const noPeriodo = resumirTrabalho(movimentos, inicio);
  const deHoje = resumirTrabalho(movimentos, inicioHoje);
  const equipe = montarEquipe({
    pastas,
    pessoas,
    credores: linhasCredores,
    noPeriodo: noPeriodo.porPessoa,
    deHoje: deHoje.porPessoa,
    meta: metaDoPeriodo(periodo, hoje),
    esperando: comAdvogado.map((o) => ({
      juridico_id: o.juridico_id,
      desde: chegouAoAdvogado.get(o.id)!,
    })),
    hoje,
    agora,
  });

  const passos = historicoLimpo(historico);
  const doCrm = semPropostaRepetida(mudancas, passos, operacaoDoProcesso);
  const caminho = caminhoNoPeriodo({ desde: inicio, mudancas: doCrm, historico: passos });
  const eventos = montarMudancas(
    [...doCrm, ...distribuicoes.map((d) => ({ ...d, lead: null }))],
    passos.filter((p) => Date.parse(p.entrou_em) >= Date.parse(inicio)),
    coletas,
  );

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
            tom: 'banco',
          },
          {
            titulo: 'Nas pastas',
            valor: comDono.ativos,
            sub: semDono.qtd > 0 ? `+${num(semDono.qtd)} sem dono` : 'todos com dono',
            subTom: semDono.qtd > 0 ? 'alerta' : undefined,
            href: semDono.qtd > 0 ? '/crm?dono=sem-dono' : '/crm',
            icon: ICONES_REGUA.pastas,
            tom: 'crm',
          },
          {
            titulo: 'Em conversa',
            valor: emConversa,
            sub: `${num(comDono.novos)} ${comDono.novos === 1 ? 'novo esperando' : 'novos esperando'}`,
            href: '/crm',
            icon: ICONES_REGUA.conversa,
            tom: 'crm',
          },
          {
            titulo: 'Esperando o credor',
            // O número é o que o clique abre: as operações, e o credor marcado
            // só no CRM vai no texto (ou vira o número, se não há operação).
            ...(opsEsperando.length || !soNoCrm.length
              ? {
                  valor: opsEsperando.length,
                  sub:
                    reais(soma(opsEsperando.map((o) => o.preco_proposto))) +
                    (soNoCrm.length ? ` · +${num(soNoCrm.length)} no CRM` : ''),
                  href: '/operacoes?etapa=aceite&esperando=credor',
                }
              : {
                  valor: soNoCrm.length,
                  sub: reais(soma(soNoCrm.map((l) => l.valor_proposta_indicativa))),
                  href: '/crm?etapa=proposta_enviada',
                }),
            icon: ICONES_REGUA.proposta,
            tom: 'crm',
          },
          {
            titulo: 'Operações abertas',
            valor: aberto.qtd,
            sub: reais(aberto.valor),
            href: '/operacoes',
            icon: ICONES_REGUA.operacoes,
            tom: 'operacoes',
          },
          {
            titulo: 'Prontas pra pagar',
            valor: pagar.length,
            sub: reais(soma(pagar.map((o) => o.preco_proposto))),
            href: '/operacoes?etapa=pagamento',
            icon: ICONES_REGUA.pagar,
            tom: 'operacoes',
          },
        ]}
      />

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          <PedeAtencao itens={atencao} rodape={rodape} />
          <OperacoesAndamento linhas={linhasTabela} total={aberto} />
        </div>
        <aside className="min-w-0 space-y-8 lg:col-span-5">
          {/* Antes da equipe: com 15 pessoas na lista, o caminho sumia lá embaixo. */}
          <OQueMudou periodo={periodo} caminho={caminho} eventos={eventos} hoje={hoje} />
          <EquipeHoje pessoas={equipe} periodo={periodo} />
        </aside>
      </div>
    </div>
  );
}

// ───────── Leituras ─────────

/** Leitura que só alimenta a linha do tempo: se falhar, a tela segue sem ela. */
function semDerrubar<T>(leitura: Promise<T[]>): Promise<T[]> {
  return leitura.catch((e: unknown) => {
    console.error('[painel]', e);
    return [];
  });
}

/** Quando cada operação entrou na etapa em que está. */
async function lerEntradas(supabase: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const linhas = await lerEmLotes<{ operacao_id: string; entrou_em: string }>(
    'etapas_operacao (atual)',
    ids,
    (lote, de, ate) =>
      supabase
        .from('etapas_operacao')
        .select('operacao_id, entrou_em')
        .in('operacao_id', lote)
        .is('saiu_em', null)
        .order('id')
        .range(de, ate),
  );
  return new Map(linhas.map((e) => [e.operacao_id, e.entrou_em]));
}

/**
 * As tarefas dessas operações que têm destinatário: as de parecer dizem quando
 * a operação chegou para o advogado. Lista vazia não consulta o banco.
 */
function lerTarefasDeParecer(supabase: SupabaseClient, ids: string[]): Promise<TarefaLida[]> {
  return lerEmLotes<TarefaLida>('tarefas (parecer)', ids, (lote, de, ate) =>
    supabase
      .from('tarefas')
      .select('operacao_id, destinatario_id, titulo, created_at')
      .in('operacao_id', lote)
      .not('destinatario_id', 'is', null)
      .order('id')
      .range(de, ate),
  );
}

// ───────── UI ─────────

function num(n: number): string {
  return n.toLocaleString('pt-BR');
}

function soma(valores: readonly (number | string | null)[]): number {
  return valores.reduce<number>((s, v) => s + (Number(v) || 0), 0);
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
}: {
  titulo: string;
  descricao?: string;
  ops: OpResumo[];
  vazio: string;
  icon: LucideIcon;
}) {
  // Limpeza visual (22/12/2026): título simples, sem faixa colorida (as cores
  // emerald/blue/violet de antes nem eram usadas e o globals.css as pintava de
  // cinza). Cor só no selo da etapa, com significado.
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-full bg-neutral-100 text-neutral-700">
          <Icon className="size-4" />
        </span>
        <div>
          <h2 className="text-lg font-semibold text-neutral-950">{titulo}</h2>
          {descricao && <p className="text-sm text-neutral-700">{descricao}</p>}
        </div>
      </div>
      {ops.length === 0 ? (
        vazio ? (
          <Card className="items-center py-10 text-center">
            <CardContent className="flex flex-col items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-full bg-neutral-100">
                <Inbox className="size-5 text-neutral-500" />
              </div>
              <p className="text-sm text-neutral-700">{vazio}</p>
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
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3.5 transition-colors hover:bg-neutral-50 sm:flex-nowrap"
              >
                <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                  <div className="font-medium break-all text-neutral-950">{op.numero_processo}</div>
                  <div className="truncate text-sm text-neutral-600">
                    {op.cedente_nome} ·{' '}
                    {TIPOS_ATIVO.find((t) => t.value === op.tipo)?.label ?? op.tipo}
                  </div>
                </div>
                <div className="shrink-0 sm:text-right">
                  <div className="font-semibold whitespace-nowrap text-neutral-950 tabular-nums">
                    {fmtBRL(Number(op.valor_total))}
                  </div>
                  <div className="text-sm text-neutral-600">{op.dono?.nome ?? '—'}</div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Badge className={classesEtapa(op.etapa_atual)}>
                    {labelEtapa(op.etapa_atual)}
                  </Badge>
                  <span className="text-xs text-neutral-500">
                    {fmtRel(op.desde ?? op.updated_at)}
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
