import type { SupabaseClient } from '@supabase/supabase-js';

import { lerListasIA } from '@/lib/prospeccao/listas-ia';
import { lerEmLotes, lerTudo } from '@/lib/regras/executar';
import { buscaSchema, type Busca } from './busca';

/** O que a página Busca programada mostra de cada busca. Só lê. */

export type VezDaBusca = {
  status: 'rodando' | 'feita' | 'erro';
  parou: string | null;
  erro: string | null;
  encontrados: number;
  lidos: number;
  vale_ligar: number;
  gasto_usd: number;
  iniciada_em: string;
  terminada_em: string | null;
};

export type BuscaDaTela = {
  id: string;
  ativa: boolean;
  /** null = não roda mais (era uma vez só). */
  proximaEm: string | null;
  campos: Busca;
  ultima: VezDaBusca | null;
  /** Aprovados que esta busca trouxe e ainda esperam a gestão. */
  prontos: number;
  semTelefone: number;
  /** Com assunto pedido: quantos do mesmo devedor o Diário não diz sobre o que são. */
  semAssunto: number | null;
};

/** Os processos que uma busca trouxe, em todas as vezes que rodou. */
export async function idsDaBusca(sb: SupabaseClient, buscaId: string): Promise<Set<string>> {
  const vezes = await lerTudo<{ id: string }>('vezes da busca', (a, b) =>
    sb.from('busca_execucoes').select('id').eq('busca_id', buscaId).order('id').range(a, b),
  );
  const linhas = await lerEmLotes<{ prospeccao_id: string }>(
    'processos da busca',
    vezes.map((v) => v.id),
    (lote, a, b) =>
      sb
        .from('busca_processos')
        .select('execucao_id, prospeccao_id')
        .in('execucao_id', lote)
        .order('execucao_id')
        .order('prospeccao_id')
        .range(a, b),
  );
  return new Set(linhas.map((l) => l.prospeccao_id));
}

async function contarSemAssunto(sb: SupabaseClient, b: Busca): Promise<number | null> {
  let q = sb
    .from('prospeccao_precatorios')
    .select('id', { count: 'exact', head: true })
    .not('olhada_em', 'is', null)
    .eq('assuntos', '{}');
  q = b.devedor === 'alagoas' ? q.eq('tribunal', 'TJAL') : q.eq('esfera', 'Federal');
  if (b.devedor === 'inss') q = q.ilike('ente_devedor_nome', '%SEGURO SOCIAL%');
  if (b.devedor === 'uniao') q = q.ilike('ente_devedor_nome', 'UNI%');
  if (b.tribunais.length > 0) q = q.in('tribunal', b.tribunais);
  const { count, error } = await q;
  if (error) console.error('[buscas] sem assunto:', error.message);
  return error ? null : count;
}

export async function lerBuscas(sb: SupabaseClient): Promise<BuscaDaTela[]> {
  const { data, error } = await sb
    .from('buscas_programadas')
    .select('id, ativa, proxima_em, campos')
    .order('created_at', { ascending: false })
    .returns<{ id: string; ativa: boolean; proxima_em: string | null; campos: unknown }[]>();
  if (error) throw new Error(`buscas: ${error.message}`);
  if (data.length === 0) return [];
  const listas = await lerListasIA(sb);
  const telas = await Promise.all(
    data.map(async (b) => {
      const campos = buscaSchema.safeParse(b.campos);
      if (!campos.success) {
        console.error('[buscas] campos inválidos:', b.id);
        return null;
      }
      const [ultima, ids, semAssunto] = await Promise.all([
        sb
          .from('busca_execucoes')
          .select(
            'status, parou, erro, encontrados, lidos, vale_ligar, gasto_usd, iniciada_em, terminada_em',
          )
          .eq('busca_id', b.id)
          .order('iniciada_em', { ascending: false })
          .limit(1)
          .maybeSingle<VezDaBusca>(),
        idsDaBusca(sb, b.id),
        campos.data.assunto ? contarSemAssunto(sb, campos.data) : null,
      ]);
      if (ultima.error) throw new Error(`vezes da busca: ${ultima.error.message}`);
      const daqui = listas.filter((i) => ids.has(i.id));
      return {
        id: b.id,
        ativa: b.ativa,
        proximaEm: b.proxima_em,
        campos: campos.data,
        ultima: ultima.data && { ...ultima.data, gasto_usd: Number(ultima.data.gasto_usd) },
        prontos: daqui.filter((i) => i.visao === 'prontos').length,
        semTelefone: daqui.filter((i) => i.visao === 'sem-telefone').length,
        semAssunto,
      };
    }),
  );
  return telas.filter((t) => t !== null);
}
