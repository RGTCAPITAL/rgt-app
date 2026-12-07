import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  MessageSquare,
  Users,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { hojeEmSaoPaulo, somarDias } from '@/lib/datas';
import { lerTudo } from '@/lib/regras/executar';
import { fraseResumoDia, separarCargo, type ResumoDia } from '@/lib/crm/pastas';
import { NOME_PERFIL, type Role } from '@/lib/auth/perfis';
import { ETAPAS_FLUXO, labelEtapa } from '@/lib/workflow';
import { larguraBarra } from '@/lib/painel/painel';
import {
  acoesPorDia,
  linhaDoTempo,
  numerosDaPessoa,
  pendenciasDaPessoa,
  quandoFoi,
  DIAS_ATIVIDADE,
  type AtividadeDaPessoa,
  type CredorDaPasta,
  type OperacaoDaPessoa,
  type Pendencia,
} from '@/lib/equipe/resumo';
import { Card } from '@/components/ui/card';
import { SectionHero } from '@/components/ui/section-hero';
import { Secao } from '@/components/ui/secao';
import { cn } from '@/lib/utils';

const ID_USUARIO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Quem recebe credor: a pasta aparece mesmo vazia. */
const TRABALHA_CREDOR = new Set(['comercial', 'gestao', 'broker']);
/** Quem cadastra operação: o bloco de operações aparece mesmo vazio. */
const TRAZ_OPERACAO = new Set(['broker', 'comercial']);

const fmtBRL = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });
const num = (n: number) => n.toLocaleString('pt-BR');

type OpLinha = OperacaoDaPessoa & {
  dono_id: string | null;
  broker_id: string | null;
  juridico_id: string | null;
  responsavel_atual_id: string | null;
};
type ComCredor = { lead: { nome: string | null } | null };
type ComOperacao = { operacao: { cedente_nome: string | null } | null };

/**
 * Resumo de um funcionário: o que fez, o que tem pendente e os valores que
 * estão com ele. Abre do cartão da pessoa no Dashboard (pedido do Mateo,
 * 07/12/2026). Só admin e gestão; a RLS confere de novo no banco.
 */
export default async function ResumoFuncionarioPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // O id entra nos filtros do banco: só aceita o formato de id de usuário.
  if (!ID_USUARIO.test(id)) notFound();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: eu } = await supabase
    .from('usuarios')
    .select('perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ perfil: { slug: string } | null }>();
  const meuPerfil = eu?.perfil?.slug;
  if (meuPerfil !== 'admin' && meuPerfil !== 'gestao') {
    return (
      <div className="mx-auto max-w-2xl rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        Só a diretoria e a gestão abrem o resumo de um funcionário.
      </div>
    );
  }

  const { data: pessoa } = await supabase
    .from('usuarios')
    .select('id, nome, ativo, perfil:perfis(slug, nome)')
    .eq('id', id)
    .maybeSingle<{
      id: string;
      nome: string | null;
      ativo: boolean;
      perfil: { slug: string; nome: string } | null;
    }>();
  if (!pessoa) notFound();

  const hoje = hojeEmSaoPaulo();
  // Maceió não tem horário de verão: o dia começa às 00:00 de -03:00.
  const desde = `${somarDias(hoje, -(DIAS_ATIVIDADE - 1))}T00:00:00-03:00`;

  const [credores, tarefas, operacoes, atividades, mensagens, passos, pareceres, equipe, resumo] =
    await Promise.all([
      lerTudo<CredorDaPasta>('pasta', (de, ate) =>
        supabase
          .from('leads')
          .select(
            'id, nome, status, valor_processo, valor_proposta_indicativa, status_desde, distribuido_para, telefone, email',
          )
          .eq('dono_id', id)
          .order('id')
          .range(de, ate),
      ),
      supabase
        .from('tarefas')
        .select(
          'id, titulo, prazo, lead_id, operacao_id, criado_por_id, lead:leads(nome), operacao:operacoes(cedente_nome)',
        )
        .eq('destinatario_id', id)
        .in('status', ['pendente', 'em_andamento'])
        .order('prazo', { ascending: true, nullsFirst: false })
        .limit(50)
        .returns<
          ({
            id: string;
            titulo: string;
            prazo: string | null;
            lead_id: string | null;
            operacao_id: string | null;
            criado_por_id: string | null;
          } & ComCredor &
            ComOperacao)[]
        >(),
      lerTudo<OpLinha>('operacoes', (de, ate) =>
        supabase
          .from('operacoes')
          .select(
            'id, cedente_nome, etapa_atual, valor_total, dono_id, broker_id, juridico_id, responsavel_atual_id',
          )
          .or(
            `dono_id.eq.${id},broker_id.eq.${id},juridico_id.eq.${id},responsavel_atual_id.eq.${id}`,
          )
          .order('id')
          .range(de, ate),
      ),
      // O que ela fez, e o que fizeram com ela (recebeu ou perdeu credor).
      supabase
        .from('lead_atividades')
        .select('tipo, autor_id, de, para, detalhe, created_at, lead_id, lead:leads(nome)')
        .or(`autor_id.eq.${id},para.eq.${id},de.eq.${id}`)
        .gte('created_at', desde)
        .order('created_at', { ascending: false })
        .limit(500)
        .returns<(Omit<AtividadeDaPessoa, 'credor'> & ComCredor)[]>(),
      supabase
        .from('whatsapp_mensagens')
        .select('created_at, lead_id, lead:leads(nome)')
        .eq('autor_id', id)
        .gte('created_at', desde)
        .limit(2000)
        .returns<({ created_at: string; lead_id: string | null } & ComCredor)[]>(),
      supabase
        .from('etapas_operacao')
        .select('etapa, entrou_em, operacao_id, operacao:operacoes(cedente_nome)')
        .eq('autorizado_por_id', id)
        .gte('entrou_em', desde)
        .limit(500)
        .returns<({ etapa: string; entrou_em: string; operacao_id: string } & ComOperacao)[]>(),
      supabase
        .from('pareceres')
        .select('tipo, decisao, created_at, operacao_id, operacao:operacoes(cedente_nome)')
        .eq('autor_id', id)
        .gte('created_at', desde)
        .limit(500)
        .returns<
          ({
            tipo: string;
            decisao: string;
            created_at: string;
            operacao_id: string;
          } & ComOperacao)[]
        >(),
      supabase.from('usuarios').select('id, nome').returns<{ id: string; nome: string | null }[]>(),
      supabase.rpc('resumo_atividade_dia'),
    ]);

  const slug = pessoa.perfil?.slug ?? '';
  const { nome, cargo } = separarCargo(pessoa.nome?.trim() || 'Sem nome');
  const nomes = Object.fromEntries(
    (equipe.data ?? []).map((u) => [u.id, separarCargo(u.nome?.trim() || 'Sem nome').nome]),
  );

  // Operações dela: as que trouxe (dono/broker) ou cuida no jurídico. As que
  // estão na mão dela agora (responsável pelo passo) entram nas pendências.
  const opsDela = operacoes.filter((o) => [o.dono_id, o.broker_id, o.juridico_id].includes(id));
  const opsNaMao = operacoes.filter((o) => o.responsavel_atual_id === id);
  const numeros = numerosDaPessoa(credores, opsDela);

  const pendencias = pendenciasDaPessoa({
    pessoaId: id,
    hoje,
    credores,
    operacoesNaMao: opsNaMao,
    tarefas: (tarefas.data ?? []).map((t) => ({
      ...t,
      credor: t.lead?.nome ?? null,
      operacao: t.operacao?.cedente_nome ?? null,
    })),
  });

  const linha = linhaDoTempo({
    pessoaId: id,
    nomes,
    atividades: (atividades.data ?? []).map((a) => ({ ...a, credor: a.lead?.nome ?? null })),
    mensagens: (mensagens.data ?? []).map((m) => ({ ...m, credor: m.lead?.nome ?? null })),
    passos: (passos.data ?? []).map((s) => ({ ...s, cedente: s.operacao?.cedente_nome ?? null })),
    pareceres: (pareceres.data ?? []).map((r) => ({
      ...r,
      cedente: r.operacao?.cedente_nome ?? null,
    })),
  });
  const dias = acoesPorDia(linha, hoje);
  const maiorDia = Math.max(0, ...dias.map((d) => d.acoes));

  const hojeResumo = ((resumo.data as Record<string, ResumoDia> | null) ?? {})[id];
  const ultimo = linha.find((i) => i.dela)?.quando ?? hojeResumo?.ultimo ?? null;
  const fraseHoje = fraseResumoDia(hojeResumo).feito;

  const mostraCredores = credores.length > 0 || TRABALHA_CREDOR.has(slug);
  const opsAbertas = opsDela.filter((o) => !['finalizada', 'cancelada'].includes(o.etapa_atual));
  const mostraOps = opsDela.length > 0 || TRAZ_OPERACAO.has(slug);

  const subtitulo = [
    cargo,
    NOME_PERFIL[slug as Role] ?? pessoa.perfil?.nome,
    ultimo
      ? `último movimento ${quandoFoi(ultimo, hoje)}`
      : `nada nos últimos ${DIAS_ATIVIDADE} dias`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div>
      <SectionHero
        title={nome}
        subtitle={subtitulo}
        color="emerald"
        action={
          mostraCredores ? (
            <Link
              href={`/crm?dono=${id}`}
              className="inline-flex items-center gap-2 rounded-lg bg-white/95 px-4 py-2.5 text-sm font-semibold text-emerald-700 shadow-sm transition-colors hover:bg-white"
            >
              Abrir pasta no CRM
              <ArrowRight className="size-4" />
            </Link>
          ) : undefined
        }
      />

      {!pessoa.ativo && (
        <div className="mb-6 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <AlertTriangle className="size-4 shrink-0" />
          Conta desativada: não entra mais na plataforma. O histórico fica.
        </div>
      )}

      {(mostraCredores || mostraOps) && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {mostraCredores && (
            <>
              <Numero
                titulo="Credores na pasta"
                valor={num(numeros.credores)}
                sub={`${fmtBRL(numeros.valorProcessos)} em processos`}
                icon={Users}
                href={`/crm?dono=${id}`}
              />
              <Numero
                titulo="Em conversa"
                valor={num(numeros.emConversa)}
                sub={`${fmtBRL(numeros.valorPropostas)} em propostas`}
                icon={MessageSquare}
              />
            </>
          )}
          {mostraOps && (
            <Numero
              titulo="Operações abertas"
              valor={num(numeros.opsAbertas)}
              sub={fmtBRL(numeros.valorOps)}
              icon={Briefcase}
            />
          )}
          {mostraCredores && (
            <Numero
              titulo="Ganhos / perdidos"
              valor={`${num(numeros.ganhos)} / ${num(numeros.perdidos)}`}
              sub="credores, desde o início"
              icon={CheckCircle2}
            />
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
        <Secao
          titulo="Pendente"
          descricao={
            pendencias.length
              ? 'Do mais urgente pro menos'
              : `Tarefas, retornos e credores esperando por ${nome}`
          }
        >
          {pendencias.length === 0 ? (
            <Vazio texto="Nada pendente agora." />
          ) : (
            <Card className="gap-0 py-0">
              <div className="divide-y divide-neutral-100">
                {pendencias.map((p, i) => (
                  <ItemPendencia key={i} p={p} />
                ))}
              </div>
            </Card>
          )}
        </Secao>

        <Secao
          titulo={`O que fez nos últimos ${DIAS_ATIVIDADE} dias`}
          descricao={`Hoje: ${fraseHoje}`}
        >
          <Card className="gap-0 py-0">
            <div className="px-4 pt-3 pb-2">
              <div className="flex h-14 items-end gap-1.5" aria-hidden>
                {dias.map((d) => (
                  <div
                    key={d.dia}
                    title={`${d.dia.slice(8, 10)}/${d.dia.slice(5, 7)}: ${d.acoes} ${d.acoes === 1 ? 'ação' : 'ações'}`}
                    className={cn(
                      'flex-1 rounded-sm',
                      d.acoes ? (d.dia === hoje ? 'bg-sky-600' : 'bg-sky-300') : 'bg-neutral-100',
                    )}
                    style={{ height: `${d.acoes ? larguraBarra(d.acoes, maiorDia) : 6}%` }}
                  />
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-neutral-400">
                <span>
                  {dias[0].dia.slice(8, 10)}/{dias[0].dia.slice(5, 7)}
                </span>
                <span>hoje</span>
              </div>
            </div>
            {linha.length === 0 ? (
              <p className="border-t border-neutral-100 px-4 py-3 text-sm text-neutral-500">
                Nenhum movimento registrado nesses dias. O histórico começou em 07/12/2026.
              </p>
            ) : (
              <ol className="divide-y divide-neutral-100 border-t border-neutral-100">
                {linha.slice(0, 30).map((it, i) => {
                  const corpo = (
                    <>
                      <span className="w-24 shrink-0 text-xs text-neutral-500 tabular-nums">
                        {quandoFoi(it.quando, hoje)}
                      </span>
                      <span className="min-w-0">
                        <span
                          className={cn('block', it.dela ? 'text-neutral-800' : 'text-neutral-500')}
                        >
                          {it.texto}
                        </span>
                        {it.detalhe && (
                          <span className="block text-xs text-neutral-500">{it.detalhe}</span>
                        )}
                      </span>
                    </>
                  );
                  return (
                    <li key={i}>
                      {it.href ? (
                        <Link
                          href={it.href}
                          className="flex gap-3 px-4 py-2 text-sm transition-colors hover:bg-neutral-50"
                        >
                          {corpo}
                        </Link>
                      ) : (
                        <div className="flex gap-3 px-4 py-2 text-sm">{corpo}</div>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
            {linha.length > 30 && (
              <p className="border-t border-neutral-100 px-4 py-2 text-xs text-neutral-500">
                Mostrando os 30 mais recentes de {linha.length}.
              </p>
            )}
          </Card>
        </Secao>
      </div>

      {mostraOps && (
        <Secao
          titulo={`Operações de ${nome}`}
          descricao={
            opsAbertas.length
              ? `${num(opsAbertas.length)} em andamento · ${fmtBRL(numeros.valorOps)}`
              : 'Que trouxe ou cuida no jurídico'
          }
        >
          {opsAbertas.length === 0 ? (
            <Vazio texto="Nenhuma operação em andamento." />
          ) : (
            <Card className="gap-0 py-0">
              <div className="divide-y divide-neutral-100">
                {ETAPAS_FLUXO.filter((e) => opsAbertas.some((o) => o.etapa_atual === e.value)).map(
                  (e) => {
                    const daEtapa = opsAbertas.filter((o) => o.etapa_atual === e.value);
                    const soma = daEtapa.reduce((t, o) => t + (Number(o.valor_total) || 0), 0);
                    return (
                      <div key={e.value} className="px-4 py-2.5">
                        <div className="flex items-center justify-between gap-3 text-sm font-medium text-neutral-900">
                          <span>
                            {labelEtapa(e.value)}
                            <span className="ml-1.5 text-xs font-normal text-neutral-400">
                              {daEtapa.length === 1 ? '1 operação' : `${daEtapa.length} operações`}
                            </span>
                          </span>
                          <span className="tabular-nums">{fmtBRL(soma)}</span>
                        </div>
                        <ul className="mt-1 space-y-0.5">
                          {daEtapa.map((o) => (
                            <li key={o.id}>
                              <Link
                                href={`/operacoes/${o.id}`}
                                className="flex justify-between gap-3 rounded px-1 py-0.5 text-sm text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900"
                              >
                                <span className="truncate">
                                  {o.cedente_nome || 'Cedente sem nome'}
                                </span>
                                <span className="shrink-0 tabular-nums">
                                  {fmtBRL(Number(o.valor_total) || 0)}
                                </span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  },
                )}
              </div>
            </Card>
          )}
        </Secao>
      )}
    </div>
  );
}

// ───────── UI ─────────

function Numero({
  titulo,
  valor,
  sub,
  icon: Icon,
  href,
}: {
  titulo: string;
  valor: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  href?: string;
}) {
  const corpo = (
    <>
      <div className="flex items-center justify-between gap-2 text-xs font-medium tracking-wide text-neutral-500 uppercase">
        {titulo}
        <Icon className="size-4 shrink-0 text-neutral-400" />
      </div>
      <div className="text-2xl font-semibold text-neutral-900 tabular-nums">{valor}</div>
      <div className="text-xs text-neutral-500 tabular-nums">{sub}</div>
    </>
  );
  const classe =
    'flex h-full flex-col gap-1 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm';
  return href ? (
    <Link
      href={href}
      className={cn(classe, 'transition-all hover:border-neutral-300 hover:shadow-md')}
    >
      {corpo}
    </Link>
  ) : (
    <div className={classe}>{corpo}</div>
  );
}

const COR_NIVEL: Record<Pendencia['nivel'], string> = {
  atrasado: 'bg-red-500',
  hoje: 'bg-amber-500',
  atencao: 'bg-amber-400',
  normal: 'bg-neutral-300',
};

function ItemPendencia({ p }: { p: Pendencia }) {
  return (
    <Link
      href={p.href}
      className="flex items-start gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-neutral-50"
    >
      <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', COR_NIVEL[p.nivel])} aria-hidden />
      <span className="min-w-0">
        <span className="block text-neutral-800">{p.texto}</span>
        {p.detalhe && (
          <span
            className={cn(
              'block text-xs',
              p.nivel === 'atrasado' ? 'font-medium text-red-700' : 'text-neutral-500',
            )}
          >
            {p.detalhe}
          </span>
        )}
      </span>
    </Link>
  );
}

function Vazio({ texto }: { texto: string }) {
  return (
    <p className="rounded-xl border border-dashed border-neutral-200 px-4 py-6 text-center text-sm text-neutral-500">
      {texto}
    </p>
  );
}
