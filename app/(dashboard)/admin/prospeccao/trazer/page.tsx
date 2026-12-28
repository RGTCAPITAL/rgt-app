import Link from 'next/link';
import { redirect } from 'next/navigation';
import { FileSpreadsheet, Moon, Newspaper, Plug, UserSearch } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';
import { veBanco } from '@/lib/auth/perfis';
import { TRIBUNAIS_DJEN } from '@/lib/djen/tribunais';
import { SectionHero } from '@/components/ui/section-hero';
import { ICONE } from '@/components/ui/tons';
import { BuscaDiario } from '../busca-diario';
import { ImportForm } from '../importar/import-form';
import { CartaoBuscaNome } from '../cartao-busca-nome';
import { diaCurto } from '../topo-banco';

type Fonte = 'diario' | 'planilha' | 'nome';

/**
 * Trazer processos para o banco (redesign de 16/12/2026). Junta as formas de
 * pôr processo no banco que antes ficavam em abas no topo dele: o robô já traz
 * o Diário toda noite, isto aqui é pro que foge da rotina.
 */
export default async function TrazerProcessosPage({
  searchParams,
}: {
  searchParams: Promise<{ fonte?: string }>;
}) {
  const sp = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: usuario } = await supabase
    .from('usuarios')
    .select('perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ perfil: { slug: string } | null }>();
  const role = usuario?.perfil?.slug;

  if (!role || !veBanco(role)) {
    return (
      <div className="mx-auto max-w-2xl">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          Sem permissão pra ver o banco de processos.
        </div>
      </div>
    );
  }

  // Mesmas regras de antes: planilha só admin e gestão; busca por nome segue o
  // gate da página buscar-por-nome (o broker é quem recebe nome por WhatsApp).
  const pode: Record<Fonte, boolean> = {
    diario: true,
    planilha: role === 'admin' || role === 'gestao',
    nome: ['admin', 'gestao', 'broker'].includes(role),
  };
  const pedida = sp.fonte as Fonte | undefined;
  const fonte: Fonte = pedida && pedida in pode && pode[pedida] ? pedida : 'diario';

  const fontes: {
    key: Fonte;
    titulo: string;
    texto: string;
    icone: typeof Newspaper;
  }[] = [
    {
      key: 'diario',
      titulo: 'Buscar no Diário',
      texto: 'Escolha tribunal, palavras e datas.',
      icone: Newspaper,
    },
    {
      key: 'planilha',
      titulo: 'Importar planilha',
      texto: 'Lista do tribunal, em Excel (.xlsx).',
      icone: FileSpreadsheet,
    },
    {
      key: 'nome',
      titulo: 'Procurar pelo nome',
      texto: 'Veja se um nome vira precatório.',
      icone: UserSearch,
    },
  ];

  const entradas = await ultimasEntradas(supabase);

  return (
    <div className="space-y-6">
      <SectionHero
        title="Trazer processos para o banco"
        subtitle="O robô já traz o Diário toda noite."
        tom="banco"
        voltarHref="/admin/prospeccao"
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="space-y-6">
          <div>
            <div className="mb-2 text-xs font-semibold tracking-wide text-neutral-500 uppercase">
              De onde trazer
            </div>
            <nav className="space-y-3">
              {fontes
                .filter((f) => pode[f.key])
                .map((f) => {
                  const ativa = f.key === fonte;
                  const Icone = f.icone;
                  return (
                    <Link
                      key={f.key}
                      href={`/admin/prospeccao/trazer?fonte=${f.key}`}
                      aria-current={ativa ? 'page' : undefined}
                      className={cn(
                        'flex gap-3 rounded-xl border bg-white p-4 transition',
                        ativa
                          ? 'border-neutral-900 ring-1 ring-neutral-900'
                          : 'border-neutral-200 hover:border-neutral-300 hover:shadow-sm',
                      )}
                    >
                      <span
                        className={cn(
                          'flex size-9 shrink-0 items-center justify-center rounded-lg',
                          ativa ? ICONE.banco : 'bg-neutral-100 text-neutral-700',
                        )}
                      >
                        <Icone className="size-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-neutral-900">
                          {f.titulo}
                        </span>
                        <span className="mt-0.5 block text-sm text-neutral-700">{f.texto}</span>
                      </span>
                    </Link>
                  );
                })}
              {/* Ainda não existe: fica à vista pra todo mundo saber que vem. */}
              <div
                aria-disabled="true"
                className="flex gap-3 rounded-xl border border-dashed border-neutral-300 p-4"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-neutral-400">
                  <Plug className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-semibold text-neutral-600">
                    API do TJAL
                    <span className="rounded border border-neutral-200 px-1.5 text-xs font-medium text-neutral-500">
                      em breve
                    </span>
                  </span>
                  <span className="mt-0.5 block text-sm text-neutral-600">
                    Traz valor e ano da LOA junto.
                  </span>
                </span>
              </div>
            </nav>
          </div>

          {entradas.length > 0 && (
            <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
              <div className="border-b border-neutral-100 px-4 py-3 text-sm font-semibold text-neutral-900">
                Últimas entradas
              </div>
              <ul className="divide-y divide-neutral-100">
                {entradas.map((e) => (
                  <li key={e.lote}>
                    <Link
                      href={`/admin/prospeccao?lote=${encodeURIComponent(e.lote)}`}
                      className="flex items-start gap-3 px-4 py-3 hover:bg-neutral-50"
                    >
                      {e.tipo === 'robo' ? (
                        <Moon className="mt-0.5 size-4 shrink-0 text-neutral-400" />
                      ) : (
                        <FileSpreadsheet className="mt-0.5 size-4 shrink-0 text-neutral-400" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-neutral-900">
                          {e.titulo}
                        </span>
                        <span className="block text-sm text-neutral-600">{e.detalhe}</span>
                      </span>
                      <span className="text-sm font-semibold text-neutral-900 tabular-nums">
                        +{e.qtd.toLocaleString('pt-BR')}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>

        <div className="min-w-0">
          {fonte === 'diario' && <BuscaDiario tribunais={TRIBUNAIS_DJEN} />}
          {fonte === 'planilha' && <ImportForm embutido />}
          {fonte === 'nome' && <CartaoBuscaNome />}
        </div>
      </div>
    </div>
  );
}

type Entrada = {
  lote: string;
  tipo: 'robo' | 'planilha';
  titulo: string;
  detalhe: string;
  qtd: number;
  /** Pra ordenar robô e planilha juntos. */
  quando: string;
};

/**
 * O que entrou por último no banco, só leitura. Não há tabela de importações:
 * o robô conta por noite em `diario_coletas`; planilha é um `fonte_lote` em
 * `prospeccao_precatorios`. A busca manual no Diário grava no mesmo lote da
 * noite (`diario:<dia>`), então não aparece separada aqui.
 */
async function ultimasEntradas(
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<Entrada[]> {
  const [{ data: coletas }, { data: recentes }] = await Promise.all([
    supabase
      .from('diario_coletas')
      .select('dia, novos, status')
      .order('dia', { ascending: false })
      .limit(200)
      .returns<{ dia: string; novos: number | null; status: string }[]>(),
    supabase
      .from('prospeccao_precatorios')
      .select('fonte_lote, created_at')
      .not('fonte_lote', 'like', 'diario:%')
      .order('created_at', { ascending: false })
      .limit(500)
      .returns<{ fonte_lote: string; created_at: string }[]>(),
  ]);

  const noites = new Map<string, { novos: number; tribunais: number; fila: number }>();
  for (const c of coletas ?? []) {
    const n = noites.get(c.dia) ?? { novos: 0, tribunais: 0, fila: 0 };
    n.novos += c.novos ?? 0;
    n.tribunais += 1;
    if (c.status !== 'feito') n.fila += 1;
    noites.set(c.dia, n);
  }
  const robo: Entrada[] = [...noites.entries()].slice(0, 3).map(([dia, n]) => ({
    lote: `diario:${dia}`,
    tipo: 'robo',
    titulo: `Robô · noite de ${diaCurto(dia)}`,
    detalhe: `${n.tribunais} tribunais` + (n.fila > 0 ? ` · ${n.fila} ainda na fila` : ''),
    qtd: n.novos,
    quando: `${dia}T23:59:59`,
  }));

  // Lotes de planilha mais recentes; a contagem vem à parte (exata), porque a
  // amostra acima é limitada e cortaria lote grande.
  const lotes: { lote: string; quando: string }[] = [];
  for (const r of recentes ?? []) {
    if (lotes.some((l) => l.lote === r.fonte_lote)) continue;
    lotes.push({ lote: r.fonte_lote, quando: r.created_at });
    if (lotes.length === 3) break;
  }
  const planilhas: Entrada[] = await Promise.all(
    lotes.map(async (l) => {
      const { count } = await supabase
        .from('prospeccao_precatorios')
        .select('id', { count: 'exact', head: true })
        .eq('fonte_lote', l.lote);
      return {
        lote: l.lote,
        tipo: 'planilha' as const,
        titulo: l.lote.startsWith('conferida_') ? 'Planilha conferida' : l.lote,
        detalhe: `Planilha · ${diaCurto(l.quando.slice(0, 10))}`,
        qtd: count ?? 0,
        quando: l.quando,
      };
    }),
  );

  return [...robo, ...planilhas].sort((a, b) => b.quando.localeCompare(a.quando)).slice(0, 4);
}
