import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { andarDepois, diarioParadoAte } from '@/lib/conferencia/andar';
import { carregarConferencia, carregarItens } from '@/lib/conferencia/carregar';
import {
  SITUACAO_TEXTO,
  SITUACOES,
  VAI_PRO_BANCO,
  type Fatia,
  type Situacao,
} from '@/lib/conferencia/tipos';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { resolverPaginacao } from '@/lib/prospeccao/filtros-banco';
import { SectionHero } from '@/components/ui/section-hero';
import { CARTAO_VIVO } from '@/components/ui/tons';
import { cn } from '@/lib/utils';
import { CAMINHO, COR, fmtBRL, fmtDataHora, fmtHora, fmtNum, type Chave } from '../textos';
import { Acompanhar } from './acompanhar';
import { Apagar, BaixarPlanilha, MandarParaBanco, TentarDeNovo } from './botoes';
import { Resultado } from './resultado';

/** Quem está com a página aberta faz a conferência andar (andarDepois). */
export const maxDuration = 300;

const ZERO: Fatia = { qtd: 0, soma: 0 };
const CHAVES: readonly string[] = [...SITUACOES, 'pendente', 'erro'];

type Busca = { situacao?: string; q?: string; pagina?: string; por?: string };

export default async function ResultadoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  // ?q=a&q=b chega como lista: vale o primeiro.
  const sp: Busca = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]),
  );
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
  if (role !== 'admin' && role !== 'gestao') notFound();

  const c = await carregarConferencia(supabase, id);
  if (!c) notFound();
  const caminho = `${CAMINHO}/${c.id}`;

  if (c.status === 'montando')
    return (
      <div className="space-y-6">
        <SectionHero title={c.nome} tom="banco" voltarHref={CAMINHO} />
        <p className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          Esta planilha não terminou de subir. Apague e suba de novo.
        </p>
        <Apagar id={c.id} nome={c.nome} />
      </div>
    );

  const situacao = CHAVES.includes(sp.situacao ?? '') ? (sp.situacao as Chave) : undefined;
  const q = sp.q?.trim() ?? '';
  const { pagina, porPagina } = resolverPaginacao(sp.pagina, sp.por);
  const { itens, total } = await carregarItens(supabase, c.id, {
    situacao,
    q: q || undefined,
    pagina,
    porPagina,
  });
  // Página depois da última (o filtro mudou, ou a lista andou): volta para a 1.
  if (itens.length === 0 && total > 0 && pagina > 1) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (v && k !== 'pagina') p.set(k, v);
    redirect(`${caminho}?${p}`);
  }

  const fatia = (s: Chave) => c.porSituacao[s] ?? ZERO;
  const pendentes = fatia('pendente').qtd;
  const erros = fatia('erro').qtd;
  const conferidos = c.total.qtd - pendentes - erros;
  const andando = c.status === 'andando';
  // Antes de andarDepois: ela pega a vez e o descanso deixa de aparecer.
  const paradoAte = andando ? await diarioParadoAte() : null;
  if (andando) andarDepois();

  return (
    // Nome de arquivo comprido e sem espaço quebra a linha em vez de vazar.
    <div className="space-y-6 [overflow-wrap:anywhere]">
      <SectionHero
        title={c.nome}
        subtitle={`${fmtNum(c.total.qtd)} ${c.total.qtd === 1 ? 'linha' : 'linhas'}, ${fmtBRL(c.total.soma)}`}
        kicker={`${c.criadaPor ? `${c.criadaPor}, ` : ''}${fmtDataHora(c.criadaEm)}`}
        tom="banco"
        voltarHref={CAMINHO}
        action={
          <div className="flex flex-col gap-2 sm:flex-row">
            <BaixarPlanilha
              href={`${caminho}/planilha`}
              faltam={andando ? pendentes : 0}
              total={c.total.qtd}
            />
            <MandarParaBanco
              id={c.id}
              faltam={andando ? pendentes : 0}
              opcoes={VAI_PRO_BANCO.map((s) => ({ situacao: s, ...(fatia(s).mandar ?? ZERO) }))}
            />
          </div>
        }
      />

      {andando && (
        <Acompanhar
          conferidos={conferidos}
          pendentes={pendentes}
          total={c.total.qtd}
          paradoAte={paradoAte && fmtHora(paradoAte)}
        />
      )}

      {erros > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="flex gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Em {fmtNum(erros)} {erros === 1 ? 'linha' : 'linhas'} o Diário não respondeu.{' '}
              <Link
                href={`${caminho}?situacao=erro`}
                scroll={false}
                className="font-medium underline underline-offset-2"
              >
                Ver quais
              </Link>
            </span>
          </span>
          <TentarDeNovo id={c.id} />
        </div>
      )}

      <nav
        aria-label="Filtrar por situação"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4"
      >
        {SITUACOES.filter((s) => s !== 'outro_tribunal' || fatia(s).qtd > 0).map((s) => (
          <Cartao
            key={s}
            situacao={s}
            fatia={fatia(s)}
            ativo={s === situacao}
            href={s === situacao ? caminho : `${caminho}?situacao=${s}`}
          />
        ))}
      </nav>
      <p className="text-sm text-neutral-700">
        O Diário começa por volta de janeiro de 2025, e a venda feita só no papel não sai nele.
        Pergunte ao credor na primeira conversa.
      </p>

      <Resultado
        itens={itens}
        total={total}
        situacao={situacao}
        q={q}
        pagina={pagina}
        porPagina={porPagina}
        hoje={hojeEmSaoPaulo()}
      />

      <div className="flex justify-end">
        <Apagar id={c.id} nome={c.nome} />
      </div>
    </div>
  );
}

function Cartao({
  situacao,
  fatia,
  ativo,
  href,
}: {
  situacao: Situacao;
  fatia: Fatia;
  ativo: boolean;
  href: string;
}) {
  const { rotulo, explica } = SITUACAO_TEXTO[situacao];
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={ativo ? 'true' : undefined}
      className={cn(
        'flex flex-col rounded-xl border bg-white p-4 shadow-sm',
        CARTAO_VIVO,
        ativo
          ? 'border-[#2f5fe3] ring-1 ring-[#2f5fe3] hover:border-[#2f5fe3]'
          : 'border-neutral-200',
      )}
    >
      <span className="flex items-center gap-2">
        <span className={cn('size-2.5 shrink-0 rounded-full', COR[situacao].ponto)} />
        <span className="text-sm font-semibold text-neutral-900">{rotulo}</span>
        <span className="ml-auto shrink-0 text-2xl font-semibold text-neutral-950 tabular-nums">
          {fmtNum(fatia.qtd)}
        </span>
      </span>
      <span className="mt-1 text-sm font-medium text-neutral-800 tabular-nums">
        {fmtBRL(fatia.soma)}
      </span>
      <span className="mt-1 text-sm text-neutral-600">{explica}</span>
    </Link>
  );
}
