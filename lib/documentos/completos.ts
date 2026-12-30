import type { SupabaseClient } from '@supabase/supabase-js';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { ehTarefaDeDocumentos, tarefasProntasParaFechar } from '@/lib/tarefas/pendencias';
import { itensDoBloco, situacaoBloco } from './blocos';

type OpDocumentos = {
  tipo: string;
  cedente_estado_civil: string | null;
  cedente_data_nascimento: string | null;
};

/** Os dois checklists que travam a DD fiscal, pelos tipos de documento já anexados. */
export function checklists(op: OpDocumentos, tipos: ReadonlySet<string>) {
  const ctx = {
    tipoAtivo: op.tipo,
    estadoCivil: op.cedente_estado_civil,
    dataNascimento: op.cedente_data_nascimento,
    hojeIso: hojeEmSaoPaulo(),
  };
  const itens = itensDoBloco('certidoes', ctx);
  const certidoes = situacaoBloco(itens, tipos);
  return {
    cedenteCompleto: situacaoBloco(itensDoBloco('cedente', ctx), tipos).completo,
    certidoesCompletas: certidoes.completo,
    certidoesFaltando: certidoes.obrigatoriosTotal - certidoes.obrigatoriosEnviados,
    /** As linhas obrigatórias ainda sem arquivo. */
    certidoesSemArquivo: itens
      .filter((i) => i.obrigatorio && !tipos.has(i.tipo))
      .map((i) => i.tipo),
  };
}

/**
 * Achado 15 de 22/12: "Pedir os documentos ao credor" e "Certidões e Serasa"
 * ficavam em Pendências com o checklist já completo, até alguém andar a
 * etapa. Depois de cada documento registrado, fecha as que ficaram prontas.
 *
 * Nunca derruba quem chama: o documento já foi gravado, falha só vai pro log.
 * Com o login da pessoa, a RLS só deixa fechar quem criou a tarefa, a quem ela
 * foi endereçada, ou admin e gestão; o que ela barrar fica aberto, e a lista de
 * Pendências mostra "pronta para fechar" com o botão "Marcar feita".
 */
export async function fecharTarefasDeDocumentos(
  sb: SupabaseClient,
  operacaoId: string,
  userId: string | null,
): Promise<void> {
  try {
    const { data: abertas, error: erroLeitura } = await sb
      .from('tarefas')
      .select('id, titulo')
      .eq('operacao_id', operacaoId)
      .in('status', ['pendente', 'em_andamento'])
      .returns<{ id: string; titulo: string }[]>();
    if (erroLeitura) throw erroLeitura;
    const deDocumentos = (abertas ?? []).filter((t) => ehTarefaDeDocumentos(t.titulo));
    // Sem tarefa de documentos aberta, nem confere o checklist.
    if (deDocumentos.length === 0) return;

    const [{ data: op, error: erroOp }, { data: docs, error: erroDocs }] = await Promise.all([
      sb
        .from('operacoes')
        .select('tipo, cedente_estado_civil, cedente_data_nascimento')
        .eq('id', operacaoId)
        .single<OpDocumentos>(),
      sb
        .from('documentos')
        .select('tipo')
        .eq('operacao_id', operacaoId)
        .returns<{ tipo: string }[]>(),
    ]);
    if (erroOp ?? erroDocs) throw erroOp ?? erroDocs;
    if (!op) return;
    const ids = tarefasProntasParaFechar(
      deDocumentos,
      checklists(op, new Set((docs ?? []).map((d) => d.tipo))),
    );
    if (ids.length === 0) return;

    const { error } = await sb
      .from('tarefas')
      .update({
        status: 'concluida',
        concluida_em: new Date().toISOString(),
        concluida_por_id: userId,
      })
      .in('id', ids);
    if (error) throw error;
  } catch (e) {
    console.error(
      '[documentos] não fechou a tarefa de documentos',
      operacaoId,
      e instanceof Error ? e.message : e,
    );
  }
}
