'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { atualizarOperacaoComo } from '@/lib/fluxo/gravar';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { reabreResposta } from '@/lib/precificacao/passos-proposta';
import {
  COLUNAS_FATOR_LOA,
  fatorDaLinha,
  fatorVigente,
  sugerirPreco,
  type EsferaFator,
  type LinhaFatorLoa,
} from '@/lib/precificacao/desagio';
import {
  calcularOperacao,
  COLUNAS_CALCULO,
  type OperacaoParaCalculo,
} from '@/lib/precificacao/calcular-operacao';

type Result = { ok: true } | { ok: false; error: string };

/**
 * Salva o preço proposto ao cedente.
 *
 * Existe porque `registrarAceite` fazia as duas coisas de uma vez: gravava o
 * preço e declarava a resposta do credor no mesmo update, e só funcionava na
 * etapa de aceite. Na vida real o advogado precifica, manda a proposta e
 * espera dias — e o sistema o obrigava a afirmar um aceite que não houve, ou
 * a não guardar o número.
 *
 * Aqui só o preço é gravado. A resposta do credor continua sendo assunto de
 * `registrarAceite`, na etapa certa. A exceção é a recusa: um valor diferente é
 * outra proposta, e a resposta dele volta a ficar em aberto.
 */

/** Etapas em que faz sentido definir ou revisar preço. */
const ETAPAS_COM_PRECO = ['precificacao', 'aceite'];

/** Teto de sanidade: acima disso é quase certo erro de digitação. */
const TETO_PRECO = 500_000_000;

export async function salvarPrecoProposto(
  operacaoId: string,
  preco: number | null,
  justificativa: string | null,
  /**
   * O fator da LOA que gerou o preço, quando ele veio do "usar o sugerido".
   * Null em preço digitado à mão. É o que permite dizer depois, sem adivinhar,
   * que a proposta ficou desatualizada (RGT-97).
   */
  fatorLoaId: string | null = null,
): Promise<Result> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sessão expirada.' };

  const { data: usuario } = await supabase
    .from('usuarios')
    .select('perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ perfil: { slug: string } | null }>();

  const role = usuario?.perfil?.slug ?? '';
  // Broker negocia dentro da faixa da LOA; admin e gestão podem sair dela
  // explicando o motivo (Renato, 03/12/2026: o estagiário "consegue mudar essa
  // porcentagem", entre o mínimo e o máximo).
  if (!['admin', 'gestao', 'broker', 'comercial'].includes(role)) {
    return { ok: false, error: 'Seu perfil não pode definir preço.' };
  }
  const livre = role === 'admin' || role === 'gestao';

  if (preco !== null) {
    if (!Number.isFinite(preco) || preco <= 0) {
      return { ok: false, error: 'O preço precisa ser um valor positivo.' };
    }
    if (preco > TETO_PRECO) {
      return { ok: false, error: 'Valor acima do teto. Confira se não sobrou um zero.' };
    }
  }

  const { data: op } = await supabase
    .from('operacoes')
    .select(`etapa_atual, preco_aceito, preco_proposto, percentual_aquisicao, ${COLUNAS_CALCULO}`)
    .eq('id', operacaoId)
    .single<
      OperacaoParaCalculo & {
        etapa_atual: string;
        preco_aceito: boolean | null;
        preco_proposto: number | null;
        percentual_aquisicao: number | null;
      }
    >();

  if (!op) return { ok: false, error: 'Operação não encontrada.' };

  if (!ETAPAS_COM_PRECO.includes(op.etapa_atual)) {
    return {
      ok: false,
      error: `Preço só pode ser definido nas etapas de precificação e aceite. Esta operação está em ${op.etapa_atual.replace(/_/g, ' ')}.`,
    };
  }

  // Preço já aceito é acordo fechado com o credor. Mudar por baixo
  // transformaria o aceite dele numa coisa que ele não aceitou.
  if (op.preco_aceito === true) {
    return {
      ok: false,
      error: 'O credor já aceitou este preço. Para alterar, registre uma nova negociação.',
    };
  }

  // Limpar o preço só faz sentido enquanto ninguém respondeu nada.
  if (preco === null && op.preco_aceito !== null) {
    return {
      ok: false,
      error: 'Não dá pra apagar o preço depois que o credor respondeu.',
    };
  }

  // O fator só é aceito se for o que vale hoje pra LOA e a esfera desta
  // operação. Se o Renato mudou o percentual enquanto a tela estava aberta,
  // gravar o antigo pregaria na proposta um número que já não é o dele.
  const precisaFaixa = preco !== null && (fatorLoaId !== null || !livre);
  if (precisaFaixa) {
    if (op.loa === null) {
      return {
        ok: false,
        error: 'A operação não tem LOA, então não há faixa de oferta a aplicar.',
      };
    }
    const { data: linhas } = await supabase
      .from('fatores_loa')
      .select(COLUNAS_FATOR_LOA)
      .eq('loa_ano', op.loa)
      .returns<LinhaFatorLoa[]>();
    const vigente = fatorVigente(
      (linhas ?? []).map(fatorDaLinha),
      op.loa,
      hojeEmSaoPaulo(),
      (op.esfera as EsferaFator | null) ?? null,
    );
    if (!vigente) {
      return { ok: false, error: 'Não há percentual cadastrado pra esta LOA.' };
    }
    if (fatorLoaId !== null && vigente.id !== fatorLoaId) {
      return {
        ok: false,
        error: 'O percentual desta LOA mudou desde que a tela foi aberta. Recarregue a página.',
      };
    }

    // A faixa é conferida aqui, com a conta refeita no servidor: a tela pode
    // estar velha ou ser contornada.
    const calculo = await calcularOperacao(op);
    const sugestao = sugerirPreco({
      fator: vigente,
      brutoAtualizado: calculo.cascata?.brutoAtualizado ?? null,
      liquido: calculo.cascata?.liquidoDisponivel ?? null,
      percentualAquisicao: op.percentual_aquisicao ?? 100,
      provisorio: calculo.cascata?.provisorio ?? false,
    });
    if (!sugestao.ok) {
      return { ok: false, error: 'O valor sobre o qual a faixa incide não pôde ser calculado.' };
    }
    const dentro =
      preco! >= sugestao.faixa.precoMin - 0.005 && preco! <= sugestao.faixa.precoMax + 0.005;
    if (!dentro && !livre) {
      return { ok: false, error: 'O preço tem que ficar dentro da faixa de oferta desta LOA.' };
    }
    if (!dentro && fatorLoaId !== null) {
      return {
        ok: false,
        error: 'Preço fora da faixa não pode ser marcado como vindo do percentual.',
      };
    }
  }
  if (preco !== null && livre && fatorLoaId === null && !justificativa?.trim()) {
    return {
      ok: false,
      error: 'Preço fora da faixa de oferta da LOA: explique o motivo na justificativa.',
    };
  }

  // Pelo servidor: o banco só aceita preço vindo daqui, depois da faixa conferida.
  const gravou = await atualizarOperacaoComo(operacaoId, user.id, {
    preco_proposto: preco,
    preco_proposto_em: preco === null ? null : new Date().toISOString(),
    preco_proposto_por: preco === null ? null : user.id,
    preco_justificativa: justificativa?.trim() || null,
    fator_loa_id: preco === null ? null : fatorLoaId,
    ...(reabreResposta({ aceito: op.preco_aceito, antes: op.preco_proposto, novo: preco }) && {
      preco_aceito: null,
    }),
  });
  if (!gravou.ok) return { ok: false, error: 'Não consegui salvar o preço. Tente de novo.' };

  revalidatePath(`/operacoes/${operacaoId}`);
  revalidatePath(`/operacoes/${operacaoId}/precificacao`);
  return { ok: true };
}
