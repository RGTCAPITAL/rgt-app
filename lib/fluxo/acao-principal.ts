/**
 * Uma ação principal por etapa no bloco "Agora" (achado 11 do teste de
 * 22/12/2026): "o bloco Agora de cada etapa mostra uma ação principal, com o
 * campo e o botão em destaque e o resto apagado. Sem mudar o layout inteiro."
 *
 * Puro: recebe o que o painel da etapa já sabe e diz qual botão (ou campo) fica
 * em destaque. null = nenhum destaque extra (par de decisão sim/não, que já tem
 * as cores, ou etapa em que outro componente já traz o principal).
 */
import type { Acao, AcaoDisponivel } from './passagens';

export type Destaque =
  | 'escolher_advogado'
  | 'enviar_juridico'
  | 'subir_pedido'
  | 'devolver_juridico'
  | 'puxar_certidoes'
  | 'ver_documentos'
  | 'enviar_analise'
  | 'anexar'
  | 'enviar_pagamento'
  | 'finalizar';

/**
 * Ordem em que o painel escolhe o bloco que mostra (a mesma do painel desde o
 * começo). Ações que não abrem bloco próprio (reprovar, devolver ao
 * estagiário, agendar cartório, trocar advogado, puxar certidões) ficam de
 * fora: aparecem dentro de outro bloco ou no canto do cartão.
 */
const ORDEM: readonly Acao[] = [
  'enviar_juridico',
  'aprovar_juridico',
  'devolver_juridico',
  'enviar_analise',
  'aprovar_compra',
  'finalizar',
  'enviar_pagamento',
];

/** A ação que define o bloco que a pessoa vê agora (null = nada a fazer). */
export function blocoAtual(acoes: readonly AcaoDisponivel[]): AcaoDisponivel | null {
  for (const a of ORDEM) {
    const achou = acoes.find((x) => x.acao === a);
    if (achou) return achou;
  }
  return null;
}

export function destaqueDaEtapa(i: {
  acao: Acao | null;
  trava: string | null;
  advogadoEscolhido: boolean;
  /** Já subiu nesta visita o que o jurídico pediu (ou não há pedido para subir). */
  subiuArquivo: boolean;
  cartorioMarcado: boolean;
  /** Há certidão que o botão "Puxar certidões" ainda pode buscar. */
  temCertidaoPraPuxar?: boolean;
}): Destaque | null {
  switch (i.acao) {
    case 'enviar_juridico':
      return i.advogadoEscolhido ? 'enviar_juridico' : 'escolher_advogado';
    case 'devolver_juridico':
      return i.subiuArquivo ? 'devolver_juridico' : 'subir_pedido';
    case 'enviar_analise':
      // Falta, venceu ou saiu para outro estado: puxar é o passo da vez.
      if (i.temCertidaoPraPuxar) return 'puxar_certidoes';
      return i.trava ? 'ver_documentos' : 'enviar_analise';
    case 'enviar_pagamento':
      // Sem cartório marcado, o "Marcar cartório" da agenda já é o principal.
      if (!i.cartorioMarcado) return null;
      return i.trava ? 'anexar' : 'enviar_pagamento';
    case 'finalizar':
      return i.trava ? 'anexar' : 'finalizar';
    default:
      // aprovar_juridico / aprovar_compra: o par sim/não já tem as cores.
      return null;
  }
}
