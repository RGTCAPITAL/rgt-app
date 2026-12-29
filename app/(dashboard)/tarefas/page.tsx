import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CheckSquare, Clock, AlertTriangle, CheckCircle } from 'lucide-react';
import { ESTAVA_EM_PERDIDO } from '@/lib/crm/registro-hoje';
import { createClient } from '@/lib/supabase/server';
import { fmtDataBR } from '@/lib/formatters';
import { SectionHero, KpiTile } from '@/components/ui/section-hero';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { NOME_REGRA, type ChaveRegra } from '@/lib/regras/decidir';
import { tarefasDaTela } from '@/lib/tarefas/da-tela';
import { separarLinks } from '@/lib/tarefas/links';
import { TAREFA } from '@/lib/fluxo/passagens';
import { ConcluirRetorno } from './concluir-retorno';

type SearchParams = { status?: string };

type TarefaLinha = {
  id: string;
  titulo: string;
  descricao: string | null;
  destinatario_perfil: string | null;
  destinatario_id: string | null;
  prazo: string | null;
  status: string;
  created_at: string;
  operacao: { id: string; numero_processo: string; cedente_nome: string } | null;
  /** Retorno agendado no CRM: a tarefa é do lead, não de uma operação. */
  lead: { id: string; nome: string } | null;
  criado_por: { nome: string | null } | null;
  destinatario: { nome: string | null } | null;
  /** Qual regra automática criou a tarefa (migration 048). Vazio = feita à mão. */
  regras_disparos: { regra: ChaveRegra }[] | null;
};

// Cor com significado (limpeza visual, 22/12/2026): verde concluída, vermelho
// cancelada, azul-céu em andamento (informação). O blue/emerald de antes caía
// no cinza da regra P&B do globals.css.
const STATUS_LABEL: Record<string, { label: string; cor: string }> = {
  pendente: { label: 'Pendente', cor: 'bg-neutral-100 text-neutral-700' },
  em_andamento: { label: 'Em andamento', cor: 'bg-sky-50 text-sky-700' },
  concluida: { label: 'Concluída', cor: 'bg-green-50 text-green-700' },
  cancelada: { label: 'Cancelada', cor: 'bg-red-50 text-red-700' },
};

const PERFIS_LABEL: Record<string, string> = {
  admin: 'Admin',
  gestao: 'Gestão',
  juridico: 'Jurídico',
  broker: 'Broker',
  comercial: 'Comercial',
};

function estaAtrasada(prazo: string | null, status: string): boolean {
  if (!prazo || status === 'concluida' || status === 'cancelada') return false;
  return prazo < hojeEmSaoPaulo();
}

export default async function TarefasPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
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
  const meuSlug = meuPerfil?.perfil?.slug ?? '';

  // Puxa tarefas visíveis pelo user (RLS filtra por operação) e filtra:
  //   pra ele diretamente (destinatario_id = self OU destinatario_perfil = meu_slug)
  //   OU criadas por ele
  // A regra que criou a tarefa vem embarcada (regras_disparos.tarefa_id é a
  // única FK entre as duas tabelas, então o embed não é ambíguo). Antes era
  // uma segunda consulta com `.in('tarefa_id', [...])`: acima de ~640 ids a
  // URL passava do limite do gateway, voltava 400 e o "Criada pela regra"
  // sumia sem aviso.
  let query = supabase
    .from('tarefas')
    .select(
      'id, titulo, descricao, destinatario_perfil, destinatario_id, prazo, status, created_at, operacao:operacoes(id, numero_processo, cedente_nome), lead:leads(id, nome), criado_por:usuarios!tarefas_criado_por_id_fkey(nome), destinatario:usuarios!tarefas_destinatario_id_fkey(nome), regras_disparos(regra)',
    )
    .order('prazo', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: false });

  if (params.status) query = query.eq('status', params.status);

  const { data: todasTarefas } = await query.returns<TarefaLinha[]>();

  const listaFinal = tarefasDaTela({
    todas: todasTarefas ?? [],
    userId: user.id,
    perfil: meuSlug,
    comFiltro: Boolean(params.status),
  });

  // "Pedir os documentos ao credor" abre a conversa dele, com o checklist do que
  // falta ao lado. Sem conversa pelo número da RGT, segue abrindo a operação.
  // O jurídico não entra em Conversas, e o parceiro externo fica como estava.
  const paraPedir = ['juridico', 'broker'].includes(meuSlug)
    ? []
    : listaFinal.filter(
        (t) =>
          t.operacao &&
          t.titulo.startsWith(TAREFA.pedirDocumentos) &&
          (t.status === 'pendente' || t.status === 'em_andamento'),
      );
  const conversaDaOperacao = new Map<string, string>();
  if (paraPedir.length > 0) {
    const { data } = await supabase
      .from('whatsapp_conversas')
      .select('id, lead:leads!inner(operacao_id)')
      .in('lead.operacao_id', [...new Set(paraPedir.map((t) => t.operacao!.id))])
      .order('updated_at', { ascending: true })
      .returns<{ id: string; lead: { operacao_id: string } }[]>();
    for (const c of data ?? []) conversaDaOperacao.set(c.lead.operacao_id, c.id);
  }
  const pedeDocumento = new Set(paraPedir.map((t) => t.id));

  const abertas = listaFinal.filter((t) => t.status === 'pendente' || t.status === 'em_andamento');
  const atrasadas = abertas.filter((t) => estaAtrasada(t.prazo, t.status));
  const concluidas = listaFinal.filter((t) => t.status === 'concluida');
  const emAndamento = listaFinal.filter((t) => t.status === 'em_andamento');

  return (
    <div>
      <SectionHero
        title="Central de tarefas"
        subtitle="O que cada operação está esperando de alguém."
        tom="ardosia"
      />

      {/* Sem a linha de baixo: "sendo trabalhadas", "prazo passou" só
          repetiam o rótulo (limpeza visual, 22/12/2026). */}
      <div className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <KpiTile
          label="Abertas"
          value={String(abertas.length)}
          sub="pendentes e em andamento"
          icon={CheckSquare}
          tom="azul"
          href="/tarefas"
        />
        <KpiTile
          label="Em andamento"
          value={String(emAndamento.length)}
          icon={Clock}
          tom="ceu"
          href="/tarefas?status=em_andamento"
        />
        <KpiTile
          label="Atrasadas"
          value={String(atrasadas.length)}
          icon={AlertTriangle}
          tom="vermelho"
        />
        <KpiTile
          label="Concluídas"
          value={String(concluidas.length)}
          icon={CheckCircle}
          tom="verde"
          href="/tarefas?status=concluida"
        />
      </div>

      {listaFinal.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 bg-white p-10 text-center text-sm text-neutral-700">
          {meuSlug === 'juridico'
            ? 'Nenhuma tarefa para você agora.'
            : 'Nenhuma tarefa por aqui. Crie uma dentro da operação, na aba Tarefas.'}
        </div>
      ) : (
        <div className="space-y-3">
          {listaFinal.map((t) => {
            const stat = STATUS_LABEL[t.status] ?? STATUS_LABEL.pendente;
            const atrasada = estaAtrasada(t.prazo, t.status);
            // Retorno de lead não tem operação: o link ia pra "/operacoes/" (quebrado).
            const conversa =
              t.operacao && pedeDocumento.has(t.id)
                ? conversaDaOperacao.get(t.operacao.id)
                : undefined;
            const href = conversa
              ? `/conversas?c=${conversa}`
              : t.operacao
                ? `/operacoes/${t.operacao.id}`
                : t.lead
                  ? `/crm?lead=${t.lead.id}`
                  : '/crm';
            const aberta = t.status === 'pendente' || t.status === 'em_andamento';
            const temBotao = Boolean(t.lead && aberta);
            // Uma tarefa nasce de um disparo só (a RPC da 048 grava os dois juntos).
            const regra = t.regras_disparos?.[0]?.regra;
            const { texto: descricao, links } = separarLinks(
              // Marca interna do Desfazer do Hoje, não é recado para ninguém.
              t.descricao === ESTAVA_EM_PERDIDO ? null : t.descricao,
            );
            return (
              <div key={t.id} className="relative">
                <Link
                  href={href}
                  // pr-32 reserva o lugar do botão "Concluir", que fica por
                  // cima do cartão: no celular ele cobria o título.
                  className={`block rounded-xl border p-5 text-sm transition-colors ${temBotao ? 'pr-32' : ''} ${
                    atrasada
                      ? 'border-red-300 bg-red-50/50 hover:bg-red-50'
                      : 'border-neutral-200 bg-white hover:bg-neutral-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${stat.cor}`}
                        >
                          {stat.label}
                        </span>
                        {atrasada && (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
                            Atrasada
                          </span>
                        )}
                        <span className="text-base font-medium text-neutral-900">{t.titulo}</span>
                      </div>
                      <p className="mt-1.5 text-sm text-neutral-600">
                        {t.operacao
                          ? `${t.operacao.numero_processo} · ${t.operacao.cedente_nome}`
                          : t.lead
                            ? `${regra ? 'Credor' : 'Retorno de credor'} · ${t.lead.nome}`
                            : '—'}
                      </p>
                      {/* A instrução da tarefa automática mora aqui: o título
                          só diz o quê, a descrição diz como. A da regra sai
                          inteira (a última linha pode ser "esta é a última
                          tentativa"); a escrita à mão corta em 4 linhas. */}
                      {descricao && (
                        <p
                          className={`mt-2 text-sm break-words whitespace-pre-line text-neutral-700 ${regra ? '' : 'line-clamp-4'}`}
                        >
                          {descricao}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-500">
                        {regra ? (
                          <span>Criada pela regra {NOME_REGRA[regra]}</span>
                        ) : (
                          t.criado_por?.nome && <span>Por {t.criado_por.nome}</span>
                        )}
                        <span>
                          Para:{' '}
                          {t.destinatario?.nome ??
                            (t.destinatario_perfil ? PERFIS_LABEL[t.destinatario_perfil] : '—')}
                        </span>
                        {t.prazo && (
                          <span className={atrasada ? 'font-medium text-red-700' : ''}>
                            Prazo {fmtDataBR(t.prazo)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </Link>
                {/* Os links da publicação ficam fora do cartão: dentro do <Link>
                    o clique ia pro lead, e âncora dentro de âncora é inválido. */}
                {links.length > 0 && (
                  <div className="flex flex-wrap gap-x-4 px-5 pt-1.5 text-sm">
                    {links.map((l) => (
                      <a
                        key={l.url}
                        href={l.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-700 underline underline-offset-2 hover:text-sky-800"
                      >
                        {l.rotulo}
                      </a>
                    ))}
                  </div>
                )}
                {/* Fora do <Link>: botão dentro de âncora é HTML inválido e o clique navegaria. */}
                {temBotao && (
                  <div className="absolute top-4 right-4">
                    <ConcluirRetorno tarefaId={t.id} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Kpi({
  label,
  valor,
  sub,
  href,
  alerta,
}: {
  label: string;
  valor: string;
  sub?: string;
  href?: string;
  alerta?: boolean;
}) {
  const cls = `rounded-md border p-4 transition-shadow hover:shadow-sm ${
    alerta ? 'border-red-300 bg-red-50' : 'border-neutral-200 bg-white'
  }`;
  const inner = (
    <div className={cls}>
      <div
        className={`text-xs tracking-wide uppercase ${alerta ? 'text-red-700' : 'text-neutral-500'}`}
      >
        {label}
      </div>
      <div className={`mt-1 text-2xl font-bold ${alerta ? 'text-red-900' : 'text-neutral-900'}`}>
        {valor}
      </div>
      {sub && (
        <div className={`mt-0.5 text-xs ${alerta ? 'text-red-700' : 'text-neutral-500'}`}>
          {sub}
        </div>
      )}
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}
