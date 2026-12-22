import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { ComoFunciona, type TopicoAjuda } from '@/components/ui/como-funciona';
import { SectionHero } from '@/components/ui/section-hero';
import { DEF_SERIES, SERIES } from '@/lib/indices/series';
import { IndicesPainel, type ResumoSerie } from './indices-painel';
import { hojeEmSaoPaulo } from '@/lib/datas';

export default async function IndicesPage() {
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

  if (role !== 'admin' && role !== 'gestao') {
    return (
      <div className="mx-auto max-w-2xl">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          Apenas admin ou gestão pode ver os índices econômicos.
        </div>
      </div>
    );
  }

  type LinhaResumo = {
    serie: string;
    total: number;
    primeira_competencia: string | null;
    ultima_competencia: string | null;
    ultimo_valor: number | null;
    tem_numero_indice: boolean;
    coletado_em: string | null;
  };

  // Agrega no banco: puxar as linhas e contar em JS esbarraria no limite
  // default de 1000 do PostgREST e mostraria número errado.
  const { data: agregado } = await supabase.rpc('resumo_indices_economicos');
  const linhas = (agregado ?? []) as unknown as LinhaResumo[];

  const porSerie = new Map(linhas.map((a) => [a.serie, a]));

  const resumos: ResumoSerie[] = SERIES.map((s) => {
    const a = porSerie.get(s);
    return {
      serie: s,
      label: DEF_SERIES[s].label,
      usoNoCalculo: DEF_SERIES[s].usoNoCalculo,
      sgs: DEF_SERIES[s].sgs,
      total: a?.total ?? 0,
      primeiraCompetencia: a?.primeira_competencia ?? null,
      ultimaCompetencia: a?.ultima_competencia ?? null,
      ultimoValor: a?.ultimo_valor ?? null,
      temNumeroIndice: a?.tem_numero_indice ?? false,
      coletadoEm: a?.coletado_em ?? null,
    };
  });

  return (
    <div>
      {/* Os dois parágrafos cinza do rodapé foram para o "Como funciona"
          (22/12/2026). */}
      <SectionHero
        title="Índices econômicos"
        subtitle="Séries do BCB e IBGE para corrigir valores."
        tom="ardosia"
      >
        <ComoFunciona sobreCor topicos={TOPICOS_INDICES} />
      </SectionHero>

      {/* hojeIso vem do servidor de propósito: `new Date()` num componente
          cliente roda no fuso do navegador e pode discordar do servidor na
          virada do mês — justamente quando o aviso de frescor mais importa. */}
      <IndicesPainel resumos={resumos} hojeIso={hojeEmSaoPaulo()} />
    </div>
  );
}

const TOPICOS_INDICES: TopicoAjuda[] = [
  {
    titulo: 'Sincronização',
    texto:
      'Automática, todo dia às 12h (horário de Brasília), com carga completa nos dois primeiros dias do mês para pegar revisão de valor antigo. O botão "Sincronizar" serve para forçar na hora.',
  },
  {
    titulo: 'Mês em curso',
    texto:
      'É sempre descartado: a série da Selic devolve o mês corrente ainda acumulando, e gravá-lo faria a correção sair a menor.',
  },
  {
    titulo: 'Número-índice (IPCA)',
    texto:
      'Onde há número-índice, o fator vira uma divisão só, porque encadear variações arredondadas acumula erro em créditos antigos.',
  },
  {
    titulo: 'Série atrasada',
    texto:
      'Se uma série fica atrasada demais, a precificação recusa o cálculo. O aviso aparece nesta tela antes disso.',
  },
];
