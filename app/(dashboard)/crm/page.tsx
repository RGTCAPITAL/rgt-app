import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { type LeadCard } from './kanban';
import { CrmShell } from './crm-shell';
import type { UsoModelo } from '@/lib/crm/mensagem';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { contar, credores, separarCargo, type Pasta, type ResumoDia } from '@/lib/crm/pastas';
import { lerLinhasPastas, pastasDaEquipe } from '@/lib/crm/carregar-pastas';
import { lerEmLotes } from '@/lib/regras/executar';
import { EM_CONVERSA, type Agora } from '@/lib/crm/filtros-crm';
import { MinhaPasta } from './pastas';
import { numeroOficialLigado } from '@/lib/whatsapp/cloud-api';

// `lead` abre aquele card: é pra onde o sino (tarefa nova) e os "Últimos
// atingidos" de /admin/regras mandam. `dono` é a pasta (o Dashboard manda
// `dono=sem-dono`). Os outros filtros (origem, etapa, visão…) são lidos no
// navegador: ver lib/crm/filtros-crm.ts.
type SearchParams = Record<string, string | string[] | undefined>;

type LinhaLead = Omit<LeadCard, 'processo' | 'ultima_saida' | 'ultima_entrada'> & {
  processo: LeadCard['processo'][] | null;
};

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** O momento da tela, lido uma vez: servidor e navegador contam os dias igual. */
function momento(): Agora {
  const agora = new Date();
  return { ms: agora.getTime(), hoje: hojeEmSaoPaulo(agora) };
}

export default async function CrmPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const um = (k: string) => (typeof params[k] === 'string' ? (params[k] as string) : undefined);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: meuPerfil } = await supabase
    .from('usuarios')
    .select('nome, perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ nome: string | null; perfil: { slug: string } | null }>();
  const slug = meuPerfil?.perfil?.slug;
  // O jurídico não tem pasta: a tela abria vazia e "Novo credor" dava erro do banco.
  if (slug === 'juridico') redirect('/');
  const isAdmin = slug === 'admin';
  // Renato e gestão veem as pastas de todos; os demais, só a própria.
  const vePastas = slug === 'admin' || slug === 'gestao';
  const dono = um('dono');

  let query = supabase
    .from('leads')
    .select(
      `id, nome, telefone, email, cpf_cnpj, origem, status, created_at, status_desde, motivo_perda,
       motivo_perda_codigo, operacao_id, dono_id, notas, is_exemplo, valor_processo,
       valor_proposta_indicativa, ente_devedor, numero_processo, consentimento_em, distribuido_para,
       dono:usuarios!leads_dono_id_fkey(id, nome),
       retornos:tarefas(id, titulo, prazo, criado_por_id),
       processo:prospeccao_precatorios(tribunal, tipo_requisicao, natureza_credito, esfera, vencimento_ano)`,
    )
    // Só os retornos ainda em aberto: tarefa concluída no card seria ruído.
    // O filtro é na relação embarcada, não no lead — lead sem retorno
    // continua aparecendo, com a lista vazia. criado_por_id separa o retorno
    // que alguém agendou da tarefa de regra (nulo), que não é "Retorno".
    .eq('retornos.status', 'pendente')
    .order('created_at', { ascending: false });

  // A pasta continua no servidor: ela decide o que carrega e as contagens
  // "dentro da pasta". O resto filtra no navegador.
  if (dono === 'sem-dono') query = query.is('dono_id', null);
  else if (dono) query = query.eq('dono_id', dono);

  const [{ data: linhas, error }, { data: modelos }, { data: donosTodos }, linhasPastas] =
    await Promise.all([
      query.returns<LinhaLead[]>(),
      // Modelos de mensagem do botão de WhatsApp. Ordem crescente: o seletor
      // usa o primeiro cujos requisitos o lead atende. `uso` separa o primeiro
      // contato da retomada (lead que já saiu de "Novo").
      supabase
        .from('modelos_mensagem')
        .select('id, nome, texto, requer_valor, requer_ente, uso')
        .eq('ativo', true)
        .order('ordem')
        .returns<
          {
            id: string;
            nome: string;
            texto: string;
            requer_valor: boolean;
            requer_ente: boolean;
            uso: UsoModelo;
          }[]
        >(),
      supabase
        .from('usuarios')
        .select('id, nome')
        .eq('ativo', true)
        .order('nome')
        .returns<{ id: string; nome: string | null }[]>(),
      // Números das pastas: dono e etapa de todos os credores visíveis, sem
      // filtro nenhum (a pílula "Todas" é o total de verdade).
      lerLinhasPastas(supabase),
    ]);

  // Última mensagem mandada e recebida de cada credor: "sem primeiro contato"
  // e "proposta sem resposta". Se falhar, as duas visões só ficam mais largas.
  const ids = (linhas ?? []).map((l) => l.id);
  const mensagens = await lerEmLotes<{ lead_id: string; direcao: string; created_at: string }>(
    'mensagens do CRM',
    ids,
    (lote, de, ate) =>
      supabase
        .from('whatsapp_mensagens')
        .select('lead_id, direcao, created_at')
        .in('lead_id', lote)
        .order('id')
        .range(de, ate),
  ).catch(() => []);
  const ultima = new Map<string, { saida: string | null; entrada: string | null }>();
  for (const m of mensagens) {
    const u = ultima.get(m.lead_id) ?? { saida: null, entrada: null };
    const lado = m.direcao === 'saida' ? 'saida' : 'entrada';
    if (!u[lado] || m.created_at > u[lado]!) u[lado] = m.created_at;
    ultima.set(m.lead_id, u);
  }

  const leads: LeadCard[] = (linhas ?? []).map((l) => ({
    ...l,
    retornos: l.retornos ?? [],
    processo: l.processo?.[0] ?? null,
    ultima_saida: ultima.get(l.id)?.saida ?? null,
    ultima_entrada: ultima.get(l.id)?.entrada ?? null,
  }));

  const agora = momento();
  let pastas: Pasta[] = [];
  let resumoHoje: Record<string, ResumoDia> = {};
  if (vePastas) ({ pastas, resumoHoje } = await pastasDaEquipe(supabase, linhasPastas, agora.hoje));
  const pastaSelecionada = dono ?? 'todos';
  const nomePasta =
    pastaSelecionada === 'todos'
      ? 'Todas as pastas'
      : separarCargo(pastas.find((p) => p.chave === pastaSelecionada)?.nome ?? 'Pasta').nome;

  // Linha do topo, só números (limpeza visual, 22/12/2026: até 8 palavras):
  // "16 credores · 3 em conversa · R$ 412.380,44 em propostas". Sem proposta
  // aberta, a última parte some em vez de virar frase.
  const ativos = leads.filter((l) => l.status !== 'perdido');
  const emConversa = leads.filter((l) => EM_CONVERSA.has(l.status));
  const propostas = emConversa.reduce((s, l) => s + (l.valor_proposta_indicativa ?? 0), 0);
  const resumo = [
    credores(ativos.length),
    `${emConversa.length.toLocaleString('pt-BR')} em conversa`,
    propostas > 0 ? `${BRL.format(propostas)} em propostas` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <CrmShell
      leads={leads}
      agora={agora}
      resumo={resumo}
      // Quem só vê a própria pasta lê "Sua pasta" acima do título, e não
      // grudado nos números.
      kicker={vePastas ? nomePasta : 'Sua pasta'}
      pastas={pastas}
      resumoHoje={resumoHoje}
      // O comercial continua vendo "Hoje você tem N" logo abaixo do topo.
      minhaPasta={
        vePastas ? null : (
          <MinhaPasta nome={meuPerfil?.nome ?? null} contagem={contar(linhasPastas, agora.hoje)} />
        )
      }
      pastasFiltro={
        vePastas
          ? pastas
              .filter((p) => p.chave !== 'todos')
              .map((p) => ({ chave: p.chave, nome: separarCargo(p.nome).nome, qtd: p.ativos }))
          : []
      }
      nomePasta={nomePasta}
      donoAtual={dono ?? null}
      erro={error?.message ?? null}
      modelos={(modelos ?? []).map((m) => ({
        id: m.id,
        nome: m.nome,
        texto: m.texto,
        requerValor: m.requer_valor,
        requerEnte: m.requer_ente,
        uso: m.uso,
      }))}
      donos={donosTodos ?? []}
      meuId={user.id}
      isAdmin={isAdmin}
      podeTrocarDono={vePastas}
      podeImportar={vePastas}
      // O parceiro externo continua com o arrastar e os botões de sempre.
      podeMudarEtapa={vePastas || slug === 'comercial'}
      zapDaRgt={slug === 'broker' || numeroOficialLigado()}
      // ?lead=a&lead=b chega como array: aí não abre nenhum.
      leadParaAbrir={um('lead') ?? null}
    />
  );
}
