'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';
import { buscarDepois } from '@/lib/certidoes/buscar-depois';
import { certidoesDaOperacao } from '@/lib/certidoes/carregar';
import {
  conferenciaRecebida,
  linhaDaConferencia,
  semConferencia,
  travaDaConferencia,
  type Conferencia,
} from '@/lib/certidoes/conferencia';
import { travaDaEspera, travaDaRestricao } from '@/lib/certidoes/situacao';
import { carregarContextoFluxo, type OpFluxo } from '@/lib/fluxo/carregar';
import { atualizarOperacaoComo } from '@/lib/fluxo/gravar';
import { podeFazer, TAREFA, type Acao, type ContextoFluxo } from '@/lib/fluxo/passagens';
import { trocaDeAdvogado } from '@/lib/fluxo/trocar-advogado';
import { erroDataCartorio, instanteCartorio } from '@/lib/fluxo/cartorio';
import { fecharConclusao } from '@/lib/fluxo/resumo-investimento';
import { idsAConcluir, type Concluir } from '@/lib/fluxo/concluir-tarefas';

/**
 * As passagens da operação depois do aceite (regras em lib/fluxo/passagens.ts).
 *
 * Toda passagem faz, nesta ordem: confere a regra, grava o parecer (se houver),
 * muda etapa e/ou com quem está, conclui as tarefas que a passagem resolve e
 * cria a tarefa de quem recebe (o banco avisa no sino). O parecer vai primeiro
 * porque é a parte que a RLS mais restringe: se for recusado, nada mais muda.
 *
 * Sem comentário: o aviso de comentário vai pro dono, gestão e todos os admins
 * (7 pessoas hoje) e duplicaria o aviso da tarefa. O registro da passagem é a
 * tarefa (com o pedido ou a resposta), o parecer e o Histórico de etapas.
 */

type Result = { ok: true } | { ok: false; error: string };
type Supa = Awaited<ReturnType<typeof createClient>>;

type Passagem = {
  /** Muda a etapa; omitido = continua na mesma. */
  etapa?: string;
  /** Com quem fica; null = volta pro dono (estagiário). Omitido = não muda. */
  responsavel?: string | null;
  juridicoId?: string;
  /** Outros campos da operação gravados junto com a passagem. */
  campos?: Record<string, unknown>;
  parecer?: {
    tipo: 'juridico' | 'fiscal' | 'investimento';
    decisao: 'aprovado' | 'reprovado';
    texto: string;
    documentoId?: string | null;
  };
  tarefas?: { titulo: string; descricao?: string; para: string | { perfil: string } }[];
  /**
   * Tarefas do fluxo que esta passagem resolve (pelo começo do título), de
   * quem quer que sejam. 'todas' = a operação foi encerrada; 'tudo' = foi
   * finalizada e fecha também as tarefas criadas à mão (lib/fluxo/concluir-tarefas.ts).
   */
  concluir: Concluir;
};

async function preparar(
  operacaoId: string,
  acao: Acao,
): Promise<
  | { ok: true; supabase: Supa; op: OpFluxo; userId: string; ctx: ContextoFluxo }
  | { ok: false; error: string }
> {
  const supabase = await createClient();
  const r = await carregarContextoFluxo(supabase, operacaoId);
  if (!r.ok) return r;
  const pode = podeFazer(r.ctx, acao);
  if (!pode.ok) return pode;
  return { ok: true, supabase, op: r.op, userId: r.ctx.userId, ctx: r.ctx };
}

async function passar(supabase: Supa, op: OpFluxo, userId: string, p: Passagem): Promise<Result> {
  if (p.parecer) {
    const { error } = await supabase.from('pareceres').insert({
      operacao_id: op.id,
      tipo: p.parecer.tipo,
      decisao: p.parecer.decisao,
      texto: p.parecer.texto,
      documento_id: p.parecer.documentoId ?? null,
      autor_id: userId,
    });
    if (error) {
      console.error('[fluxo] parecer recusado', error);
      return { ok: false, error: 'Não consegui gravar o parecer.' };
    }
  }

  const update: Record<string, unknown> = {};
  if (p.etapa) update.etapa_atual = p.etapa;
  if (p.responsavel !== undefined) update.responsavel_atual_id = p.responsavel;
  if (p.juridicoId) update.juridico_id = p.juridicoId;
  if (p.campos) Object.assign(update, p.campos);
  if (Object.keys(update).length) {
    // Pelo servidor: o banco não deixa o login do estagiário/advogado mudar
    // etapa e responsável direto (a regra foi conferida em `preparar`).
    const r = await atualizarOperacaoComo(op.id, userId, update);
    if (!r.ok) return { ok: false, error: 'Não consegui passar a operação.' };
  }

  // Daqui pra baixo é registro: a passagem já aconteceu, então falha só vai pro log.
  // A RLS só deixa concluir tarefa de que se é criador ou destinatário (ou
  // admin/gestão); o que ela barrar fica aberto e a pessoa fecha à mão.
  const { data: abertas } = await supabase
    .from('tarefas')
    .select('id, titulo')
    .eq('operacao_id', op.id)
    .in('status', ['pendente', 'em_andamento']);
  const concluir = idsAConcluir(abertas ?? [], p.concluir);
  if (concluir.length) {
    const { error } = await supabase
      .from('tarefas')
      .update({
        status: 'concluida',
        concluida_em: new Date().toISOString(),
        concluida_por_id: userId,
      })
      .in('id', concluir);
    if (error) console.error('[fluxo] falha ao concluir tarefas', error);
  }

  if (p.tarefas?.length) {
    const { error } = await supabase.from('tarefas').insert(
      p.tarefas.map((t) => ({
        operacao_id: op.id,
        titulo: t.titulo,
        descricao: t.descricao ?? null,
        criado_por_id: userId,
        destinatario_id: typeof t.para === 'string' ? t.para : null,
        destinatario_perfil: typeof t.para === 'string' ? null : t.para.perfil,
      })),
    );
    if (error) console.error('[fluxo] falha ao criar tarefas', error);
  }

  revalidatePath(`/operacoes/${op.id}`);
  revalidatePath('/operacoes');
  revalidatePath('/tarefas');
  return { ok: true };
}

async function nomeDe(supabase: Supa, id: string): Promise<string | null> {
  const { data } = await supabase
    .from('usuarios')
    .select('nome, ativo, perfil:perfis(slug)')
    .eq('id', id)
    .single<{ nome: string; ativo: boolean; perfil: { slug: string } | null }>();
  return data?.ativo ? data.nome : null;
}

async function perfilDe(
  supabase: Supa,
  id: string,
): Promise<{ nome: string; perfil: string } | null> {
  const { data } = await supabase
    .from('usuarios')
    .select('nome, ativo, perfil:perfis(slug)')
    .eq('id', id)
    .single<{ nome: string; ativo: boolean; perfil: { slug: string } | null }>();
  if (!data?.ativo || !data.perfil) return null;
  return { nome: data.nome, perfil: data.perfil.slug };
}

const limpo = (t: string) => t.trim();

const tarefaDoParecer = (op: OpFluxo, juridicoId: string) => ({
  titulo: `${TAREFA.parecerJuridico}: ${op.cedente_nome}`,
  descricao: 'Ler os autos e dar o parecer: aprovo, não aprovo ou devolver com um pedido.',
  para: juridicoId,
});

// ---------------------------------------------------------------------------
// 1. Aceite → DD Jurídica

export async function enviarParaJuridico(operacaoId: string, juridicoId: string): Promise<Result> {
  const pre = await preparar(operacaoId, 'enviar_juridico');
  if (!pre.ok) return pre;
  const { supabase, op, userId } = pre;

  const adv = await perfilDe(supabase, juridicoId);
  if (!adv || !['juridico', 'admin'].includes(adv.perfil)) {
    return { ok: false, error: 'Escolha um advogado do jurídico.' };
  }

  return passar(supabase, op, userId, {
    etapa: op.etapa_atual === 'aceite' ? 'due_diligence_juridica' : undefined,
    responsavel: juridicoId,
    // Enviada de novo (a etapa voltou): as do envio anterior não valem mais.
    concluir: [TAREFA.parecerJuridico, TAREFA.respostaAoJuridico, TAREFA.pedirDocumentos],
    juridicoId,
    tarefas: [
      tarefaDoParecer(op, juridicoId),
      {
        titulo: `${TAREFA.pedirDocumentos}: ${op.cedente_nome}`,
        descricao: 'Enquanto o jurídico analisa: documentos pessoais e informações do cedente.',
        para: op.dono_id,
      },
    ],
  });
}

/**
 * Passa a DD Jurídica para outro advogado (só admin e gestão). Etapa, aceite e
 * pareceres ficam como estão; a regra está em lib/fluxo/trocar-advogado.ts.
 */
export async function trocarAdvogado(operacaoId: string, novoId: string): Promise<Result> {
  const pre = await preparar(operacaoId, 'trocar_juridico');
  if (!pre.ok) return pre;
  const { supabase, op, userId, ctx } = pre;

  const troca = trocaDeAdvogado(ctx, novoId, await perfilDe(supabase, novoId));
  if (!troca.ok) return troca;

  return passar(supabase, op, userId, {
    juridicoId: novoId,
    responsavel: troca.responsavel,
    concluir: troca.concluir,
    tarefas: troca.avisarAgora ? [tarefaDoParecer(op, novoId)] : [],
  });
}

// ---------------------------------------------------------------------------
// 2. Advogado: aprova, não aprova, ou devolve com um pedido

export async function decidirJuridico(
  operacaoId: string,
  decisao: 'aprovado' | 'reprovado',
  texto: string,
  documentoId: string | null,
): Promise<Result> {
  const t = limpo(texto);
  if (!t) return { ok: false, error: 'Escreva o parecer.' };
  const pre = await preparar(
    operacaoId,
    decisao === 'aprovado' ? 'aprovar_juridico' : 'reprovar_juridico',
  );
  if (!pre.ok) return pre;
  const { supabase, op, userId } = pre;
  const autor = (await nomeDe(supabase, userId)) ?? 'jurídico';

  if (decisao === 'aprovado') {
    return passar(supabase, op, userId, {
      parecer: { tipo: 'juridico', decisao, texto: t, documentoId },
      etapa: 'due_diligence_fiscal',
      responsavel: null,
      concluir: [TAREFA.parecerJuridico, TAREFA.respostaAoJuridico],
      tarefas: [
        {
          titulo: `${TAREFA.certidoes}: ${op.cedente_nome}`,
          descricao: `Parecer jurídico aprovado por ${autor}. Anexar as certidões e o Serasa e enviar para análise.`,
          para: op.dono_id,
        },
      ],
    });
  }

  return passar(supabase, op, userId, {
    parecer: { tipo: 'juridico', decisao, texto: t, documentoId },
    etapa: 'cancelada',
    responsavel: null,
    concluir: 'todas',
    tarefas: [
      {
        titulo: `${TAREFA.avisarCredor}: ${op.cedente_nome}`,
        descricao: `${autor} (jurídico) não aprovou a compra. Motivo: ${t}`,
        para: op.dono_id,
      },
    ],
  });
}

export async function devolverAoEstagiario(operacaoId: string, pedido: string): Promise<Result> {
  const t = limpo(pedido);
  if (!t) return { ok: false, error: 'Diga o que falta pro estagiário resolver.' };
  const pre = await preparar(operacaoId, 'devolver_estagiario');
  if (!pre.ok) return pre;
  const { supabase, op, userId } = pre;
  const autor = (await nomeDe(supabase, userId)) ?? 'jurídico';

  return passar(supabase, op, userId, {
    responsavel: null,
    // A tarefa do parecer também sai: a vez não é mais do advogado, e a
    // resposta do estagiário cria a próxima.
    concluir: [TAREFA.parecerJuridico, TAREFA.respostaAoJuridico],
    tarefas: [
      {
        titulo: `${TAREFA.pedidoDoJuridico}: ${op.cedente_nome}`,
        descricao: `${autor}: ${t}`,
        para: op.dono_id,
      },
    ],
  });
}

export async function devolverAoJuridico(operacaoId: string, resposta: string): Promise<Result> {
  const t = limpo(resposta);
  if (!t) return { ok: false, error: 'Conte pro jurídico o que foi feito.' };
  const pre = await preparar(operacaoId, 'devolver_juridico');
  if (!pre.ok) return pre;
  const { supabase, op, userId } = pre;
  const juridicoId = op.juridico_id!;
  const autor = (await nomeDe(supabase, userId)) ?? 'estagiário';

  return passar(supabase, op, userId, {
    responsavel: juridicoId,
    concluir: [TAREFA.pedidoDoJuridico],
    tarefas: [
      {
        titulo: `${TAREFA.respostaAoJuridico}: ${op.cedente_nome}`,
        descricao: `${autor}: ${t}`,
        para: juridicoId,
      },
    ],
  });
}

// ---------------------------------------------------------------------------
// 3. DD Fiscal → Análise de investimento

export async function enviarParaAnalise(
  operacaoId: string,
  comRestricao: boolean,
  texto: string,
  analistaId: string,
  conferencia: Conferencia | null,
): Promise<Result> {
  // Só o servidor escreve a linha da conferência no parecer.
  const t = semConferencia(texto);
  if (comRestricao && !t) return { ok: false, error: 'Descreva a restrição encontrada.' };
  const pre = await preparar(operacaoId, 'enviar_analise');
  if (!pre.ok) return pre;
  const { supabase, op, userId } = pre;

  const analista = await perfilDe(supabase, analistaId);
  if (!analista || analista.perfil !== 'admin') {
    return { ok: false, error: 'A análise de investimento é de um admin.' };
  }
  // Certidão com pendência não passa como "Sem restrição", nem com a tela
  // desatualizada. Pelo servidor: a regra vale para quem quer que envie.
  const certidoes = await certidoesDaOperacao(createServiceClient(), operacaoId);
  let lidas = '';
  // O parceiro externo não vê as respostas dos órgãos: a explicação dele não
  // libera nada, e a frase não conta o que veio.
  const broker = pre.ctx.perfil === 'broker';
  if (certidoes.ok) {
    if (travaDaEspera(certidoes.certidoes)) buscarDepois(operacaoId);
    const trava = travaDaRestricao(certidoes.certidoes, comRestricao, broker ? '' : t);
    if (trava)
      return {
        ok: false,
        error: broker ? 'A gestão precisa conferir as certidões antes de enviar.' : trava,
      };
    // A plataforma não lê os PDFs: quem envia diz onde apareceu dívida. O parceiro
    // externo não recebe a pergunta; sem a resposta, o Renato vê "atenção".
    if (!broker) {
      const resposta = conferenciaRecebida(conferencia);
      const falta = travaDaConferencia(
        certidoes.conferir,
        resposta,
        comRestricao,
        t,
        certidoes.certidoes,
      );
      if (falta) return { ok: false, error: falta };
      if (resposta) lidas = linhaDaConferencia(certidoes.conferir, resposta);
    }
  } else if (!certidoes.semTabela) {
    return { ok: false, error: 'Não deu para conferir as certidões. Tente de novo.' };
  }
  const resumo = comRestricao ? `Com restrição: ${t}` : `Sem restrição${t ? `: ${t}` : '.'}`;

  return passar(supabase, op, userId, {
    // "aprovado" = certidões em ordem; com restrição, quem decide é o Renato.
    parecer: {
      tipo: 'fiscal',
      decisao: comRestricao ? 'reprovado' : 'aprovado',
      texto: [resumo, lidas].filter(Boolean).join('\n'),
    },
    etapa: 'analise_investimento',
    responsavel: analistaId,
    concluir: [TAREFA.certidoes, TAREFA.pedirDocumentos],
    tarefas: [
      {
        titulo: `${TAREFA.analise}: ${op.cedente_nome}`,
        descricao: `DD fiscal concluída. ${resumo}`,
        para: analistaId,
      },
    ],
  });
}

// ---------------------------------------------------------------------------
// 4. Análise de investimento (Renato)

export async function decidirCompra(
  operacaoId: string,
  decisao: 'aprovado' | 'reprovado',
  texto: string,
  documentoId: string | null,
): Promise<Result> {
  // O rascunho termina em "Conclusão:"; em branco, vai a decisão do botão.
  const t = fecharConclusao(limpo(texto), decisao);
  if (!t) return { ok: false, error: 'Escreva o parecer de investimento.' };
  const pre = await preparar(
    operacaoId,
    decisao === 'aprovado' ? 'aprovar_compra' : 'reprovar_compra',
  );
  if (!pre.ok) return pre;
  const { supabase, op, userId } = pre;
  const autor = (await nomeDe(supabase, userId)) ?? 'admin';

  if (decisao === 'aprovado') {
    return passar(supabase, op, userId, {
      parecer: { tipo: 'investimento', decisao, texto: t, documentoId },
      etapa: 'cartorio',
      responsavel: null,
      concluir: [TAREFA.analise],
      tarefas: [
        {
          titulo: `${TAREFA.cartorio}: ${op.cedente_nome}`,
          descricao: `Compra aprovada por ${autor}. Marcar o cartório e anexar a escritura de cessão assinada.`,
          para: op.dono_id,
        },
      ],
    });
  }

  return passar(supabase, op, userId, {
    parecer: { tipo: 'investimento', decisao, texto: t, documentoId },
    etapa: 'cancelada',
    responsavel: null,
    concluir: 'todas',
    tarefas: [
      {
        titulo: `${TAREFA.avisarCredor}: ${op.cedente_nome}`,
        descricao: `${autor} não aprovou a compra. Motivo: ${semConferencia(t) || 'pergunte a quem decidiu.'}`,
        para: op.dono_id,
      },
    ],
  });
}

// ---------------------------------------------------------------------------
// 5. Cartório → Pagamento → Finalizada

export type DadosCartorio = {
  /** Data e hora no fuso de Brasília, "aaaa-mm-ddThh:mm" (campo datetime-local). */
  quando: string;
  cartorio: string;
  endereco: string;
};

/**
 * Marca (ou remarca) o cartório: data e hora, qual cartório e onde (pedido do
 * Renato em 03/12/2026: "cartório: marcar"). Cria a tarefa com a data pro
 * dono da operação; a tarefa de remarcação anterior é concluída.
 */
export async function agendarCartorio(operacaoId: string, d: DadosCartorio): Promise<Result> {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(d.quando)) {
    return { ok: false, error: 'Escolha a data e a hora.' };
  }
  const cartorio = limpo(d.cartorio);
  if (!cartorio) return { ok: false, error: 'Diga qual cartório.' };
  const quando = instanteCartorio(d.quando);
  if (!quando) return { ok: false, error: 'Data inválida.' };
  // Achado 20 do teste de 22/12: aceitava a data de ontem e a tarefa já
  // nascia vencida. A tela barra antes; aqui vale para quem chamar direto.
  const passou = erroDataCartorio(d.quando, Date.now());
  if (passou) return { ok: false, error: passou };

  const pre = await preparar(operacaoId, 'agendar_cartorio');
  if (!pre.ok) return pre;
  const { supabase, op, userId } = pre;

  const [dia, hora] = d.quando.split('T');
  const diaBR = dia.split('-').reverse().join('/');
  const endereco = limpo(d.endereco);

  // A tarefa vence no dia do cartório (prazo é só data).
  const resultado = await passar(supabase, op, userId, {
    campos: {
      cartorio_em: quando.toISOString(),
      cartorio_nome: cartorio,
      cartorio_endereco: endereco || null,
    },
    concluir: [TAREFA.cartorio, TAREFA.cartorioMarcado],
    tarefas: [
      {
        titulo: `${TAREFA.cartorioMarcado}: ${op.cedente_nome} · ${diaBR} às ${hora}`,
        descricao: `${cartorio}${endereco ? ` — ${endereco}` : ''}. Levar o cedente e anexar a escritura de cessão assinada.`,
        para: op.dono_id,
      },
    ],
  });
  if (!resultado.ok) return resultado;

  // Prazo da tarefa = dia do cartório.
  await supabase
    .from('tarefas')
    .update({ prazo: dia })
    .eq('operacao_id', op.id)
    .like('titulo', `${TAREFA.cartorioMarcado}:%`)
    .in('status', ['pendente', 'em_andamento']);

  return resultado;
}

export async function enviarParaPagamento(operacaoId: string): Promise<Result> {
  const pre = await preparar(operacaoId, 'enviar_pagamento');
  if (!pre.ok) return pre;
  const { supabase, op, userId } = pre;
  // Certidão puxada de novo para o cartório: a resposta pode mudar a compra.
  const certidoes = await certidoesDaOperacao(createServiceClient(), operacaoId);
  const espera = certidoes.ok ? travaDaEspera(certidoes.certidoes) : null;
  if (espera) {
    buscarDepois(operacaoId);
    return {
      ok: false,
      error:
        pre.ctx.perfil === 'broker'
          ? 'Ainda tem documento chegando. Tente de novo em alguns minutos.'
          : espera,
    };
  }
  if (!certidoes.ok && !certidoes.semTabela)
    return { ok: false, error: 'Não deu para conferir as certidões. Tente de novo.' };

  return passar(supabase, op, userId, {
    etapa: 'pagamento',
    responsavel: null,
    // Achado 20 (22/12): o "Cartório marcado" ficava aberto com o estagiário
    // depois de a escritura subir. As duas tarefas de cartório fecham aqui.
    concluir: [TAREFA.cartorio, TAREFA.cartorioMarcado],
    tarefas: [
      {
        titulo: `${TAREFA.pagamento}: ${op.cedente_nome}`,
        descricao: 'Escritura assinada. Pagar o cedente e anexar o comprovante.',
        para: { perfil: 'gestao' },
      },
    ],
  });
}

export async function finalizarOperacao(operacaoId: string): Promise<Result> {
  const pre = await preparar(operacaoId, 'finalizar');
  if (!pre.ok) return pre;
  const { supabase, op, userId } = pre;

  return passar(supabase, op, userId, {
    etapa: 'finalizada',
    responsavel: null,
    // Achado 20 (22/12): operação paga ficava com pendência aberta. Finalizar
    // fecha todas as abertas, inclusive as criadas à mão. Quem finaliza é
    // admin ou gestão, que a RLS deixa fechar qualquer tarefa.
    concluir: 'tudo',
  });
}
