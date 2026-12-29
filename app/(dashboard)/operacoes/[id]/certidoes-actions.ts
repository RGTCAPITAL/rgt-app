'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { dadosParaPuxar } from '@/lib/certidoes/carregar';
import { buscarDepois } from '@/lib/certidoes/buscar-depois';
import { reservar, rodarLote } from '@/lib/certidoes/puxar';
import { dataBR, faltaPuxar } from '@/lib/certidoes/situacao';
import { EM_ANDAMENTO, ehConsulta, ehUf, type StatusConsulta } from '@/lib/certidoes/tipos';
import { carregarContextoFluxo } from '@/lib/fluxo/carregar';
import { podeFazer } from '@/lib/fluxo/passagens';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';

/**
 * "Puxar certidões" (24/12/2026): o estagiário clica e a plataforma pede aos
 * órgãos, espera e guarda os PDFs em Documentos. A resposta do clique é rápida;
 * a espera roda no servidor, dentro do `maxDuration` da página.
 */

type Resposta = { ok: true; quantas: number } | { ok: false; error: string };

/**
 * @param opcoes.uf  estado do credor, quando a tela precisou perguntar
 * @param opcoes.so  puxar de novo uma certidão só; sem isto, puxa as que faltam
 */
export async function puxarCertidoes(
  operacaoId: string,
  opcoes: { uf?: string; so?: string } = {},
): Promise<Resposta> {
  const supabase = await createClient();
  const fluxo = await carregarContextoFluxo(supabase, operacaoId);
  if (!fluxo.ok) return fluxo;
  const pode = podeFazer(fluxo.ctx, 'puxar_certidoes');
  if (!pode.ok) return pode;
  if (!process.env.DIRECTD_TOKEN)
    return { ok: false, error: 'A busca de certidões está desligada. Avise a gestão.' };

  const atuais = fluxo.certidoes;
  const dados = await dadosParaPuxar(supabase, operacaoId);
  if (!atuais.ok) return { ok: false, error: 'A busca de certidões ainda não está pronta.' };
  if (dados.impede) return { ok: false, error: dados.impede };

  const pedida = (opcoes.uf ?? '').toUpperCase();
  // A tela estava aberta de antes, e outra pessoa já preencheu: não pede para o
  // lugar errado, porque cada pedido é pago.
  if (dados.uf && pedida && pedida !== dados.uf)
    return {
      ok: false,
      error: `O cadastro diz que o credor mora em ${dados.uf}. Confira em Documentos, etapa 2.`,
    };
  const uf = dados.uf ?? (ehUf(pedida) ? pedida : null);
  if (!uf) return { ok: false, error: 'Escolha o estado em que o credor mora.' };

  let consultas = faltaPuxar(atuais.certidoes, uf);
  if (opcoes.so !== undefined) {
    if (!ehConsulta(opcoes.so)) return { ok: false, error: 'Certidão desconhecida.' };
    const so = opcoes.so;
    const c = atuais.certidoes.find((x) => x.consulta === so);
    // "Limpa" já é do lugar certo e vale no dia que importa (situacao.ts).
    if (c?.estado === 'limpa') return { ok: false, error: 'Esta certidão ainda está valendo.' };
    if (c?.puxarDesde)
      return {
        ok: false,
        error: `Puxada agora, ela venceria antes do cartório. Puxe de novo a partir de ${dataBR(c.puxarDesde)}.`,
      };
    consultas = [so];
  }
  if (consultas.length === 0) return { ok: false, error: 'Não falta nenhuma certidão para puxar.' };

  const sb = createServiceClient();
  const lote = randomUUID();
  const r = await reservar(sb, { operacaoId, lote, consultas, uf, userId: fluxo.ctx.userId });
  if (!r.ok) return r;
  // Corrigiram o CPF entre a leitura e a reserva: ainda dá para não pedir.
  const { credor: agora } = await dadosParaPuxar(supabase, operacaoId);
  if (agora.cpf !== dados.credor.cpf) {
    await sb
      .from('certidao_consultas')
      .update({ status: 'falhou', uid: null, erro: 'O CPF do credor mudou. Puxe de novo.' })
      .eq('lote', lote)
      .in('status', [...EM_ANDAMENTO]);
    return { ok: false, error: 'O CPF do credor mudou agora há pouco. Atualize a página.' };
  }
  // O estado respondido na hora fica no cadastro, para não perguntar de novo. Só
  // depois da reserva: se ela falha, a pessoa ainda pode trocar a resposta.
  if (!dados.uf) {
    const { error } = await supabase.from('operacao_cedente').upsert(
      {
        operacao_id: operacaoId,
        uf,
        atualizado_por: fluxo.ctx.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'operacao_id' },
    );
    if (error) console.error('[certidoes] não gravou o estado do credor:', error.message);
  }
  after(() => rodarLote(sb, lote, { ...dados.credor, uf }));
  atualizarTelas(operacaoId);
  return r;
}

/**
 * A tela aberta pergunta quantas ainda faltam chegar. Se o servidor que pediu
 * já parou, continua a espera daqui (é de graça).
 */
export async function acompanharCertidoes(
  operacaoId: string,
): Promise<{ ok: true; abertas: number } | { ok: false }> {
  // Com o login da pessoa: quem não vê a operação recebe zero e nada acontece.
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('certidao_consultas')
    .select('status')
    .eq('operacao_id', operacaoId)
    .is('avisado_em', null)
    .returns<{ status: StatusConsulta }[]>();
  if (error) return { ok: false };
  // Mesmo com todas prontas: a última pode ter chegado sem o aviso ter saído.
  if (data.length > 0) buscarDepois(operacaoId);
  return { ok: true, abertas: data.filter((l) => EM_ANDAMENTO.includes(l.status)).length };
}

function atualizarTelas(operacaoId: string) {
  revalidatePath(`/operacoes/${operacaoId}`);
  revalidatePath(`/operacoes/${operacaoId}/documentos`);
}
