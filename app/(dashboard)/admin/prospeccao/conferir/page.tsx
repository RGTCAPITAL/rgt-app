import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ChevronRight, FileSpreadsheet } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { conferenciaDisponivel, listarConferencias } from '@/lib/conferencia/carregar';
import { SITUACOES, type ResumoConferencia } from '@/lib/conferencia/tipos';
import { ComoFunciona } from '@/components/ui/como-funciona';
import { SectionHero } from '@/components/ui/section-hero';
import { EnviarPlanilha } from './enviar-planilha';
import { Etiqueta } from './etiqueta';
import { CAMINHO, fmtDataHora, fmtNum } from './textos';

/** O clique em "Conferir" já começa a consultar, e a consulta usa o tempo desta rota. */
export const maxDuration = 300;

export default async function ConferirPlanilhaPage() {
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

  if (role !== 'admin' && role !== 'gestao')
    return <Aviso>Sem permissão para ver esta página.</Aviso>;
  if (!(await conferenciaDisponivel(supabase)))
    return <Aviso>Esta função ainda não está ligada. Tente mais tarde.</Aviso>;

  // Se a lista falhar, dá para enviar assim mesmo.
  const conferidas = await listarConferencias(supabase).catch((e: unknown) => {
    console.error('[conferencia] lista:', e);
    return null;
  });

  return (
    <div className="space-y-6">
      <SectionHero
        title="Conferir planilha"
        subtitle="Descubra quais precatórios já foram vendidos."
        tom="banco"
        voltarHref="/admin/prospeccao"
      >
        <ComoFunciona
          sobreCor
          topicos={[
            {
              titulo: '1. Suba a lista',
              texto: 'Uma planilha com o número de cada precatório. Por enquanto, só de Alagoas.',
            },
            {
              titulo: '2. A plataforma procura cada número no Diário',
              texto:
                'É no Diário que o Tribunal publica quando registra uma venda. Pode fechar a página: o sino avisa quando terminar.',
            },
            {
              titulo: '3. Veja quem não tem sinal de venda',
              texto: 'Baixe a planilha preenchida ou mande para o Banco os que dá para comprar.',
            },
            {
              titulo: 'O que não aparece',
              texto:
                'A venda feita só no papel, sem avisar o Tribunal, não sai no Diário. E o Diário começa por volta de janeiro de 2025. Por isso, pergunte ao credor na primeira conversa.',
            },
          ]}
        />
      </SectionHero>

      <EnviarPlanilha />

      <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
        <h2 className="border-b border-neutral-100 px-5 py-4 text-base font-semibold text-neutral-900">
          Planilhas conferidas
        </h2>
        {conferidas === null ? (
          <p className="px-5 py-6 text-sm text-red-700">
            Não consegui ler as planilhas agora. Atualize a página em um minuto.
          </p>
        ) : conferidas.length === 0 ? (
          <p className="px-5 py-6 text-sm text-neutral-700">
            Nenhuma ainda. A primeira que você subir aparece aqui.
          </p>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {conferidas.map((c) => (
              <Conferida key={c.id} c={c} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Conferida({ c }: { c: ResumoConferencia }) {
  const pendentes = c.porSituacao.pendente?.qtd ?? 0;
  const erros = c.porSituacao.erro?.qtd ?? 0;
  return (
    <li>
      <Link
        href={`${CAMINHO}/${c.id}`}
        className="flex items-center gap-3 px-5 py-4 transition-colors hover:bg-neutral-50"
      >
        <FileSpreadsheet className="size-5 shrink-0 self-start text-neutral-400" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-neutral-900">{c.nome}</div>
          <div className="mt-0.5 text-sm text-neutral-600">
            {c.criadaPor && `${c.criadaPor}, `}
            {fmtDataHora(c.criadaEm)}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {c.status === 'andando' ? (
              <span className="rounded-full bg-[#eef3ff] px-2 py-0.5 text-xs font-medium text-[#2f5fe3] tabular-nums">
                Conferindo: {fmtNum(c.total.qtd - pendentes - erros)} de {fmtNum(c.total.qtd)}
              </span>
            ) : (
              [...SITUACOES, 'erro' as const].map((s) => {
                const qtd = c.porSituacao[s]?.qtd ?? 0;
                return qtd > 0 && <Etiqueta key={s} situacao={s} qtd={fmtNum(qtd)} />;
              })
            )}
          </div>
        </div>
        <ChevronRight className="size-4 shrink-0 text-neutral-400" aria-hidden />
      </Link>
    </li>
  );
}

function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl">
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        {children}
      </div>
    </div>
  );
}
