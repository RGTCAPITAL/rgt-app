import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { type LeadCard } from './kanban';
import { CrmShell } from './crm-shell';
import { ORIGEM_LEAD } from '@/lib/leads';
import type { UsoModelo } from '@/lib/crm/mensagem';
import { buttonVariants } from '@/components/ui/button';
import { SectionHero } from '@/components/ui/section-hero';
import { cn } from '@/lib/utils';
import { lerTudo } from '@/lib/regras/executar';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { contar, credores, montarPastas, type LinhaPasta, type ResumoDia } from '@/lib/crm/pastas';
import { MinhaPasta, PastasFuncionarios } from './pastas';

// `lead` abre aquele card: é pra onde o sino (tarefa nova) e os "Últimos
// atingidos" de /admin/regras mandam.
type SearchParams = { origem?: string; dono?: string; lead?: string };

export default async function CrmPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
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
  const isAdmin = slug === 'admin';
  // Renato e gestão veem as pastas de todos; os demais, só a própria.
  const vePastas = slug === 'admin' || slug === 'gestao';

  let query = supabase
    .from('leads')
    .select(
      `id, nome, telefone, email, cpf_cnpj, origem, status, created_at, motivo_perda,
       operacao_id, dono_id, notas, is_exemplo, valor_processo, valor_proposta_indicativa, ente_devedor,
       numero_processo, consentimento_em, distribuido_para,
       dono:usuarios!leads_dono_id_fkey(id, nome),
       retornos:tarefas(id, titulo, prazo, criado_por_id)`,
    )
    // Só os retornos ainda em aberto: tarefa concluída no card seria ruído.
    // O filtro é na relação embarcada, não no lead — lead sem retorno
    // continua aparecendo, com a lista vazia. criado_por_id separa o retorno
    // que alguém agendou da tarefa de regra (nulo), que não é "Retorno".
    .eq('retornos.status', 'pendente')
    .order('created_at', { ascending: false });

  if (params.origem) query = query.eq('origem', params.origem);
  if (params.dono === 'sem-dono') query = query.is('dono_id', null);
  else if (params.dono) query = query.eq('dono_id', params.dono);

  const { data: leads, error } =
    await query.returns<(LeadCard & { dono: { id: string; nome: string | null } | null })[]>();

  // Modelos de mensagem do botão de WhatsApp. Ordem crescente: o seletor
  // usa o primeiro cujos requisitos o lead atende. `uso` separa o primeiro
  // contato da retomada (lead que já saiu de "Novo").
  const { data: modelos } = await supabase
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
    >();

  const { data: donosTodos } = await supabase
    .from('usuarios')
    .select('id, nome')
    .eq('ativo', true)
    .order('nome')
    .returns<{ id: string; nome: string | null }[]>();

  // Números das pastas: dono e etapa de todos os credores visíveis, sem o
  // filtro de origem nem de dono (o cartão "Todos" é o total de verdade).
  // Página por página: o Supabase corta em 1000 sem avisar.
  const linhasPastas = await lerTudo<LinhaPasta>('pastas', (de, ate) =>
    supabase.from('leads').select('dono_id, status, distribuido_para').order('id').range(de, ate),
  );
  // Credor distribuído pra amanhã não entra no "Hoje você tem N".
  const hoje = hojeEmSaoPaulo();

  let pastas: ReturnType<typeof montarPastas> = [];
  let resumoHoje: Record<string, ResumoDia> = {};
  if (vePastas) {
    // O que cada um fez hoje (abriu, mensagens, etapas). Se falhar, os
    // cartões só ficam sem a linha "Hoje".
    const { data: resumo } = await supabase.rpc('resumo_atividade_dia');
    resumoHoje = (resumo as Record<string, ResumoDia> | null) ?? {};

    // Quem trabalha credor (comercial/broker, gestão, jurídico) aparece mesmo
    // sem nenhum ainda; admin só aparece se tiver credor (contas de teste
    // ficam de fora).
    const { data: equipe } = await supabase
      .from('usuarios')
      .select('id, nome, perfil:perfis(slug)')
      .eq('ativo', true)
      .returns<{ id: string; nome: string | null; perfil: { slug: string } | null }[]>();
    const comCredor = new Set(linhasPastas.map((l) => l.dono_id));
    pastas = montarPastas(
      linhasPastas,
      (equipe ?? []).filter((u) => u.perfil?.slug !== 'admin' || comCredor.has(u.id)),
      hoje,
    );
  }
  const pastaSelecionada = params.dono ?? 'todos';
  const nomePasta = pastas.find((p) => p.chave === pastaSelecionada)?.nome;

  const total = leads?.length ?? 0;
  const subtitulo = vePastas
    ? pastaSelecionada === 'todos'
      ? `${credores(total)} no funil · Clique numa pasta pra ver o de cada funcionário`
      : `Pasta de ${nomePasta ?? 'funcionário'} · ${credores(total)}`
    : `Sua pasta · ${credores(total)} · Arraste entre colunas pra mudar a etapa`;

  return (
    <div>
      <SectionHero title="CRM" subtitle={subtitulo} color="blue" />

      {vePastas ? (
        <PastasFuncionarios
          pastas={pastas}
          resumoHoje={resumoHoje}
          selecionada={pastaSelecionada}
          origem={params.origem}
        />
      ) : (
        <MinhaPasta nome={meuPerfil?.nome ?? null} contagem={contar(linhasPastas, hoje)} />
      )}

      <form
        className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-neutral-200 bg-white p-4 shadow-sm"
        method="get"
      >
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-neutral-700">Origem</span>
          <select
            name="origem"
            defaultValue={params.origem ?? ''}
            className="h-9 rounded-md border border-neutral-200 bg-white px-3 text-sm text-neutral-900 outline-none focus:border-neutral-900"
          >
            <option value="">Todas</option>
            {ORIGEM_LEAD.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        {/* O dono agora se escolhe pelos cartões de pasta; o filtro de origem
            mantém a pasta aberta. */}
        {params.dono && <input type="hidden" name="dono" value={params.dono} />}
        <div className="flex gap-2">
          <button type="submit" className={cn(buttonVariants({ variant: 'default' }))}>
            Filtrar
          </button>
          {params.origem && (
            <Link
              href={params.dono ? `/crm?dono=${params.dono}` : '/crm'}
              className={cn(buttonVariants({ variant: 'outline' }))}
            >
              Limpar
            </Link>
          )}
        </div>
      </form>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          Erro: {error.message}
        </div>
      )}

      <CrmShell
        leads={leads ?? []}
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
        podeImportar={meuPerfil?.perfil?.slug === 'admin' || meuPerfil?.perfil?.slug === 'gestao'}
        // ?lead=a&lead=b chega como array: aí não abre nenhum.
        leadParaAbrir={typeof params.lead === 'string' ? params.lead : null}
      />
    </div>
  );
}
