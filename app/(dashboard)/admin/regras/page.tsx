import Link from 'next/link';
import { redirect } from 'next/navigation';
import { exigirPerfil } from '@/lib/auth/roles';
import { lerConfig, type ChaveRegra, type LinhaRegra } from '@/lib/regras/decidir';
import { createClient } from '@/lib/supabase/server';
import { ComoFunciona, type TopicoAjuda } from '@/components/ui/como-funciona';
import { SectionHero } from '@/components/ui/section-hero';
import { PainelRegras, type RegraVista } from './painel-regras';

type RegraRow = LinhaRegra & {
  chave: ChaveRegra;
  nome: string;
  updated_at: string;
  atualizado_por: { nome: string | null } | null;
};

type DisparoRow = {
  id: string;
  regra: ChaveRegra;
  tentativa: number;
  motivo: string;
  created_at: string;
  lead: { id: string; nome: string } | null;
  operacao: { id: string; cedente_nome: string | null } | null;
  tarefa: {
    status: string;
    destinatario_perfil: string | null;
    destinatario: { nome: string | null } | null;
  } | null;
};

const ORDEM: ChaveRegra[] = ['follow_up', 'lead_parado', 'processo_andou'];

const ROTULO_REGRA: Record<ChaveRegra, string> = {
  follow_up: 'Follow-up',
  lead_parado: 'Credor parado',
  processo_andou: 'Processo andou',
};

/** Só a tarefa concluída ganha cor (verde = feito); o resto fica neutro. */
const COR_STATUS_TAREFA: Record<string, string> = {
  concluida: 'font-medium text-green-700',
};

const STATUS_TAREFA: Record<string, string> = {
  pendente: 'Pendente',
  em_andamento: 'Em andamento',
  concluida: 'Concluída',
  cancelada: 'Cancelada',
};

const PERFIL: Record<string, string> = {
  admin: 'Admin',
  gestao: 'Gestão',
  juridico: 'Jurídico',
  broker: 'Broker',
  comercial: 'Comercial',
};

const ERRO_CARREGAR = 'Não foi possível carregar agora. Recarregue a página.';

// Fuso fixo: o servidor da Vercel roda em UTC.
const dataHoraSP = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export default async function RegrasPage() {
  const auth = await exigirPerfil(['admin', 'gestao']);
  if (!auth.ok) redirect('/');

  const supabase = await createClient();
  const [resRegras, resDisparos] = await Promise.all([
    supabase
      .from('regras_automaticas')
      .select('chave, nome, ativa, parametros, updated_at, atualizado_por:usuarios(nome)')
      .returns<RegraRow[]>(),
    supabase
      .from('regras_disparos')
      .select(
        `id, regra, tentativa, motivo, created_at,
         lead:leads(id, nome),
         operacao:operacoes(id, cedente_nome),
         tarefa:tarefas(status, destinatario_perfil,
           destinatario:usuarios!tarefas_destinatario_id_fkey(nome))`,
      )
      .order('created_at', { ascending: false })
      .limit(30)
      .returns<DisparoRow[]>(),
  ]);
  const { data: regras, error: erroRegras } = resRegras;
  const { data: disparos, error: erroDisparos } = resDisparos;
  // Consulta que falhou não é "nenhuma regra" nem "ninguém atingido": os
  // textos de estado vazio mandavam conferir a migration ou ligar a regra
  // quando o problema era só a leitura.
  if (erroRegras) console.error('[regras] falha ao ler regras_automaticas:', erroRegras.message);
  if (erroDisparos) console.error('[regras] falha ao ler regras_disparos:', erroDisparos.message);

  // A tela mostra o que a rotina vai fazer de fato: parâmetro inválido no
  // banco aparece como desligado, porque é assim que a rotina o trata.
  const cfg = lerConfig(regras ?? []);
  const efetiva: Record<ChaveRegra, { ativa: boolean; valida: boolean }> = {
    follow_up: cfg.followUp,
    lead_parado: cfg.leadParado,
    processo_andou: cfg.processoAndou,
  };
  const vistas: RegraVista[] = ORDEM.flatMap((chave) => {
    const row = (regras ?? []).find((r) => r.chave === chave);
    if (!row) return [];
    return [
      {
        chave,
        nome: row.nome,
        ativa: efetiva[chave].ativa,
        valida: efetiva[chave].valida,
        dias:
          chave === 'follow_up'
            ? cfg.followUp.dias
            : chave === 'lead_parado'
              ? cfg.leadParado.dias
              : null,
        maxTentativas: chave === 'follow_up' ? cfg.followUp.maxTentativas : null,
        alteradaPor: row.atualizado_por?.nome ?? null,
        alteradaEm: row.updated_at,
      },
    ];
  });

  return (
    <div className="mx-auto max-w-3xl">
      {/* Subtítulo curto (até 8 palavras) e o "como funciona" num clique, em
          vez da caixa de texto cinza que ficava sempre aberta (22/12/2026). */}
      <SectionHero
        title="Regras automáticas"
        subtitle="Tarefas para a equipe. Nada vai ao cliente."
        tom="ardosia"
      >
        <ComoFunciona sobreCor topicos={TOPICOS_REGRAS} />
      </SectionHero>

      {erroRegras ? (
        <p className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {ERRO_CARREGAR}
        </p>
      ) : (
        vistas.length < ORDEM.length && (
          <p className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Alguma regra não foi encontrada no banco. Confira se a migration 048 foi aplicada.
          </p>
        )
      )}

      <PainelRegras regras={vistas} />

      <section className="mt-8">
        <h2 className="mb-4 text-lg font-semibold text-neutral-900">Últimos atingidos</h2>
        {!disparos?.length ? (
          <div className="rounded-xl border border-dashed border-neutral-300 bg-white p-8 text-center text-sm text-neutral-700">
            {erroDisparos ? ERRO_CARREGAR : 'Ninguém atingido ainda.'}
          </div>
        ) : (
          // Lista e não tabela: no celular uma tabela de seis colunas rolaria de lado.
          <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white shadow-sm">
            {disparos.map((d) => {
              const alvo = d.lead
                ? { nome: d.lead.nome, href: `/crm?lead=${d.lead.id}` }
                : d.operacao
                  ? {
                      nome: d.operacao.cedente_nome ?? 'Operação sem nome',
                      href: `/operacoes/${d.operacao.id}`,
                    }
                  : null;
              const para =
                d.tarefa?.destinatario?.nome ??
                (d.tarefa?.destinatario_perfil ? PERFIL[d.tarefa.destinatario_perfil] : null);
              return (
                <li
                  key={d.id}
                  className="flex flex-col gap-2 px-5 py-4 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {alvo ? (
                        <Link
                          href={alvo.href}
                          className="font-medium break-words text-neutral-900 underline-offset-2 hover:underline"
                        >
                          {alvo.nome}
                        </Link>
                      ) : (
                        <span className="text-neutral-500">Removido</span>
                      )}
                      <span className="rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
                        {ROTULO_REGRA[d.regra] ?? d.regra}
                        {d.regra === 'follow_up' && ` · tentativa ${d.tentativa}`}
                      </span>
                    </div>
                    <p className="mt-1 text-sm break-words text-neutral-700">{d.motivo}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-x-3 gap-y-0.5 text-sm text-neutral-500 sm:flex-col sm:items-end sm:text-right">
                    <span>{dataHoraSP.format(new Date(d.created_at))}</span>
                    {para && <span>para {para}</span>}
                    <span className={d.tarefa ? COR_STATUS_TAREFA[d.tarefa.status] : undefined}>
                      {d.tarefa
                        ? `Tarefa ${(STATUS_TAREFA[d.tarefa.status] ?? d.tarefa.status).toLowerCase()}`
                        : 'Tarefa apagada'}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

const TOPICOS_REGRAS: TopicoAjuda[] = [
  {
    titulo: 'Ligar e mudar',
    texto:
      'As regras começam desligadas. Ligar ou mudar um número vale a partir da rodada seguinte.',
  },
  {
    titulo: 'Quando rodam',
    texto:
      'Follow-up e Credor parado rodam de segunda a sexta, de manhã (entre 9h e 10h). Processo andou roda junto com a leitura diária do Diário, todo dia; a tarefa que nasce no fim de semana vence na segunda.',
  },
  {
    titulo: 'Onde a tarefa aparece',
    texto: 'Em Tarefas, no card do credor e no sino de quem recebe.',
  },
  {
    titulo: 'Credor sem dono',
    texto: 'Credor sem dono, ou com dono inativo, gera tarefa para a gestão.',
  },
  {
    titulo: 'Dados de exemplo',
    texto: 'Os credores e operações de exemplo ficam de fora.',
  },
  {
    titulo: 'Credores antigos',
    texto:
      'Para os credores que já existiam quando as regras foram instaladas, a contagem de dias começa na instalação, e não no dia em que entraram na etapa.',
  },
];
