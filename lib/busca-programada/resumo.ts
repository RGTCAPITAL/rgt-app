import type { SupabaseClient } from '@supabase/supabase-js';

import { lerListasIA } from '@/lib/prospeccao/listas-ia';
import { lerEmLotes, lerTudo } from '@/lib/regras/executar';
import { CAMPOS_BANCO, type LinhaBanco } from '@/lib/triagem/fila-leitura';
import { buscaSchema, SEM_ASSUNTO, type Busca } from './busca';
import { doDevedor } from './rodar';

/** O que a página Busca programada mostra de cada busca. Só lê. */

export type VezDaBusca = {
  status: 'rodando' | 'feita' | 'erro';
  parou: string | null;
  erro: string | null;
  encontrados: number;
  lidos: number;
  vale_ligar: number;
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

/** Já olhados, do devedor e tribunal pedidos, que o Diário não diz sobre o que são. */
async function contarSemAssunto(sb: SupabaseClient, b: Busca): Promise<number | null> {
  try {
    const linhas = await lerTudo<LinhaBanco>('sem assunto', (de, ate) => {
      let q = sb
        .from('prospeccao_precatorios')
        .select(CAMPOS_BANCO)
        .not('olhada_em', 'is', null)
        .eq('assuntos', '{}');
      if (b.tribunais.length > 0) q = q.in('tribunal', b.tribunais);
      return q.order('id').range(de, ate).returns<LinhaBanco[]>();
    });
    return linhas.filter((l) => doDevedor(l, b.devedores)).length;
  } catch (e) {
    console.error('[buscas] sem assunto:', e);
    return null;
  }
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
      const { assuntos } = campos.data;
      const pedeAssunto = assuntos.length > 0 && !assuntos.includes(SEM_ASSUNTO);
      const [ultima, ids, semAssunto] = await Promise.all([
        sb
          .from('busca_execucoes')
          .select('status, parou, erro, encontrados, lidos, vale_ligar, iniciada_em, terminada_em')
          .eq('busca_id', b.id)
          .order('iniciada_em', { ascending: false })
          .limit(1)
          .maybeSingle<VezDaBusca>(),
        idsDaBusca(sb, b.id),
        pedeAssunto ? contarSemAssunto(sb, campos.data) : null,
      ]);
      if (ultima.error) throw new Error(`vezes da busca: ${ultima.error.message}`);
      const daqui = listas.filter((i) => ids.has(i.id));
      return {
        id: b.id,
        ativa: b.ativa,
        proximaEm: b.proxima_em,
        campos: campos.data,
        ultima: ultima.data,
        prontos: daqui.filter((i) => i.visao === 'prontos').length,
        semTelefone: daqui.filter((i) => i.visao === 'sem-telefone').length,
        semAssunto,
      };
    }),
  );
  return telas.filter((t) => t !== null);
}
