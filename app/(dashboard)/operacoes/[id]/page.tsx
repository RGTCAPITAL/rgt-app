import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { juditConfigurada } from '@/lib/judit/client';
import { DetalheTabs, type ValorAtualizado } from './detalhe-tabs';
import { calcularOperacao } from '@/lib/precificacao/calcular-operacao';
import type { Esfera } from '@/lib/precificacao/regimes';
import type { Serie } from '@/lib/indices/series';
import Link from 'next/link';
import { Circle, CircleCheck, Clock, FolderOpen, Lock, Pencil } from 'lucide-react';
import { SectionHero, classeBotaoTopo } from '@/components/ui/section-hero';
import { caixaTitulo, devedorCurto } from '@/lib/prospeccao/devedor-curto';
import { PRAZO_ETAPA } from '@/lib/operacoes/filtros-operacoes';
import { BLOCOS, itensDoBloco, situacaoBloco } from '@/lib/documentos/blocos';
import { cn } from '@/lib/utils';
import { LinhaDoTempo } from './linha-do-tempo';
import { AcoesEtapa } from './acoes-etapa';
import { PainelProposta } from './painel-proposta';
import { PainelEtapa, type ParecerView } from './painel-etapa';
import { carregarContextoFluxo } from '@/lib/fluxo/carregar';
import { estaComGestao, fraseAgora } from '@/lib/fluxo/frase-agora';
import { etapaAntesDeCancelar } from '@/lib/fluxo/mudar-etapa';
import { acoesDisponiveis, comAdvogado, comQuem, TAREFA } from '@/lib/fluxo/passagens';
import { montarResumoInvestimento } from '@/lib/fluxo/resumo-investimento';
import { dadosParaPuxar } from '@/lib/certidoes/carregar';
import {
  certidoesParaOCartorio,
  documentosSemPapel,
  novidadesDepoisDe,
  precisaDeGente,
} from '@/lib/certidoes/situacao';
import { semConferencia } from '@/lib/certidoes/conferencia';
import type { ConferirView } from './conferencia-arquivos';
import type { CertidoesView } from './puxar-certidoes';
import { montarRespostaEstagiario, semAutor } from '@/lib/fluxo/resposta-estagiario';
import { montarPendencias, resumirOutros, tarefasDoJuridico } from '@/lib/tarefas/pendencias';
import { desdeQuandoEspera, diasNoCalendario, haQuantosDias } from '@/lib/equipe/medidas';
import { analiseDoBanco } from '@/lib/triagem/para-operacao';
import { CartaoAnaliseBanco } from './cartao-analise-banco';
import { ListaPendencias, PendenciasDosOutros } from './lista-pendencias';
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
import { corrigidoDepoisDoPreco, semRegistros } from '@/lib/operacoes/registro-correcao';
import { ETAPAS_QUE_CORRIGEM } from './corrigir/regras';
import { ReabrirOperacao } from './reabrir-operacao';
import { ToastNovaOperacao } from './toast-auto-hide';
import { labelEtapa } from '@/lib/workflow';
import { TIPOS_ATIVO, ESPECIES, NATUREZAS } from '../nova/schemas';
import { fmtDataBR } from '@/lib/formatters';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

/** A leitura dos autos continua depois da resposta, dentro deste prazo. */
export const maxDuration = 300;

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
  previdencia_orgao: string | null;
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
  cartorio_em: string | null;
  cartorio_nome: string | null;
  cartorio_endereco: string | null;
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

export default async function OperacaoDetalhePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ nova?: string; oficio?: string }>;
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
       pss_ativo, pss_pct, pss_valor, previdencia_orgao, rra_ativo, rra_meses,
       data_base, data_autuacao, data_expedicao_oficio, loa, atualizar_valores_ate, indice_correcao,
       cedente_nome, cedente_cpf, cedente_data_nascimento, cedente_estado_civil,
       observacoes, preco_aceito, preco_proposto, preco_justificativa, preco_proposto_em, fator_loa_id,
       definidor:usuarios!operacoes_preco_proposto_por_fkey(nome),
       etapa_atual, created_at, updated_at,
       cartorio_em, cartorio_nome, cartorio_endereco,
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
    { data: etapas },
    { data: comentarios },
    { data: documentos },
    { data: tarefas },
    { data: usuariosOpt },
    fluxo,
    { data: pareceres },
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
        'id, titulo, descricao, destinatario_perfil, destinatario_id, prazo, status, created_at, criado_por_id, criado_por:usuarios!tarefas_criado_por_id_fkey(nome), destinatario:usuarios!tarefas_destinatario_id_fkey(nome)',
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
          criado_por_id: string | null;
          criado_por: { nome: string | null } | null;
          destinatario: { nome: string | null } | null;
        }[]
      >(),
    supabase
      .from('usuarios')
      .select('id, nome, perfil:perfis(slug)')
      .eq('ativo', true)
      .order('nome')
      .returns<{ id: string; nome: string | null; perfil: { slug: string } | null }[]>(),
    carregarContextoFluxo(supabase, id),
    supabase
      .from('pareceres')
      .select(
        'id, tipo, decisao, texto, created_at, autor:usuarios(nome), documento:documentos(id, nome_original)',
      )
      .eq('operacao_id', id)
      .order('created_at')
      .returns<
        (Omit<ParecerView, 'autor' | 'documento'> & {
          autor: { nome: string | null } | null;
          documento: { id: string; nome_original: string } | null;
        })[]
      >(),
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
    rotuloPrevidencia: calculo.rotuloPrevidencia,
    erro:
      calculo.faltaBase.length > 0
        ? `Falta preencher: ${calculo.faltaBase.join(', ')}.`
        : calculo.erroFator,
  };

  const role = usuario?.perfil?.slug ?? '';
  const ehJuridico = role === 'juridico';
  // O parceiro externo não vê as correções de dados, que trazem o CPF antigo.
  const historico =
    role === 'broker'
      ? etapas?.map((h) => ({ ...h, observacao: semRegistros(h.observacao) }))
      : etapas;
  // O jurídico só abre a operação em que é o advogado (achado 1b de 22/12).
  if (ehJuridico && (!fluxo.ok || fluxo.ctx.juridicoId !== user.id)) notFound();

  // Passagens depois do aceite (lib/fluxo/passagens.ts): com quem está e o
  // que a pessoa logada pode fazer agora.
  const PERFIL_LABEL: Record<string, string> = {
    admin: 'Admin',
    gestao: 'Gestão',
    juridico: 'Jurídico',
    broker: 'Broker',
    comercial: 'Comercial',
  };
  const pessoas = usuariosOpt ?? [];
  const comQuemId = comQuem({
    responsavelId: fluxo.ok ? fluxo.ctx.responsavelId : null,
    donoId: fluxo.ok ? fluxo.ctx.donoId : '',
  });
  const comQuemUser = pessoas.find((u) => u.id === comQuemId);
  const advogadoNome = fluxo.ok
    ? pessoas.find((u) => u.id === fluxo.ctx.juridicoId)?.nome
    : undefined;
  const comGestao = estaComGestao(role, op.etapa_atual);
  const comQuemView = comGestao
    ? { nome: 'Gestão', perfil: '', ehVoce: false }
    : {
        nome: comQuemUser?.nome ?? '—',
        // Nomes de teste já trazem o papel entre parênteses ("Robson (Jurídico)").
        perfil: comQuemUser?.nome?.includes('(')
          ? ''
          : (PERFIL_LABEL[comQuemUser?.perfil?.slug ?? ''] ?? ''),
        ehVoce: comQuemId === user.id,
      };
  const acoesFluxo = fluxo.ok ? acoesDisponiveis(fluxo.ctx) : [];
  const estaComAdvogado = fluxo.ok && comAdvogado(fluxo.ctx);
  const pareceresView: ParecerView[] = (pareceres ?? []).map((x) => ({
    ...x,
    // O parceiro externo não vê a conferência dos arquivos.
    texto: role === 'broker' ? semConferencia(x.texto) : x.texto,
    autor: x.autor?.nome ?? null,
    documento: x.documento ? { id: x.documento.id, nome: x.documento.nome_original } : null,
  }));
  // O fluxo grava o pedido como "<nome do advogado>: <texto>". Na caixa do
  // estagiário só o texto interessa (achado 16 de 22/12).
  const tarefaPedido = (tarefas ?? []).find(
    (t) =>
      t.titulo.startsWith(TAREFA.pedidoDoJuridico) &&
      ['pendente', 'em_andamento'].includes(t.status),
  );
  const pedidoAberto = tarefaPedido
    ? semAutor(tarefaPedido.descricao, tarefaPedido.criado_por?.nome ?? null) || null
    : null;
  // Volta do estagiário ao jurídico (achado 17 de 22/12): o pedido, a resposta
  // e os arquivos que chegaram desde o pedido, na caixa do advogado. Só monta
  // para quem decide o parecer: para os outros a caixa não aparece, então o
  // texto nem vai para o navegador.
  const podeDarParecer = acoesFluxo.some((a) => a.acao === 'aprovar_juridico');
  const respostaEstagiario = podeDarParecer
    ? montarRespostaEstagiario(tarefas ?? [], documentos ?? [], user.id, {
        juridicoId: fluxo.ok ? fluxo.ctx.juridicoId : null,
        // Um "não" só fica para trás quando a operação foi reaberta: não conta.
        ultimoParecerEm: pareceresView.findLast(
          (x) => x.tipo === 'juridico' && x.decisao === 'aprovado',
        )?.created_at,
      })
    : null;
  // O que a IA viu no Banco, para quem dá o parecer. Quem pode ver é conferido lá.
  const analise = fluxo.ok ? await analiseDoBanco(fluxo.ctx, op.numero_processo) : null;
  // Certidões do credor puxadas pela plataforma: o botão na DD fiscal, as
  // respostas no resumo do Renato, e no cartório o que não vale mais no dia
  // marcado ou piorou depois da compra aprovada.
  const certidoes = fluxo.ok ? fluxo.certidoes : null;
  // Os arquivos que só uma pessoa lê: a pergunta antes de enviar para a análise.
  const paraConferir = certidoes?.ok && role !== 'broker' ? certidoes.conferir : [];
  const caminhoDe = new Map((documentos ?? []).map((d) => [d.id, d.storage_path]));
  const conferir: ConferirView[] =
    op.etapa_atual === 'due_diligence_fiscal'
      ? paraConferir.map((c) => ({
          ...c,
          caminhos: c.arquivos.flatMap((a) => caminhoDe.get(a) ?? []),
        }))
      : [];
  let certidoesView: CertidoesView | null = null;
  if (certidoes?.ok && op.etapa_atual === 'due_diligence_fiscal') {
    const dados = await dadosParaPuxar(supabase, id);
    certidoesView = {
      lista: certidoes.certidoes,
      podePuxar: acoesFluxo.some((a) => a.acao === 'puxar_certidoes'),
      uf: dados.uf,
      impede: dados.impede,
      euPedi: certidoes.certidoes.some((c) => c.pedidaPor === user.id),
      semArquivo: fluxo.ok ? fluxo.certidoesSemArquivo : [],
      anexadas: paraConferir,
    };
  }
  // A última análise pode ser um "não" (operação reaberta): aí não há compra aprovada.
  const ultimaAnalise = pareceresView.findLast((x) => x.tipo === 'investimento');
  const compraAprovadaEm = ultimaAnalise?.decisao === 'aprovado' ? ultimaAnalise.created_at : null;
  const depoisDaCompra =
    certidoes?.ok && ['cartorio', 'pagamento'].includes(op.etapa_atual)
      ? {
          compraAprovada: compraAprovadaEm !== null,
          novidades: novidadesDepoisDe(certidoes.certidoes, compraAprovadaEm),
          ...(op.etapa_atual === 'cartorio'
            ? certidoesParaOCartorio(certidoes.certidoes)
            : { puxando: [], refazer: [], esperar: [] }),
        }
      : null;
  // Resumo pronto pra análise de investimento (orçamento, jurídico, fiscal,
  // valores) — o "parecer final juntando tudo" que o Renato pediu em 03/12.
  const resumoInvestimento =
    op.etapa_atual === 'analise_investimento' && fluxo.ok
      ? montarResumoInvestimento({
          cedente: op.cedente_nome,
          numeroProcesso: op.numero_processo,
          tipo: op.tipo,
          enteDevedor: op.ente_devedor?.nome ?? null,
          esfera: op.esfera || null,
          loa: op.loa,
          dataExpedicaoOficio: op.data_expedicao_oficio,
          valorOficio: Number(op.valor_total),
          valorAtualizado: valorAtualizado.total,
          liquido: valorAtualizado.liquido,
          competencia: valorAtualizado.competencia,
          preco: op.preco_proposto,
          precoAceito: op.preco_aceito,
          pareceres: pareceresView.map((x) => ({
            tipo: x.tipo,
            decisao: x.decisao,
            texto: x.texto,
            autor: x.autor,
            data: x.created_at,
          })),
          cedenteCompleto: fluxo.ctx.cedenteCompleto,
          certidoesCompletas: fluxo.ctx.certidoesCompletas,
          certidoes: certidoes?.ok ? certidoes.certidoes : undefined,
          conferir: paraConferir,
          certidoesSemLer: certidoes?.ok === false && !certidoes.semTabela,
          ...(role === 'broker'
            ? {}
            : {
                correcoes: corrigidoDepoisDoPreco(historico ?? [], op.preco_proposto_em),
                foiAoJuridicoEm: historico?.find((h) => h.etapa === 'due_diligence_juridica')
                  ?.entrou_em,
              }),
        })
      : null;

  const mostrarPainelEtapa =
    fluxo.ok &&
    op.etapa_atual !== 'precificacao' &&
    !(op.etapa_atual === 'aceite' && op.preco_aceito !== true) &&
    // No Aceite o jurídico não tem ação: sobraria um cartão só com o título.
    !(op.etapa_atual === 'aceite' && ehJuridico && pareceresView.length === 0) &&
    (!['finalizada', 'cancelada'].includes(op.etapa_atual) || pareceresView.length > 0);
  const podeAvancar = ['admin', 'gestao'].includes(role);
  const isAdmin = role === 'admin';
  // Cancelada por engano: só o admin reabre, na etapa em que ela estava.
  const reabrirEm = isAdmin ? etapaAntesDeCancelar(historico ?? []) : null;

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
        esfera: op.esfera,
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
        rotuloPrevidencia: v.rotuloPrevidencia,
      })
    : null;

  // Topo e linha do tempo (redesign operacao-1): quanto tempo está na etapa,
  // contra o prazo de referência dela.
  const agoraMs = Date.now();
  const entradaAtual = (historico ?? []).find((h) => h.etapa === op.etapa_atual && !h.saiu_em);
  const diasEtapa = Math.max(
    0,
    Math.floor((agoraMs - Date.parse(entradaAtual?.entrou_em ?? op.updated_at)) / 86400000),
  );
  // Com o advogado, conta de quando chegou para ele (envio, resposta ou troca), como
  // no Dashboard. O selo do prazo continua pela etapa.
  const diasComQuem =
    estaComAdvogado && role !== 'broker'
      ? diasNoCalendario(
          desdeQuandoEspera(
            { id, juridico_id: comQuemId, updated_at: op.updated_at },
            entradaAtual?.entrou_em,
            (tarefas ?? []).map((t) => ({ ...t, operacao_id: id })),
          ),
          new Date(agoraMs),
        )
      : diasEtapa;
  const prazoEtapa = PRAZO_ETAPA[op.etapa_atual];
  const terminal = ['finalizada', 'cancelada'].includes(op.etapa_atual);
  const posAceite = !['precificacao', 'aceite'].includes(op.etapa_atual) && !terminal;

  // Pendências: tarefas abertas + blocos de documento que já são cobrados.
  // O que o órgão recusou não tem papel: conta como respondido, igual a Documentos.
  const respostas = certidoes?.ok ? certidoes.certidoes : [];
  const tiposComArquivo = new Set([
    ...(documentos ?? []).map((d) => d.tipo),
    ...documentosSemPapel(respostas),
  ]);
  const ctxDocs = {
    tipoAtivo: op.tipo,
    estadoCivil: op.cedente_estado_civil,
    dataNascimento: op.cedente_data_nascimento,
    hojeIso: hojeEmSaoPaulo(),
  };
  const blocosDocs = BLOCOS.map((b) => ({
    ...b,
    sit: situacaoBloco(itensDoBloco(b.key, ctxDocs), tiposComArquivo),
    aConferir:
      b.key === 'certidoes' &&
      (respostas.some(precisaDeGente) || paraConferir.some((c) => c.avisos.length > 0)),
  }));
  const tarefasAbertas = (tarefas ?? []).filter((t) =>
    ['pendente', 'em_andamento'].includes(t.status),
  );
  const hojeIso = hojeEmSaoPaulo();
  // As minhas primeiro e em destaque, cor pelo prazo, e o aviso "pronta para
  // fechar" na tarefa de documentos com o checklist completo (achado 15).
  const pendencias = montarPendencias({
    tarefas: tarefasAbertas,
    userId: user.id,
    perfil: role,
    hojeIso,
    docs: {
      cedenteCompleto: fluxo.ok && fluxo.ctx.cedenteCompleto,
      certidoesCompletas: fluxo.ok && fluxo.ctx.certidoesCompletas,
    },
  });

  // Para o jurídico, só as dele na lista; as dos outros viram uma linha (achado 13).
  const pendenciasNaLista = ehJuridico ? pendencias.filter((t) => t.minha) : pendencias;
  const dosOutros = ehJuridico
    ? resumirOutros({
        tarefas: tarefasAbertas,
        userId: user.id,
        perfil: role,
        hojeIso,
        perfilPorId: new Map(pessoas.map((u) => [u.id, u.perfil?.slug ?? ''])),
      })
    : [];

  const frase = fraseAgora({
    perfil: role,
    etapa: op.etapa_atual,
    precoAceito: op.preco_aceito,
    ehAdvogado: fluxo.ok && fluxo.ctx.juridicoId === user.id,
    comAdvogado: estaComAdvogado,
    pedidoAberto: !!tarefaPedido,
    respondeu: respostaEstagiario !== null,
    cedenteCompleto: fluxo.ok && fluxo.ctx.cedenteCompleto,
    temPendencia: pendencias.some((t) => t.minha),
  });

  const valorTopo = valorAtualizado.liquido ?? op.valor_total;
  const rotuloValorTopo =
    valorAtualizado.liquido !== null
      ? `Líquido cedível${valorAtualizado.competencia ? ` · ${valorAtualizado.competencia.slice(5, 7)}/${valorAtualizado.competencia.slice(0, 4)}` : ''}`
      : 'Valor do ofício';

  return (
    <div className="mx-auto max-w-6xl">
      {sp.nova === '1' && (
        <ToastNovaOperacao numeroProcesso={op.numero_processo} oficio={sp.oficio} />
      )}

      {/* Topo na cor de Operações: quem é, quanto vale, o processo. */}
      <SectionHero
        tom="operacoes"
        voltarHref="/operacoes"
        kicker={
          <span>
            {labelTipo(op.tipo)} ·{' '}
            {NATUREZAS.find((n) => n.value === op.natureza)?.label ?? op.natureza} ·{' '}
            <span className="capitalize">{op.esfera}</span>
          </span>
        }
        title={caixaTitulo(op.cedente_nome)}
        lado={
          <div className="flex flex-col overflow-hidden rounded-xl border border-white/15 bg-white/10 sm:flex-row">
            <div className="px-5 py-4">
              <div className="text-xs font-medium tracking-wide whitespace-nowrap text-white uppercase">
                {rotuloValorTopo}
              </div>
              <div className="mt-1 text-xl font-semibold whitespace-nowrap tabular-nums">
                {fmtBRL(valorTopo)}
              </div>
            </div>
            <div className="border-t border-white/15 px-5 py-4 sm:border-t-0 sm:border-l">
              <div className="text-xs font-medium tracking-wide whitespace-nowrap text-white uppercase">
                {op.preco_aceito ? 'Preço aceito' : 'Preço proposto'}
              </div>
              <div className="mt-1 text-xl font-semibold whitespace-nowrap tabular-nums">
                {op.preco_proposto !== null ? fmtBRL(op.preco_proposto) : '—'}
              </div>
              {op.preco_proposto !== null && valorAtualizado.liquido ? (
                <div className="text-sm text-white tabular-nums">
                  {((op.preco_proposto / valorAtualizado.liquido) * 100).toLocaleString('pt-BR', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                  % do líquido
                </div>
              ) : null}
            </div>
          </div>
        }
        action={
          <Link href={`/operacoes/${op.id}/documentos`} className={classeBotaoTopo('operacoes')}>
            <FolderOpen className="size-4" />
            Documentos
            <span className="tabular-nums opacity-70">{(documentos ?? []).length}</span>
          </Link>
        }
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-white">
          <span className="font-mono text-sm">{op.numero_processo}</span>
          <span>{devedorCurto(op.ente_devedor?.nome) || '—'}</span>
          <span>{op.tribunal.split(' - ')[0]}</span>
          {op.loa ? (
            <span>
              LOA <strong className="font-semibold text-white">{op.loa}</strong>
            </span>
          ) : null}
        </div>
      </SectionHero>

      <LinhaDoTempo
        etapaAtual={op.etapa_atual}
        historico={historico ?? []}
        precoAceito={op.preco_aceito}
        agoraMs={agoraMs}
      >
        {!terminal && (
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-full bg-neutral-900 text-xs font-semibold text-white">
              {iniciais(comQuemView.nome)}
            </span>
            <div className="leading-tight">
              <div className="text-xs text-neutral-500">Está com</div>
              <div className="mt-0.5 text-sm font-semibold text-neutral-900">
                {comQuemView.ehVoce ? 'Você' : comQuemView.nome}
                {comQuemView.perfil && (
                  <span className="font-normal text-neutral-500"> · {comQuemView.perfil}</span>
                )}
                <span className="font-normal text-neutral-500">
                  {' '}
                  · {haQuantosDias(diasComQuem)}
                </span>
              </div>
            </div>
          </div>
        )}
        {/* A etapa atual já aparece marcada na linha do tempo e no título
            "Agora" logo abaixo: não repete aqui (limpeza visual, 22/12). */}
        {terminal && (
          <div className="text-sm font-medium text-neutral-800">
            {op.etapa_atual === 'finalizada'
              ? 'Operação finalizada e paga.'
              : 'Operação encerrada.'}
          </div>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {prazoEtapa !== undefined && (
            <span
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium',
                diasEtapa > prazoEtapa
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : prazoEtapa - diasEtapa <= 2
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-neutral-200 bg-white text-neutral-700',
              )}
            >
              <Clock className="size-3.5" />
              {diasEtapa > prazoEtapa
                ? `Prazo passou há ${diasEtapa - prazoEtapa} ${diasEtapa - prazoEtapa === 1 ? 'dia' : 'dias'}`
                : prazoEtapa === diasEtapa
                  ? 'Prazo vence hoje'
                  : `Prazo vence em ${prazoEtapa - diasEtapa} ${prazoEtapa - diasEtapa === 1 ? 'dia' : 'dias'}`}
            </span>
          )}
          <AcoesEtapa
            operacaoId={op.id}
            etapaAtual={op.etapa_atual}
            podeAvancar={podeAvancar}
            precoAceito={op.preco_aceito}
            precoProposto={op.preco_proposto}
          />
          {reabrirEm && <ReabrirOperacao operacaoId={op.id} etapa={reabrirEm} />}
        </div>
      </LinhaDoTempo>

      {/* Lado a lado só a partir de xl: em lg o menu lateral já ocupa 224px e
          sobravam ~720 pra conteúdo + 320 de coluna — vazava 41px (medido). */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          {/* O que fazer agora nesta etapa. */}
          <section>
            <div className="mb-3 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
              Agora · {labelEtapa(op.etapa_atual)}
            </div>
            <div className="space-y-4">
              {/* Uma frase curta e escura: o que fazer agora (limpeza visual, 22/12). */}
              {frase && <p className="text-base text-neutral-800">{frase}</p>}
              {/* Regra de negócio: fica sempre visível enquanto o credor não aceitou. */}
              {op.etapa_atual === 'aceite' && op.preco_aceito !== true && !ehJuridico && (
                <p className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
                  <Lock className="size-4 shrink-0" />A due diligence só começa depois do aceite do
                  credor.
                </p>
              )}
              {etapaProposta && desagio && (
                <PainelProposta
                  operacaoId={op.id}
                  etapa={etapaProposta}
                  liquido={calculo.cascata?.liquidoDisponivel ?? null}
                  erroConta={valorAtualizado.erro}
                  preco={{
                    atual: op.preco_proposto,
                    justificativa: op.preco_justificativa,
                    aceito: op.preco_aceito,
                    definidoEm: op.preco_proposto_em,
                    definidoPor: op.definidor?.nome ?? null,
                  }}
                  podeEditar={['admin', 'gestao', 'broker', 'comercial'].includes(role)}
                  verTeto={['admin', 'gestao'].includes(role)}
                  loa={op.loa}
                  desagio={desagio}
                  proposta={{
                    texto,
                    telefone: telefoneLead,
                    // Aparece escrito ao lado do botão: botão apagado sem motivo
                    // à vista deixa a pessoa travada. Com erro na conta, o aviso
                    // amarelo já diz qual.
                    motivoBloqueio:
                      op.preco_proposto === null
                        ? 'Defina o preço acima.'
                        : pronto || valorAtualizado.erro
                          ? null
                          : 'A conta não fechou. Veja a memória de cálculo.',
                  }}
                />
              )}

              {mostrarPainelEtapa && fluxo.ok && (
                <PainelEtapa
                  operacaoId={op.id}
                  etapa={op.etapa_atual}
                  comQuem={comGestao ? { ...comQuemView, nome: 'A gestão' } : comQuemView}
                  comAdvogado={estaComAdvogado}
                  acoes={acoesFluxo}
                  advogados={pessoas
                    .filter((u) => u.perfil?.slug === 'juridico')
                    // Estagiários também têm perfil jurídico; o advogado vem primeiro.
                    .sort(
                      (a, b) =>
                        Number(/estagi/i.test(a.nome ?? '')) - Number(/estagi/i.test(b.nome ?? '')),
                    )
                    .map((u) => ({ id: u.id, nome: u.nome ?? '—' }))}
                  analistas={pessoas
                    .filter((u) => u.perfil?.slug === 'admin')
                    .map((u) => ({ id: u.id, nome: u.nome ?? '—' }))}
                  juridicoAtualId={fluxo.ctx.juridicoId}
                  numeroProcesso={op.numero_processo}
                  pareceres={pareceresView}
                  pedidoAberto={pedidoAberto}
                  respostaEstagiario={respostaEstagiario}
                  analise={podeDarParecer ? analise : null}
                  resumo={resumoInvestimento}
                  cartorio={{
                    em: op.cartorio_em,
                    nome: op.cartorio_nome,
                    endereco: op.cartorio_endereco,
                  }}
                  documentos={{
                    cedenteCompleto: fluxo.ctx.cedenteCompleto,
                    certidoesCompletas: fluxo.ctx.certidoesCompletas,
                    // O parceiro externo segue vendo o que via antes.
                    certidoesFaltando: role === 'broker' ? 0 : fluxo.certidoesFaltando,
                  }}
                  certidoes={certidoesView}
                  conferir={conferir}
                  certidoesDepoisDaCompra={depoisDaCompra}
                />
              )}
              {/* Na vez do parecer ela fica dentro do painel, acima dos autos. */}
              {analise && !podeDarParecer && <CartaoAnaliseBanco a={analise} />}
            </div>
          </section>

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
            tarefas={ehJuridico ? tarefasDoJuridico(tarefas ?? [], user.id) : (tarefas ?? [])}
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
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between text-base font-semibold text-neutral-900">
                Pendências
                <span className="text-sm font-normal text-neutral-500">
                  {pendenciasNaLista.length} {pendenciasNaLista.length === 1 ? 'aberta' : 'abertas'}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {pendenciasNaLista.length > 0 ? (
                <ListaPendencias itens={pendenciasNaLista} />
              ) : ehJuridico ? (
                <p className="text-sm text-neutral-700">Nada para você agora.</p>
              ) : (
                <p className="text-sm text-neutral-500">Nenhuma tarefa aberta</p>
              )}
              <PendenciasDosOutros grupos={dosOutros} />
              <div className="space-y-1 border-t border-neutral-100 pt-3">
                {blocosDocs.map((b) => {
                  // Bloco 1 é da precificação; o 2 a partir do aceite; o 3 da DD Fiscal.
                  const cobrado =
                    b.key === 'processo' ||
                    (b.key === 'cedente' && (posAceite || terminal)) ||
                    (b.key === 'certidoes' &&
                      !['precificacao', 'aceite', 'due_diligence_juridica'].includes(
                        op.etapa_atual,
                      ));
                  // Quem junta documento não é o jurídico: para ele, só a contagem.
                  const falta = cobrado && !b.sit.completo && !ehJuridico;
                  return (
                    <Link
                      key={b.key}
                      href={`/operacoes/${op.id}/documentos`}
                      className="-mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-2 text-sm hover:bg-neutral-50"
                    >
                      <span className="flex items-center gap-2 text-neutral-800">
                        {b.sit.completo && !b.aConferir ? (
                          <CircleCheck className="size-4 text-green-600" />
                        ) : (
                          <Circle
                            className={cn('size-4', falta ? 'text-amber-600' : 'text-neutral-500')}
                          />
                        )}
                        {b.titulo}
                      </span>
                      <span
                        className={cn(
                          'text-sm tabular-nums',
                          b.sit.completo
                            ? 'text-green-700'
                            : falta
                              ? 'font-medium text-amber-700'
                              : 'text-neutral-500',
                        )}
                      >
                        {b.sit.enviados} de {b.sit.total}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base font-semibold text-neutral-900">Dados</CardTitle>
              {podeAvancar && ETAPAS_QUE_CORRIGEM.includes(op.etapa_atual) && (
                <CardAction>
                  <Link
                    href={`/operacoes/${op.id}/corrigir`}
                    className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
                  >
                    <Pencil />
                    Corrigir dados
                  </Link>
                </CardAction>
              )}
            </CardHeader>
            <CardContent>
              <dl className="divide-y divide-neutral-100 text-sm">
                <SideItem
                  label="Processo"
                  value={<span className="font-mono text-sm">{op.numero_processo}</span>}
                />
                <SideItem
                  label="CPF"
                  value={<span className="font-mono text-sm">{fmtCPF(op.cedente_cpf)}</span>}
                />
                <SideItem label="Devedor" value={op.ente_devedor?.nome ?? '—'} />
                <SideItem label="Tribunal" value={op.tribunal.split(' - ')[0]} />
                <SideItem
                  label="Natureza"
                  value={<span className="capitalize">{op.natureza}</span>}
                />
                <SideItem
                  label="Espécie"
                  value={ESPECIES.find((e) => e.value === op.especie)?.label ?? op.especie}
                />
                <SideItem label="Dono" value={op.dono?.nome ?? '—'} />
                {/* Quem é o advogado, mesmo com a operação devolvida ao estagiário. */}
                {advogadoNome && role !== 'broker' && (
                  <SideItem label="Advogado" value={advogadoNome} />
                )}
                {op.broker?.nome && op.broker.nome !== op.dono?.nome && (
                  <SideItem label="Broker" value={op.broker.nome} />
                )}
                <SideItem label="Criada em" value={fmtDataBR(op.created_at)} />
              </dl>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function iniciais(nome: string): string {
  const p = nome
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/);
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? (p[p.length - 1]?.[0] ?? '') : '')).toUpperCase();
}

function SideItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-3">
      <dt className="shrink-0 text-sm text-neutral-500">{label}</dt>
      <dd className="text-right font-medium text-neutral-900">{value}</dd>
    </div>
  );
}
