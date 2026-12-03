import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { juditConfigurada } from '@/lib/judit/client';
import { DetalheTabs, type ValorAtualizado } from './detalhe-tabs';
import { calcularOperacao } from '@/lib/precificacao/calcular-operacao';
import type { Esfera } from '@/lib/precificacao/regimes';
import type { Serie } from '@/lib/indices/series';
import { AcoesEtapa } from './acoes-etapa';
import { PainelProposta } from './painel-proposta';
import {
  avaliarProposta,
  COLUNAS_FATOR_LOA,
  fatorDaLinha,
  sugerirPreco,
  type EsferaFator,
  type LinhaFatorLoa,
} from '@/lib/precificacao/desagio';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { montarTextoProposta } from '@/lib/precificacao/proposta';
import { ToastNovaOperacao } from './toast-auto-hide';
import { ProgressoTimeline } from './progresso-timeline';
import { labelEtapa } from '@/lib/workflow';
import { TIPOS_ATIVO, ESPECIES } from '../nova/schemas';
import { fmtDataBR } from '@/lib/formatters';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type Operacao = {
  id: string;
  numero_processo: string;
  tipo: string;
  esfera: string;
  natureza: string;
  especie: string;
  tribunal: string;
  valor_total: number;
  valor_principal: number | null;
  valor_juros: number | null;
  valor_selic: number | null;
  retencao_honorarios_pct: number;
  percentual_aquisicao: number;
  pss_ativo: boolean;
  pss_pct: number | null;
  pss_valor: number | null;
  atualizar_valores_ate: string | null;
  data_expedicao_oficio: string | null;
  indice_correcao: Serie | null;
  rra_ativo: boolean;
  rra_meses: number | null;
  data_base: string;
  data_autuacao: string | null;
  loa: number | null;
  cedente_nome: string;
  cedente_cpf: string;
  cedente_data_nascimento: string | null;
  cedente_estado_civil: string | null;
  observacoes: string | null;
  preco_aceito: boolean | null;
  preco_proposto: number | null;
  preco_justificativa: string | null;
  preco_proposto_em: string | null;
  fator_loa_id: string | null;
  definidor: { nome: string | null } | null;
  etapa_atual: string;
  created_at: string;
  updated_at: string;
  dono: { nome: string | null } | null;
  broker: { nome: string | null } | null;
  ente_devedor: { nome: string } | null;
  dd_judit_atualizado_em: string | null;
  dd_judit_red_flags: string[] | null;
};

type EtapaHist = {
  id: string;
  etapa: string;
  entrou_em: string;
  saiu_em: string | null;
  observacao: string | null;
  autorizado_por: { nome: string | null } | null;
};

function fmtBRL(v: number): string {
  return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function fmtCPF(cpf: string): string {
  return cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
}

function labelTipo(v: string): string {
  return TIPOS_ATIVO.find((t) => t.value === v)?.label ?? v;
}

function classesEtapa(etapa: string): string {
  if (etapa === 'finalizada')
    return 'border-transparent bg-emerald-100 text-emerald-800 hover:bg-emerald-100';
  if (etapa === 'cancelada') return 'border-transparent bg-red-100 text-red-800 hover:bg-red-100';
  if (etapa === 'pagamento')
    return 'border-transparent bg-blue-100 text-blue-800 hover:bg-blue-100';
  return 'border-transparent bg-neutral-100 text-neutral-800 hover:bg-neutral-100';
}

export default async function OperacaoDetalhePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ nova?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: op, error } = await supabase
    .from('operacoes')
    .select(
      `id, numero_processo, tipo, esfera, natureza, especie, tribunal,
       valor_total, valor_principal, valor_juros, valor_selic,
       retencao_honorarios_pct, percentual_aquisicao,
       pss_ativo, pss_pct, pss_valor, rra_ativo, rra_meses,
       data_base, data_autuacao, data_expedicao_oficio, loa, atualizar_valores_ate, indice_correcao,
       cedente_nome, cedente_cpf, cedente_data_nascimento, cedente_estado_civil,
       observacoes, preco_aceito, preco_proposto, preco_justificativa, preco_proposto_em, fator_loa_id,
       definidor:usuarios!operacoes_preco_proposto_por_fkey(nome),
       etapa_atual, created_at, updated_at,
       dd_judit_atualizado_em, dd_judit_red_flags,
       dono:usuarios!operacoes_dono_id_fkey(nome),
       broker:usuarios!operacoes_broker_id_fkey(nome),
       ente_devedor:entes_devedores(nome)`,
    )
    .eq('id', id)
    .single<Operacao>();

  if (error || !op) notFound();

  // A mesma conta da tela de Precificação (calcularOperacao), resumida aqui
  // como a Lajedo mostra: valor do ofício em cima, valor atualizado embaixo.
  // Roda em paralelo com as consultas abaixo.
  const calculoP = calcularOperacao({ ...op, esfera: (op.esfera || null) as Esfera | null });

  // As 5 queries abaixo são independentes entre si e da checagem de perfil.
  // Em série custavam ~350-600ms de I/O na página mais acessada do app; em
  // paralelo o custo vira o da mais lenta. A busca da operação continua antes
  // (o notFound acima depende dela e a RLS já filtrou o acesso).
  const [
    { data: usuario },
    { data: historico },
    { data: comentarios },
    { data: documentos },
    { data: tarefas },
    { data: usuariosOpt },
  ] = await Promise.all([
    supabase
      .from('usuarios')
      .select('perfil:perfis(slug)')
      .eq('id', user.id)
      .single<{ perfil: { slug: string } | null }>(),
    supabase
      .from('etapas_operacao')
      .select('id, etapa, entrou_em, saiu_em, observacao, autorizado_por:usuarios(nome)')
      .eq('operacao_id', id)
      .order('entrou_em', { ascending: false })
      .returns<EtapaHist[]>(),
    supabase
      .from('comentarios')
      .select('id, texto, etapa, created_at, autor:usuarios(id, nome)')
      .eq('operacao_id', id)
      .order('created_at', { ascending: false })
      .returns<
        {
          id: string;
          texto: string;
          etapa: string | null;
          created_at: string;
          autor: { id: string; nome: string | null } | null;
        }[]
      >(),
    supabase
      .from('documentos')
      .select(
        'id, tipo, nome_original, storage_path, tamanho_bytes, uploaded_at, uploaded_by, uploader:usuarios!documentos_uploaded_by_fkey(nome)',
      )
      .eq('operacao_id', id)
      .order('uploaded_at', { ascending: false })
      .returns<
        {
          id: string;
          tipo: string;
          nome_original: string;
          storage_path: string;
          tamanho_bytes: number | null;
          uploaded_at: string;
          uploaded_by: string | null;
          uploader: { nome: string | null } | null;
        }[]
      >(),
    supabase
      .from('tarefas')
      .select(
        'id, titulo, descricao, destinatario_perfil, destinatario_id, prazo, status, created_at, criado_por:usuarios!tarefas_criado_por_id_fkey(nome), destinatario:usuarios!tarefas_destinatario_id_fkey(nome)',
      )
      .eq('operacao_id', id)
      .order('created_at', { ascending: false })
      .returns<
        {
          id: string;
          titulo: string;
          descricao: string | null;
          destinatario_perfil: string | null;
          destinatario_id: string | null;
          prazo: string | null;
          status: string;
          created_at: string;
          criado_por: { nome: string | null } | null;
          destinatario: { nome: string | null } | null;
        }[]
      >(),
    supabase
      .from('usuarios')
      .select('id, nome')
      .eq('ativo', true)
      .order('nome')
      .returns<{ id: string; nome: string | null }[]>(),
  ]);

  const calculo = await calculoP;
  const linha = (id: string) => calculo.cascata?.linhas.find((l) => l.id === id)?.valor ?? null;
  const valorAtualizado: ValorAtualizado = {
    competencia: calculo.competenciaFinal,
    principal: calculo.principalAtualizado,
    total: calculo.cascata?.brutoAtualizado ?? null,
    honorarios: calculo.cascata ? (linha('honorarios-contratuais') ?? 0) : null,
    ir: linha('ir'),
    pss: linha('pss'),
    liquido: calculo.cascata?.liquidoDisponivel ?? null,
    aviso: calculo.aviso,
    erro:
      calculo.faltaBase.length > 0
        ? `Falta preencher: ${calculo.faltaBase.join(', ')}.`
        : calculo.erroFator,
  };

  const role = usuario?.perfil?.slug ?? '';
  const podeAvancar = ['admin', 'gestao'].includes(role);
  const isAdmin = role === 'admin';

  // Painel da proposta: só nas etapas em que o preço é trabalhado.
  const etapaProposta =
    op.etapa_atual === 'precificacao' || op.etapa_atual === 'aceite' ? op.etapa_atual : null;
  let desagio: Parameters<typeof PainelProposta>[0]['desagio'] | null = null;
  let telefoneLead: string | null = null;
  if (etapaProposta) {
    const { data: linhasFator } = op.loa
      ? await supabase
          .from('fatores_loa')
          .select(COLUNAS_FATOR_LOA)
          .eq('loa_ano', op.loa)
          .returns<LinhaFatorLoa[]>()
      : { data: [] as LinhaFatorLoa[] };
    const fatores = (linhasFator ?? []).map(fatorDaLinha);
    const situacao = avaliarProposta({
      fatores,
      loaAno: op.loa,
      fatorUsadoId: op.fator_loa_id,
      temProposta: op.preco_proposto !== null,
      hojeIso: hojeEmSaoPaulo(),
      esfera: (op.esfera || null) as EsferaFator | null,
    });
    const fatorAtual = 'atual' in situacao ? situacao.atual : null;
    const { data: leadVinculado } = await supabase
      .from('leads')
      .select('telefone')
      .eq('operacao_id', op.id)
      .limit(1)
      .maybeSingle<{ telefone: string | null }>();
    telefoneLead = leadVinculado?.telefone ?? null;
    desagio = {
      situacao,
      sugestao: fatorAtual
        ? sugerirPreco({
            fator: fatorAtual,
            brutoAtualizado: calculo.cascata?.brutoAtualizado ?? null,
            liquido: calculo.cascata?.liquidoDisponivel ?? null,
            percentualAquisicao: op.percentual_aquisicao ?? 100,
            provisorio: calculo.cascata?.provisorio ?? false,
          })
        : null,
    };
  }

  // Texto do "Gerar proposta": só quando há preço e a conta fechou.
  const v = valorAtualizado;
  const pronto = op.preco_proposto !== null && v.total !== null && v.liquido !== null && !v.erro;
  const texto = pronto
    ? montarTextoProposta({
        cedenteNome: op.cedente_nome,
        cedenteCpf: op.cedente_cpf,
        numeroProcesso: op.numero_processo,
        enteDevedor: op.ente_devedor?.nome ?? null,
        loa: op.loa,
        competencia: v.competencia,
        brutoAtualizado: v.total!,
        honorarios: v.honorarios ?? 0,
        pss: v.pss ?? 0,
        ir: v.ir ?? 0,
        liquido: v.liquido!,
        preco: op.preco_proposto!,
        percentualAquisicao: op.percentual_aquisicao ?? 100,
        hojeIso: hojeEmSaoPaulo(),
      })
    : null;

  return (
    <div className="mx-auto max-w-6xl">
      {sp.nova === '1' && <ToastNovaOperacao />}

      <header className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-4xl font-semibold tracking-tight text-neutral-900">
                {op.cedente_nome}
              </h1>
              <Badge className={classesEtapa(op.etapa_atual)}>{labelEtapa(op.etapa_atual)}</Badge>
            </div>
            <p className="mt-1 text-sm text-neutral-600">
              {labelTipo(op.tipo)} · <span className="capitalize">{op.esfera}</span> · {op.tribunal}
            </p>
          </div>
          <div className="text-right">
            <div className="text-xs tracking-wide text-neutral-500 uppercase">Valor total</div>
            <div className="text-2xl font-semibold text-neutral-900">{fmtBRL(op.valor_total)}</div>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 border-t border-neutral-200 pt-4 sm:grid-cols-3">
          <div>
            <div className="text-[10px] font-medium tracking-wide text-neutral-500 uppercase">
              Nº Processo
            </div>
            <div className="mt-0.5 font-mono text-sm font-medium text-neutral-900">
              {op.numero_processo}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium tracking-wide text-neutral-500 uppercase">
              CPF do Cedente
            </div>
            <div className="mt-0.5 font-mono text-sm font-medium text-neutral-900">
              {fmtCPF(op.cedente_cpf)}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium tracking-wide text-neutral-500 uppercase">
              Ente Devedor
            </div>
            <div className="mt-0.5 text-sm font-medium text-neutral-900">
              {op.ente_devedor?.nome ?? '—'}
            </div>
          </div>
        </div>
      </header>

      {etapaProposta && desagio && (
        <div className="mb-4">
          <PainelProposta
            operacaoId={op.id}
            etapa={etapaProposta}
            liquido={calculo.cascata?.liquidoDisponivel ?? null}
            competencia={calculo.competenciaFinal}
            erroConta={valorAtualizado.erro}
            preco={{
              atual: op.preco_proposto,
              justificativa: op.preco_justificativa,
              aceito: op.preco_aceito,
              definidoEm: op.preco_proposto_em,
              definidoPor: op.definidor?.nome ?? null,
            }}
            podeEditar={['admin', 'gestao', 'broker'].includes(role)}
            verTeto={['admin', 'gestao'].includes(role)}
            loa={op.loa}
            desagio={desagio}
            proposta={{
              texto,
              telefone: telefoneLead,
              motivoBloqueio:
                op.preco_proposto === null
                  ? 'Defina o preço acima pra gerar a proposta.'
                  : pronto
                    ? null
                    : 'A conta da operação não fechou; veja a memória de cálculo.',
            }}
          />
        </div>
      )}

      <div className="mb-6">
        <AcoesEtapa
          operacaoId={op.id}
          etapaAtual={op.etapa_atual}
          podeAvancar={podeAvancar}
          precoAceito={op.preco_aceito}
          precoProposto={op.preco_proposto}
        />
      </div>

      {/* Lado a lado só a partir de xl: em lg o menu lateral já ocupa 224px e
          sobravam ~720 pra conteúdo + 320 de coluna — vazava 41px (medido). */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div>
          <DetalheTabs
            operacaoId={op.id}
            tipoAtivo={op.tipo}
            ctxCedente={{
              dataNascimento: op.cedente_data_nascimento,
              estadoCivil: op.cedente_estado_civil,
            }}
            usuarioAtualId={user.id}
            isAdmin={isAdmin}
            comentarios={comentarios ?? []}
            documentos={documentos ?? []}
            tarefas={tarefas ?? []}
            usuariosOpt={usuariosOpt ?? []}
            juditProps={{
              numeroProcesso: op.numero_processo,
              atualizadoEm: op.dd_judit_atualizado_em,
              redFlags: (op.dd_judit_red_flags ?? []) as never,
              juditConfigurada: juditConfigurada(),
            }}
            operacao={{
              valor_total: op.valor_total,
              valor_principal: op.valor_principal,
              valor_juros: op.valor_juros,
              valor_selic: op.valor_selic,
              preco_proposto: op.preco_proposto,
              preco_aceito: op.preco_aceito,
              retencao_honorarios_pct: op.retencao_honorarios_pct,
              percentual_aquisicao: op.percentual_aquisicao,
              pss_ativo: op.pss_ativo,
              pss_pct: op.pss_pct,
              rra_ativo: op.rra_ativo,
              rra_meses: op.rra_meses,
              data_base: op.data_base,
              data_autuacao: op.data_autuacao,
              data_expedicao_oficio: op.data_expedicao_oficio,
              loa: op.loa,
              observacoes: op.observacoes,
            }}
            historico={historico ?? []}
            valorAtualizado={valorAtualizado}
          />
        </div>

        <aside className="space-y-4">
          <ProgressoTimeline etapaAtual={op.etapa_atual} historico={historico ?? []} />

          <SideCard title="Identificação">
            <SideItem label="Tipo" value={labelTipo(op.tipo)} />
            <SideItem label="Esfera" value={<span className="capitalize">{op.esfera}</span>} />
            <SideItem label="Natureza" value={<span className="capitalize">{op.natureza}</span>} />
            <SideItem
              label="Espécie"
              value={ESPECIES.find((e) => e.value === op.especie)?.label ?? op.especie}
            />
          </SideCard>

          <SideCard title="Cedente">
            <SideItem label="Nome" value={op.cedente_nome} />
            <SideItem label="CPF" value={fmtCPF(op.cedente_cpf)} />
          </SideCard>

          <SideCard title="Devedor & tribunal">
            <SideItem label="Ente" value={op.ente_devedor?.nome ?? '—'} />
            <SideItem label="Tribunal" value={op.tribunal} />
          </SideCard>

          <SideCard title="Responsáveis">
            <SideItem label="Dono" value={op.dono?.nome ?? '—'} />
            {op.broker?.nome && op.broker.nome !== op.dono?.nome && (
              <SideItem label="Broker" value={op.broker.nome} />
            )}
          </SideCard>

          <SideCard title="Sistema">
            <SideItem label="Criada em" value={fmtDataBR(op.created_at)} />
            <SideItem label="Atualizada" value={fmtDataBR(op.updated_at)} />
          </SideCard>
        </aside>
      </div>
    </div>
  );
}

function SideCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="text-xs font-medium tracking-wide text-neutral-500 uppercase">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="space-y-2 text-sm">{children}</dl>
      </CardContent>
    </Card>
  );
}

function SideItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="font-medium text-neutral-900">{value}</dd>
    </div>
  );
}
