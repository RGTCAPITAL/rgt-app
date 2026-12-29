import { revalidatePath } from 'next/cache';
import type { createClient } from '@/lib/supabase/server';
import { idsAConcluir } from '@/lib/fluxo/concluir-tarefas';
import { analistaPadrao, comQuemFica, tarefasQueFecham } from '@/lib/fluxo/mudar-etapa';
import { TAREFA } from '@/lib/fluxo/passagens';
import { indiceEtapa, labelEtapa, type Etapa } from '@/lib/workflow';

/**
 * A mudança de etapa feita pela gestão ("Mudar etapa", reabrir, corrigir dados).
 * As passagens de quem trabalha na operação ficam em fluxo-actions.ts.
 *
 * Só para o servidor, e sem 'use server' de propósito: estas funções não
 * conferem quem chama, então não podem virar endpoint do navegador.
 */

type Supa = Awaited<ReturnType<typeof createClient>>;

export type OpParaMover = {
  etapa_atual: string;
  preco_aceito: boolean | null;
  preco_proposto: number | null;
  cedente_nome: string;
  juridico_id: string | null;
  juridico: { ativo: boolean } | null;
};

export type Movida =
  /** `semObservacao`: a etapa mudou, mas o texto não entrou no Histórico. */
  { ok: true; semObservacao?: true } | { ok: false; error: string };

export function lerParaMover(supabase: Supa, operacaoId: string) {
  return supabase
    .from('operacoes')
    .select(
      'etapa_atual, preco_aceito, preco_proposto, cedente_nome, juridico_id, juridico:usuarios!operacoes_juridico_id_fkey(ativo)',
    )
    .eq('id', operacaoId)
    .single<OpParaMover>();
}

/** Advogado com a conta desativada não recebe: a tela pede para escolher outro. */
export function advogadoAtivo(op: OpParaMover): string | null {
  return op.juridico?.ativo ? op.juridico_id : null;
}

/** Grava a etapa nova, com quem a operação fica e as tarefas. As regras ficam em quem chama. */
export async function mover(
  supabase: Supa,
  userId: string,
  operacaoId: string,
  op: OpParaMover,
  novaEtapa: Etapa,
  obsTrim: string,
  {
    pedidoDoJuridico = false,
    campos = {},
    lidaEm,
    descricaoTarefa,
  }: {
    pedidoDoJuridico?: boolean;
    /** Outros dados gravados junto com a etapa: ou muda tudo, ou nada. */
    campos?: Record<string, unknown>;
    /** `updated_at` de quando a tela abriu: não grava por cima de outra mudança. */
    lidaEm?: string;
    /** O que a tarefa de quem recebe diz; sem isto, a observação. */
    descricaoTarefa?: string;
  } = {},
): Promise<Movida> {
  // Voltar pra Precificação ou Aceite desfaz a resposta do credor: a
  // proposta vai ser refeita ou reenviada, então "aceito" não vale mais (o
  // Renato viu o valor aceito continuar lá na reunião de 03/12/2026). O preço
  // proposto fica, pra servir de ponto de partida.
  const voltando =
    indiceEtapa(novaEtapa) >= 0 && indiceEtapa(novaEtapa) < indiceEtapa(op.etapa_atual);
  // A etapa nova diz com quem a operação fica (achado 21 de 23/12).
  const advogado = advogadoAtivo(op);
  const fica = comQuemFica(novaEtapa, {
    juridicoId: advogado,
    pedidoDoJuridico,
    analistaId:
      novaEtapa === 'analise_investimento' ? await quemDecideACompra(supabase, operacaoId) : null,
  });
  const update: Record<string, unknown> = {
    ...campos,
    etapa_atual: novaEtapa,
    responsavel_atual_id: fica.responsavel,
  };
  if (voltando && (novaEtapa === 'precificacao' || novaEtapa === 'aceite')) {
    update.preco_aceito = null;
  }
  if (novaEtapa === 'due_diligence_juridica') update.juridico_id = advogado;

  // A etapa de onde sai vai no filtro: com duas pessoas na mesma tela, a segunda
  // não desfaz o que a primeira acabou de mudar.
  let gravar = supabase
    .from('operacoes')
    .update(update)
    .eq('id', operacaoId)
    .eq('etapa_atual', op.etapa_atual);
  if (lidaEm) gravar = gravar.eq('updated_at', lidaEm);
  const { data: mudou, error: updateError } = await gravar.select('id');

  if (updateError) return { ok: false, error: updateError.message };
  if (!mudou?.length) {
    return {
      ok: false,
      error: lidaEm
        ? 'A operação mudou agora há pouco. Atualize a página.'
        : 'A operação mudou de etapa agora há pouco. Atualize a página.',
    };
  }

  let semObservacao = false;
  if (obsTrim) {
    const { error: obsError } = await supabase
      .from('etapas_operacao')
      .update({ observacao: obsTrim })
      .eq('operacao_id', operacaoId)
      .is('saiu_em', null);
    if (obsError) {
      // etapa foi trocada; observação é bônus — logamos mas não falhamos
      console.error('Falha ao gravar observação da nova etapa:', obsError.message);
      semObservacao = true;
    }
  }

  // A etapa já mudou: daqui para baixo falha só vai para o log.
  const { data: tarefas } = await supabase
    .from('tarefas')
    .select('id, titulo, destinatario_id')
    .eq('operacao_id', operacaoId)
    .in('status', ['pendente', 'em_andamento'])
    .returns<{ id: string; titulo: string; destinatario_id: string | null }[]>();
  const abertas = tarefas ?? [];
  const fechar = idsAConcluir(abertas, tarefasQueFecham(op.etapa_atual, novaEtapa));
  if (fechar.length) {
    const { error } = await supabase
      .from('tarefas')
      .update({
        status: 'concluida',
        concluida_em: new Date().toISOString(),
        concluida_por_id: userId,
      })
      .in('id', fechar);
    if (error) console.error('[etapa] falha ao concluir tarefas:', error.message);
  }

  // Advogado e analista sabem pela tarefa (o banco avisa no sino).
  const jaTem = abertas.some(
    (t) => t.destinatario_id === fica.responsavel && t.titulo.startsWith(`${fica.tarefa}:`),
  );
  if (fica.tarefa && !jaTem) {
    const { error } = await supabase.from('tarefas').insert({
      operacao_id: operacaoId,
      titulo: `${fica.tarefa}: ${op.cedente_nome}`,
      descricao:
        descricaoTarefa ?? (obsTrim || `A operação foi movida para ${labelEtapa(novaEtapa)}.`),
      criado_por_id: userId,
      destinatario_id: fica.responsavel,
    });
    if (error) console.error('[etapa] falha ao criar a tarefa:', error.message);
  }

  revalidatePath(`/operacoes/${operacaoId}`);
  revalidatePath('/operacoes');
  revalidatePath('/tarefas');
  return semObservacao ? { ok: true, semObservacao } : { ok: true };
}

/** Quem recebeu a última análise desta operação; sem ele, o padrão da tela. */
async function quemDecideACompra(supabase: Supa, operacaoId: string): Promise<string | null> {
  const [{ data: ultima }, { data: admins }] = await Promise.all([
    supabase
      .from('tarefas')
      .select('destinatario_id')
      .eq('operacao_id', operacaoId)
      .like('titulo', `${TAREFA.analise}:%`)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ destinatario_id: string | null }>(),
    supabase
      .from('usuarios')
      .select('id, nome, perfil:perfis!inner(slug)')
      .eq('ativo', true)
      .eq('perfil.slug', 'admin')
      .order('nome')
      .returns<{ id: string; nome: string | null }[]>(),
  ]);
  const ativos = admins ?? [];
  return ativos.find((a) => a.id === ultima?.destinatario_id)?.id ?? analistaPadrao(ativos);
}
