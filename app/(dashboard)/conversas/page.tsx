import { Fragment } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, ArrowRight, Bot, MessageCircle, UserRound } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { SectionHero, classeBotaoTopo } from '@/components/ui/section-hero';
import { ComoFunciona } from '@/components/ui/como-funciona';
import { fmtTelefone } from '@/lib/formatters';
import { cn } from '@/lib/utils';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { STATUS_LEAD, labelOrigem, labelStatus } from '@/lib/leads';
import { certidoesDaOperacao } from '@/lib/certidoes/carregar';
import { documentosSemPapel } from '@/lib/certidoes/situacao';
import { checklistDaFase } from '@/lib/crm/checklist-fase';
import { caixaTitulo, devedorCurto } from '@/lib/prospeccao/devedor-curto';
import { esperaBroker, estadoJanela } from '@/lib/whatsapp/conversas';
import { iniciais, maisAntigaEsperando, tempoDesde } from '@/lib/whatsapp/filtros-conversas';
import { numeroOficialLigado, whatsappConectado } from '@/lib/whatsapp/cloud-api';
import { buttonVariants } from '@/components/ui/button';
import { IconeWhatsApp } from '@/components/ui/icone-whatsapp';
import { conversasDemo, demoDisponivel } from './demo';
import { ROTULO_DADO, valorDado, type DadosColetados } from '@/lib/whatsapp/robo/schema';
import {
  nomeDaConversa,
  type ConversaLinha,
  type CredorContexto,
  type MensagemLinha,
  type OperacaoAberta,
} from './tipos';
import { Composer } from './composer';
import { AssumirConversa } from './assumir';
import { ConversasAoVivo } from './ao-vivo';
import { AtribuirDono } from './atribuir-dono';
import { ListaConversas } from './lista-conversas';
import { BotaoModelo } from './atalhos-credor';
import { ChecklistEmLinha, type PropsFase } from './checklist-fase';
import { PainelFase, ResumoNegocio } from './painel-fase';
import {
  Linha,
  SecaoDados,
  SecaoRetorno,
  TITULO_SECAO,
  dadosPreenchidos,
  fmtBRL,
} from './pecas-painel';
import { RascunhoDaConversa } from './rascunho';
import { veSoOSeu } from '@/lib/auth/perfis';

type SearchParams = { c?: string; demo?: string };

const FUSO = 'America/Sao_Paulo';

/** Hoje mostra a hora; antes disso, o dia. */
function quando(iso: string, agora: Date): string {
  const d = new Date(iso);
  const dia = (x: Date) => x.toLocaleDateString('pt-BR', { timeZone: FUSO });
  return dia(d) === dia(agora)
    ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO })
    : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: FUSO });
}

async function carregar(
  supabase: Awaited<ReturnType<typeof createClient>>,
  selecionadaId: string | undefined,
) {
  // RLS decide o que aparece: broker vê só conversas de leads dele; admin e
  // gestão veem todas, inclusive as sem lead (número desconhecido escrevendo).
  const { data: brutas } = await supabase
    .from('whatsapp_conversas')
    .select(
      `id, telefone, nome_perfil, janela_expira_em, bot_pausado, pausado_motivo, status, updated_at, dados_coletados,
       lead:leads(id, nome, dono_id, status, numero_processo, dono:usuarios!leads_dono_id_fkey(nome))`,
    )
    .order('updated_at', { ascending: false })
    .limit(200)
    .returns<(Omit<ConversaLinha, 'ultima' | 'ultima_em' | 'optout'> & { updated_at: string })[]>();

  const ids = (brutas ?? []).map((c) => c.id);
  const telefones = [...new Set((brutas ?? []).map((c) => c.telefone))];
  const ultimas = new Map<string, MensagemLinha>();
  const saiu = new Set<string>();
  if (ids.length) {
    const [{ data }, { data: optouts }] = await Promise.all([
      supabase
        .from('whatsapp_mensagens')
        .select('id, conversa_id, autor, conteudo, tipo, created_at')
        .in('conversa_id', ids)
        .order('created_at', { ascending: false })
        .limit(1000)
        .returns<(MensagemLinha & { conversa_id: string })[]>(),
      // Quem pediu pra sair: selo na lista e filtro "Pediu para sair".
      supabase
        .from('whatsapp_optout')
        .select('telefone')
        .in('telefone', telefones)
        .returns<{ telefone: string }[]>(),
    ]);
    for (const m of data ?? []) if (!ultimas.has(m.conversa_id)) ultimas.set(m.conversa_id, m);
    for (const o of optouts ?? []) saiu.add(o.telefone);
  }

  const conversas: ConversaLinha[] = (brutas ?? []).map(({ updated_at, ...c }) => {
    const u = ultimas.get(c.id);
    return {
      ...c,
      optout: saiu.has(c.telefone),
      ultima_em: u?.created_at ?? updated_at,
      ultima: u ? { autor: u.autor, conteudo: u.conteudo, tipo: u.tipo } : null,
    };
  });

  let mensagens: MensagemLinha[] = [];
  let credor: CredorContexto | null = null;
  const selecionada = conversas.find((c) => c.id === selecionadaId);
  if (selecionada) {
    const [{ data: msgs }, contexto] = await Promise.all([
      supabase
        .from('whatsapp_mensagens')
        .select(
          `id, direcao, autor, conteudo, tipo, template_nome, status_entrega, created_at,
           autor_usuario:usuarios!whatsapp_mensagens_autor_id_fkey(nome)`,
        )
        .eq('conversa_id', selecionada.id)
        .order('created_at', { ascending: true })
        .limit(500)
        .returns<MensagemLinha[]>(),
      selecionada.lead ? carregarCredor(supabase, selecionada.lead.id) : Promise.resolve(null),
    ]);
    mensagens = msgs ?? [];
    credor = contexto;
  }

  return { conversas, mensagens, credor };
}

/** Painel da direita: etapa, retorno e processo do credor da conversa aberta. */
async function carregarCredor(
  supabase: Awaited<ReturnType<typeof createClient>>,
  leadId: string,
): Promise<CredorContexto | null> {
  type Linha = Omit<CredorContexto, 'retornos' | 'processo' | 'operacao'> & {
    operacao:
      | (Omit<OperacaoAberta, 'documentos' | 'certidoesSemPapel' | 'tarefasAbertas'> & {
          documentos: { tipo: string }[] | null;
          tarefas: { titulo: string; status: string }[] | null;
        })
      | null;
    retornos:
      | {
          id: string;
          titulo: string;
          prazo: string | null;
          status: string;
          criado_por_id: string | null;
        }[]
      | null;
    processo: CredorContexto['processo'][] | null;
  };
  const { data } = await supabase
    .from('leads')
    .select(
      `id, nome, status, status_desde, origem, numero_processo, ente_devedor, valor_processo,
       valor_proposta_indicativa, operacao_id,
       retornos:tarefas(id, titulo, prazo, status, criado_por_id),
       processo:prospeccao_precatorios(tribunal, natureza_credito, vencimento_ano),
       operacao:operacoes!leads_operacao_id_fkey(
         id, etapa_atual, tipo, preco_proposto, preco_aceito, juridico_id, responsavel_atual_id,
         cartorio_em, cedente_estado_civil, cedente_data_nascimento, valor_total, numero_processo,
         tribunal, ente_devedor:entes_devedores(nome),
         documentos(tipo), tarefas(titulo, status))`,
    )
    .eq('id', leadId)
    .maybeSingle<Linha>();
  if (!data) return null;
  // Só os em aberto. O que alguém agendou vem antes da tarefa de regra
  // (mesmo critério do cartão do CRM), depois o prazo mais perto.
  const retornos = (data.retornos ?? [])
    .filter((r) => r.status === 'pendente' || r.status === 'em_andamento')
    .sort(
      (a, b) =>
        Number(b.criado_por_id !== null) - Number(a.criado_por_id !== null) ||
        (a.prazo ?? '9999').localeCompare(b.prazo ?? '9999'),
    )
    .map(({ id, titulo, prazo }) => ({ id, titulo, prazo }));
  return {
    ...data,
    retornos,
    processo: data.processo?.[0] ?? null,
    operacao: data.operacao && {
      ...data.operacao,
      documentos: (data.operacao.documentos ?? []).map((d) => d.tipo),
      certidoesSemPapel: await certidoesSemPapel(supabase, data.operacao),
      tarefasAbertas: (data.operacao.tarefas ?? [])
        .filter((t) => t.status === 'pendente' || t.status === 'em_andamento')
        .map((t) => t.titulo),
    },
  };
}

/** Só interessa na fase das certidões; nas outras nem consulta. */
async function certidoesSemPapel(
  supabase: Awaited<ReturnType<typeof createClient>>,
  op: { id: string; etapa_atual: string },
): Promise<string[]> {
  if (op.etapa_atual !== 'due_diligence_fiscal') return [];
  const lidas = await certidoesDaOperacao(supabase, op.id);
  return lidas.ok ? documentosSemPapel(lidas.certidoes) : [];
}

export default async function ConversasPage({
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

  const { data: meuPerfil } = await supabase
    .from('usuarios')
    .select('perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ perfil: { slug: string } | null }>();
  const role = meuPerfil?.perfil?.slug;
  if (!role || !['admin', 'gestao', 'broker', 'comercial'].includes(role)) redirect('/');

  const demo = demoDisponivel(sp.demo);
  const conectado = whatsappConectado();
  const agora = new Date();

  let conversas: ConversaLinha[];
  let mensagens: MensagemLinha[];
  let credor: CredorContexto | null = null;
  // No exemplo, "Minhas" é do broker de exemplo.
  let meuId: string | null = user.id;
  if (demo) {
    const d = conversasDemo(agora.getTime());
    conversas = d.conversas;
    mensagens = (sp.c && d.mensagens[sp.c]) || [];
    credor = (sp.c && d.credores[sp.c]) || null;
    meuId = 'demo-broker';
  } else {
    ({ conversas, mensagens, credor } = await carregar(supabase, sp.c));
  }

  const selecionada = conversas.find((c) => c.id === sp.c) ?? null;
  const esperando = conversas.filter(esperaBroker);
  const comRobo = conversas.filter((c) => !c.bot_pausado && c.status !== 'encerrada').length;
  const antiga = maisAntigaEsperando(conversas);
  const verTodas = !veSoOSeu(role);

  // Quem pode receber conversa: os mesmos donos que o CRM oferece.
  let donos: { id: string; nome: string | null }[] = [];
  if (verTodas) {
    if (demo) donos = [{ id: 'demo-broker', nome: 'Broker de exemplo' }];
    else {
      const { data } = await supabase
        .from('usuarios')
        .select('id, nome')
        .eq('ativo', true)
        .order('nome')
        .returns<{ id: string; nome: string | null }[]>();
      donos = data ?? [];
    }
  }

  // O parceiro externo continua com a página de sempre.
  const daEquipe = role !== 'broker';
  const checklist =
    selecionada?.lead && credor && daEquipe
      ? checklistDaFase({
          leadId: credor.id,
          nome: credor.nome,
          status: credor.status,
          escrevemos: mensagens.some((m) => m.direcao === 'saida'),
          respondeu: mensagens.some((m) => m.direcao === 'entrada'),
          dados: selecionada.dados_coletados,
          operacao: credor.operacao,
          hojeIso: hojeEmSaoPaulo(agora),
        })
      : null;
  const motivo = selecionada && motivoBloqueio(selecionada, conectado, demo, agora);
  const fase: PropsFase | null =
    selecionada && checklist
      ? {
          checklist,
          conversaId: selecionada.id,
          roboAtendendo: !selecionada.bot_pausado && selecionada.status !== 'encerrada',
          podeEscrever: motivo === null,
          demo,
        }
      : null;

  // Até 8 palavras (limpeza visual, 22/12): quanto espera a mais antiga já
  // aparece no selo de cada conversa da lista e no botão do topo.
  const subtitulo = esperando.length
    ? [
        `${esperando.length} ${esperando.length === 1 ? 'pessoa esperando' : 'pessoas esperando'} resposta`,
        comRobo > 0 && `robô atendendo ${comRobo}`,
      ]
        .filter(Boolean)
        .join(' · ')
    : conversas.length
      ? `Ninguém esperando resposta${comRobo ? ` · robô atendendo ${comRobo}` : ''}`
      : 'Conversas do WhatsApp da RGT';

  return (
    <div>
      {/* Exemplo não está no banco: não há o que escutar. */}
      {!demo && <ConversasAoVivo />}
      {/* Com uma conversa aberta no celular, cabeçalho e avisos somem: a
          conversa precisa da tela. Sem isso sobravam ~250px pras mensagens. */}
      <div className={cn(selecionada && 'hidden md:block')}>
        <SectionHero
          title="Conversas"
          subtitle={subtitulo}
          tom="conversas"
          action={
            antiga && antiga.id !== selecionada?.id ? (
              <Link
                href={`/conversas?c=${antiga.id}${demo ? '&demo=1' : ''}`}
                className={classeBotaoTopo('conversas')}
              >
                Responder a mais antiga
                <span className="font-normal tabular-nums">
                  · {tempoDesde(antiga.ultima_em, agora.getTime())}
                </span>
                <ArrowRight className="size-4" />
              </Link>
            ) : undefined
          }
        />

        {demo ? (
          <p className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-medium text-sky-800">
            Conversas de exemplo: nada aqui é real e o envio está desligado.
          </p>
        ) : (
          !conectado && (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
              O número da RGT ainda não está conectado ao WhatsApp.
            </p>
          )
        )}
      </div>

      <div
        className={cn(
          'grid min-h-[28rem] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm md:h-[calc(100dvh-20rem)]',
          // Equipe: lista mais estreita, conversa e fases com mais lugar (Mateo, 29/12/2026).
          daEquipe
            ? 'md:grid-cols-[17rem_minmax(0,1fr)] xl:-mb-4 xl:h-[calc(100dvh-18.3rem)] xl:grid-cols-[17rem_minmax(0,1fr)_20rem] min-[85rem]:grid-cols-[17rem_minmax(0,1fr)_21rem]'
            : 'md:grid-cols-[21rem_minmax(0,1fr)] xl:grid-cols-[22rem_minmax(0,1fr)_18rem]',
          selecionada ? 'h-[calc(100dvh-6rem)]' : 'h-[calc(100dvh-20rem)]',
        )}
      >
        {/* Lista. No celular some quando uma conversa está aberta. */}
        <div
          className={cn(
            'min-h-0 border-neutral-200 md:flex md:flex-col md:border-r',
            selecionada ? 'hidden' : 'flex flex-col',
          )}
        >
          <ListaConversas
            conversas={conversas}
            meuId={meuId}
            verTodas={verTodas}
            donos={donos}
            agoraMs={agora.getTime()}
            selecionadaId={selecionada?.id ?? null}
            demo={demo}
            estreita={daEquipe}
          />
        </div>

        {selecionada ? (
          <RascunhoDaConversa key={selecionada.id} podeEscrever={motivo === null}>
            <Conversa
              c={selecionada}
              mensagens={mensagens}
              motivo={motivo}
              fase={fase}
              credor={credor}
              mandaModelo={role === 'broker' || numeroOficialLigado()}
              demo={demo}
              donos={verTodas ? donos : null}
              agora={agora}
            />
            {fase && credor ? (
              <PainelFase
                {...fase}
                c={selecionada}
                credor={credor}
                donos={verTodas ? donos : null}
                hoje={hojeEmSaoPaulo(agora)}
              />
            ) : (
              <PainelCredor
                c={selecionada}
                credor={credor}
                donos={verTodas ? donos : null}
                meuId={meuId}
                demo={demo}
                agora={agora}
              />
            )}
          </RascunhoDaConversa>
        ) : (
          <SemConversaAberta temConversas={conversas.length > 0} />
        )}
      </div>
    </div>
  );
}

function SemConversaAberta({ temConversas }: { temConversas: boolean }) {
  return (
    <div className="hidden flex-col items-center justify-center gap-4 bg-[#fbfbfa] px-8 text-center md:flex xl:col-span-2">
      <span className="grid size-12 place-items-center rounded-full bg-white ring-1 ring-neutral-200">
        <MessageCircle className="size-5 text-neutral-400" />
      </span>
      {temConversas ? (
        <p className="text-base text-neutral-700">Escolha uma conversa na lista.</p>
      ) : (
        <>
          <p className="text-base font-medium text-neutral-900">Nenhuma conversa ainda</p>
          <ComoFunciona
            titulo="Como as conversas chegam"
            className="text-left"
            topicos={[
              {
                titulo: '1. O CRM manda o modelo',
                texto: 'Pelo CRM, alguém manda o modelo aprovado ao credor pelo número da RGT.',
              },
              {
                titulo: '2. O robô faz a triagem',
                texto: 'Quando a pessoa responde, o robô faz a triagem e confirma os dados.',
              },
              {
                titulo: '3. A equipe assume',
                texto:
                  'Na hora de falar de valor, o robô passa a conversa pra equipe, e ela aparece em “Esperando a gente”.',
              },
            ]}
          />
        </>
      )}
    </div>
  );
}

type MotivoBloqueio = 'demo' | 'optout' | 'encerrada' | 'janela' | 'desconectado';

const TEXTO_BLOQUEIO: Record<MotivoBloqueio, string> = {
  demo: 'Modo exemplo: o envio está desligado.',
  optout: 'Esta pessoa pediu pra não receber mais mensagens.',
  encerrada: 'Conversa encerrada.',
  janela: 'A janela de 24 h fechou. Só dá pra mandar um modelo aprovado.',
  desconectado: 'O número da RGT ainda não está conectado ao WhatsApp.',
};

/**
 * Por que não dá para escrever agora. A primeira recusa que valer é a que a
 * caixa de texto mostra. Mesma ordem da action, que confere tudo de novo.
 */
function motivoBloqueio(
  c: ConversaLinha,
  conectado: boolean,
  demo: boolean,
  agora: Date,
): MotivoBloqueio | null {
  if (demo) return 'demo';
  if (c.optout) return 'optout';
  if (c.status === 'encerrada') return 'encerrada';
  if (!estadoJanela(c.janela_expira_em, agora).aberta) return 'janela';
  return conectado ? null : 'desconectado';
}

function Conversa({
  c,
  mensagens,
  motivo,
  fase,
  credor,
  mandaModelo,
  demo,
  agora,
  donos,
}: {
  c: ConversaLinha;
  mensagens: MensagemLinha[];
  motivo: MotivoBloqueio | null;
  /** Nula para o parceiro externo e para quem está fora do CRM. */
  fase: PropsFase | null;
  credor: CredorContexto | null;
  /** O número da RGT já é o oficial? Se não, o modelo não chega no credor. */
  mandaModelo: boolean;
  demo: boolean;
  agora: Date;
  /** Lista de donos possíveis. Null: quem vê não pode distribuir (broker). */
  donos: { id: string; nome: string | null }[] | null;
}) {
  const janela = estadoJanela(c.janela_expira_em, agora);
  const nome = nomeDaConversa(c);

  const estado =
    c.status === 'encerrada'
      ? 'conversa encerrada'
      : c.bot_pausado || c.status === 'aguardando_humano'
        ? fase
          ? 'robô parado'
          : 'equipe no comando, robô parado'
        : 'robô atendendo';

  return (
    <section className="flex min-h-0 min-w-0 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href={`/conversas${demo ? '?demo=1' : ''}`}
            className="text-neutral-500 hover:text-neutral-800 md:hidden"
            aria-label="Voltar pra lista"
          >
            <ArrowLeft className="size-5" />
          </Link>
          <span
            className={cn(
              'grid size-10 shrink-0 place-items-center rounded-full bg-neutral-900 text-sm font-semibold text-white',
              // Coluna do meio apertada: some o círculo para o "Abrir no CRM" caber na linha.
              fase && 'xl:max-[85rem]:hidden',
            )}
            aria-hidden
          >
            {iniciais(nome)}
          </span>
          <div className="min-w-0 space-y-0.5">
            <p className="truncate text-base font-semibold text-neutral-900">
              {nome ?? fmtTelefone(c.telefone)}
            </p>
            <p className="truncate text-sm text-neutral-500 tabular-nums">
              {fmtTelefone(c.telefone)} · <span className="text-neutral-700">{estado}</span>
            </p>
            {/* No painel da direita (xl) o dono já aparece; abaixo disso fica aqui. */}
            {donos && c.lead && (
              <div className="mt-1 xl:hidden">
                <AtribuirDono
                  leadId={c.lead.id}
                  donoId={c.lead.dono_id}
                  donos={donos}
                  desligado={demo}
                />
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {fase && c.lead && (
            <Link
              href={demo ? '#' : `/crm?lead=${c.lead.id}`}
              className="hidden h-8 items-center text-sm font-medium text-sky-700 hover:text-sky-800 hover:underline md:inline-flex"
            >
              Abrir no CRM
            </Link>
          )}
          {!c.bot_pausado && c.status !== 'encerrada' && (
            <AssumirConversa conversaId={c.id} desligado={demo} />
          )}
        </div>
      </header>

      {c.bot_pausado && c.pausado_motivo && (
        <p className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <span className="font-semibold">Robô parado:</span> {c.pausado_motivo}
        </p>
      )}

      {fase && credor && <ChecklistEmLinha {...fase} resumo={<ResumoNegocio credor={credor} />} />}

      {/* No xl isso vai pro painel do credor. Na fase Qualificar as respostas já estão nela. */}
      {c.dados_coletados && !(fase && credor && !credor.operacao) && (
        <div className="xl:hidden">
          <DadosConfirmados dados={c.dados_coletados} />
        </div>
      )}

      {/* column-reverse: a rolagem já começa no fim, sem JavaScript. */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto bg-[#fbfbfa] px-5 py-5">
        <ol className="flex flex-col gap-4">
          {mensagens.length === 0 && (
            <li className="py-8 text-center text-sm text-neutral-500">Sem mensagens ainda.</li>
          )}
          {mensagens.map((m, i) => {
            const dia = diaDe(m.created_at);
            const novoDia = i === 0 || diaDe(mensagens[i - 1].created_at) !== dia;
            return (
              <Fragment key={m.id}>
                {novoDia && <SeparadorDia iso={m.created_at} agora={agora} />}
                <Balao m={m} agora={agora} />
              </Fragment>
            );
          })}
        </ol>
      </div>

      <div className="shrink-0 border-t border-neutral-200 bg-white">
        {janela.aberta && motivo === null && (
          <p
            className={cn(
              'flex items-center gap-2 px-4 pt-3 text-sm',
              janela.fechandoLogo ? 'font-medium text-amber-800' : 'text-neutral-600',
            )}
          >
            <span
              className={cn(
                'size-2 rounded-full',
                janela.fechandoLogo ? 'bg-amber-500' : 'bg-green-600',
              )}
            />
            Janela de 24 h aberta · {janela.rotulo}
          </p>
        )}
        {motivo === 'janela' ? (
          <JanelaFechada c={c} mandaModelo={mandaModelo} />
        ) : (
          <Composer conversaId={c.id} bloqueio={motivo ? TEXTO_BLOQUEIO[motivo] : null} />
        )}
      </div>
    </section>
  );
}

/**
 * A regra da Meta no lugar da caixa de texto: sem isso o broker vê "fechada"
 * e não sabe o que fazer. Na tela fica o que fazer; o porquê abre no clique
 * (limpeza visual, 22/12). Com credor no CRM, o modelo sai daqui mesmo (o
 * mesmo diálogo do CRM).
 */
function JanelaFechada({ c, mandaModelo }: { c: ConversaLinha; mandaModelo: boolean }) {
  const nunca = !c.janela_expira_em;
  return (
    <div className="flex flex-wrap items-start gap-4 px-4 py-4">
      <div className="min-w-0 flex-1 space-y-1 text-sm">
        <p className="font-semibold text-neutral-900">
          {nunca ? 'A pessoa ainda não respondeu' : 'A janela de 24 h fechou'}
        </p>
        <p className="text-neutral-700">
          {mandaModelo ? 'Só dá pra mandar um modelo aprovado.' : 'Continue pelo seu WhatsApp.'}
        </p>
        <ComoFunciona titulo="Por quê?" className="pt-1">
          O WhatsApp só deixa a empresa escrever à vontade até 24 h depois da última mensagem da
          pessoa. Fora disso, só um modelo aprovado pela Meta. Quando ela responder, a janela abre
          de novo.
        </ComoFunciona>
      </div>
      {mandaModelo && c.lead && <BotaoModelo lead={{ id: c.lead.id, nome: c.lead.nome }} />}
      {!mandaModelo && (
        <a
          // O telefone da conversa já vem da Meta com o código do país.
          href={`https://wa.me/${c.telefone}`}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          <IconeWhatsApp className="size-3.5 text-[#25D366]" />
          Abrir no meu WhatsApp
        </a>
      )}
    </div>
  );
}

const diaDe = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: FUSO });

function SeparadorDia({ iso, agora }: { iso: string; agora: Date }) {
  const ontem = new Date(agora.getTime() - 24 * 3600_000);
  const d = diaDe(iso);
  const rotulo =
    d === diaDe(agora.toISOString())
      ? 'Hoje'
      : d === diaDe(ontem.toISOString())
        ? 'Ontem'
        : new Date(iso).toLocaleDateString('pt-BR', {
            day: 'numeric',
            month: 'long',
            timeZone: FUSO,
          });
  return (
    <li className="flex items-center gap-3 text-xs font-medium text-neutral-500" aria-hidden>
      <span className="h-px flex-1 bg-neutral-200" />
      {rotulo}
      <span className="h-px flex-1 bg-neutral-200" />
    </li>
  );
}

const STATUS_ENTREGA: Record<string, string> = {
  enviando: 'enviando…',
  enviada: 'enviada',
  entregue: 'entregue',
  lida: 'lida',
  falhou: 'não foi enviada',
};

/** Cor com significado: verde lida, vermelho não foi; o resto fica neutro. */
const COR_ENTREGA: Record<string, string> = {
  lida: 'font-medium text-green-700',
  falhou: 'font-medium text-red-700',
};

function Balao({ m, agora }: { m: MensagemLinha; agora: Date }) {
  const daRgt = m.direcao === 'saida';
  return (
    <li className={cn('flex flex-col gap-1', daRgt ? 'items-end' : 'items-start')}>
      {daRgt && (
        <span className="flex items-center gap-1 text-xs text-neutral-500">
          {m.autor === 'bot' ? (
            <>
              <Bot className="size-3.5" /> Robô
            </>
          ) : (
            <>
              <UserRound className="size-3.5" /> {m.autor_usuario?.nome ?? 'Equipe RGT'}
            </>
          )}
          {m.template_nome && <span>· modelo aprovado</span>}
        </span>
      )}
      <div
        className={cn(
          'max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap sm:max-w-[70%]',
          !daRgt && 'rounded-bl-md bg-white text-neutral-900 ring-1 ring-neutral-200',
          m.autor === 'bot' && 'rounded-br-md bg-neutral-100 text-neutral-800',
          m.autor === 'humano' && 'rounded-br-md bg-neutral-900 text-white',
        )}
      >
        {m.conteudo ?? <em className="opacity-70">[{m.tipo}]</em>}
      </div>
      <span className="text-xs text-neutral-500 tabular-nums">
        {quando(m.created_at, agora)}
        {daRgt && m.status_entrega && (
          <span className={COR_ENTREGA[m.status_entrega]}>
            {' · '}
            {STATUS_ENTREGA[m.status_entrega] ?? m.status_entrega}
          </span>
        )}
      </span>
    </li>
  );
}

/** O que a pessoa já confirmou ao robô. O broker lê antes de responder. */
function DadosConfirmados({ dados }: { dados: DadosColetados }) {
  const preenchidos = dadosPreenchidos(dados);
  if (!preenchidos.length) return null;
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-1.5 border-b border-neutral-200 bg-white px-4 py-3 text-sm">
      <dt className="sr-only">Confirmado ao robô</dt>
      {preenchidos.map((k) => (
        <div key={k} className="flex gap-1">
          <dt className="text-neutral-500">{ROTULO_DADO[k]}:</dt>
          <dd className="font-medium text-neutral-900">{valorDado(dados[k])}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---------------------------------------------------------------------------
// Painel do credor (coluna da direita, só no xl)
// ---------------------------------------------------------------------------

/** Etapas abertas, em ordem, pra barrinha de progresso (Perdido fica fora). */
const ETAPAS_FUNIL = STATUS_LEAD.filter((s) => s.value !== 'perdido');

/** Valor em reais: rótulo em cima e o valor inteiro embaixo, com centavos. */
function LinhaValor({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div>
      <dt className="text-neutral-500">{rotulo}</dt>
      <dd className="text-base font-semibold whitespace-nowrap text-neutral-900 tabular-nums">
        {fmtBRL(valor)}
      </dd>
    </div>
  );
}

function PainelCredor({
  c,
  credor,
  donos,
  meuId,
  demo,
  agora,
}: {
  c: ConversaLinha;
  credor: CredorContexto | null;
  donos: { id: string; nome: string | null }[] | null;
  meuId: string | null;
  demo: boolean;
  agora: Date;
}) {
  const classe = 'hidden min-h-0 overflow-y-auto border-l border-neutral-200 text-sm xl:block';

  if (!c.lead) {
    return (
      <aside className={classe}>
        <div className="space-y-3 border-b border-neutral-100 p-5">
          <p className={TITULO_SECAO}>Fora do CRM</p>
          <p className="text-neutral-700">Cadastre no CRM para a conversa ter um dono.</p>
          <Link
            href="/crm"
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'w-full')}
          >
            Cadastrar no CRM <ArrowRight className="size-3.5" />
          </Link>
        </div>
        {c.dados_coletados && <SecaoDados titulo="Confirmado ao robô" dados={c.dados_coletados} />}
      </aside>
    );
  }

  const lead = c.lead;
  const status = credor?.status ?? lead.status;
  const idx = ETAPAS_FUNIL.findIndex((s) => s.value === status);
  const proxima = idx >= 0 && idx < ETAPAS_FUNIL.length - 1 ? ETAPAS_FUNIL[idx + 1] : null;
  const perdido = status === 'perdido';
  const hoje = hojeEmSaoPaulo(agora);
  const valorProposta = credor?.valor_proposta_indicativa ?? null;
  const valorProcesso = credor?.valor_processo ?? null;
  const processo = credor?.processo ?? null;
  const devedor = devedorCurto(credor?.ente_devedor);
  const temProcesso = Boolean(
    credor?.numero_processo || devedor || processo || valorProcesso || valorProposta,
  );
  const donoTexto = lead.dono_id ? (lead.dono_id === meuId ? 'Você' : lead.dono?.nome) : null;
  const linkCrm = demo ? '#' : `/crm?lead=${lead.id}`;

  return (
    <aside className={classe}>
      <div className="border-b border-neutral-100 p-5">
        <div className="flex items-center justify-between gap-3">
          <span className={TITULO_SECAO}>Credor no CRM</span>
          <Link
            href={linkCrm}
            className="inline-flex items-center gap-1 font-medium text-sky-700 hover:text-sky-800 hover:underline"
          >
            Abrir no CRM <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <div className="mt-4 flex items-center gap-1" aria-hidden>
          {ETAPAS_FUNIL.map((s, i) => (
            <span
              key={s.value}
              className={cn(
                'h-1.5 flex-1 rounded-full',
                !perdido && i <= idx ? 'bg-neutral-900' : 'bg-neutral-200',
              )}
            />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap justify-between gap-x-2">
          <span className={cn('font-semibold', perdido ? 'text-red-700' : 'text-neutral-900')}>
            {labelStatus(status)}
          </span>
          {proxima && !perdido && (
            <span className="text-neutral-500">próximo: {proxima.label}</span>
          )}
        </div>
        <dl className="mt-4 space-y-2.5">
          {credor && <Linha rotulo="Origem">{labelOrigem(credor.origem)}</Linha>}
          {donos ? (
            <div className="flex items-center justify-between gap-3">
              <dt className="sr-only">Dono</dt>
              <dd className="min-w-0">
                <AtribuirDono
                  leadId={lead.id}
                  donoId={lead.dono_id}
                  donos={donos}
                  desligado={demo}
                />
              </dd>
            </div>
          ) : (
            <Linha rotulo="Dono">{donoTexto ?? 'Sem dono'}</Linha>
          )}
        </dl>
      </div>

      <SecaoRetorno lead={lead} retornos={credor?.retornos ?? []} hoje={hoje} demo={demo} />

      {c.dados_coletados && <SecaoDados titulo="Confirmado ao robô" dados={c.dados_coletados} />}

      <div className="p-5">
        <p className={TITULO_SECAO}>Processo</p>
        {temProcesso ? (
          <>
            {credor?.numero_processo && (
              <p className="mt-2 font-mono break-all text-neutral-900">{credor.numero_processo}</p>
            )}
            <dl className="mt-4 space-y-2.5">
              {devedor && <Linha rotulo="Devedor">{devedor}</Linha>}
              {processo?.tribunal && <Linha rotulo="Tribunal">{processo.tribunal}</Linha>}
              {processo?.natureza_credito && (
                <Linha rotulo="Natureza">{caixaTitulo(processo.natureza_credito)}</Linha>
              )}
              {processo?.vencimento_ano && (
                <Linha rotulo="LOA">
                  <span className="tabular-nums">{processo.vencimento_ano}</span>
                </Linha>
              )}
              {valorProcesso !== null && (
                <LinhaValor rotulo="Valor do processo" valor={valorProcesso} />
              )}
              {valorProposta !== null && <LinhaValor rotulo="Proposta" valor={valorProposta} />}
            </dl>
          </>
        ) : (
          <p className="mt-2 text-neutral-500">Sem processo ligado</p>
        )}
        {credor && !demo && (
          <Link
            href={
              credor.operacao_id
                ? `/operacoes/${credor.operacao_id}`
                : `/operacoes/nova?lead_id=${lead.id}`
            }
            className={cn(buttonVariants(), 'mt-5 w-full')}
          >
            {credor.operacao_id ? 'Abrir a operação' : 'Criar operação e precificar'}
          </Link>
        )}
      </div>
    </aside>
  );
}
