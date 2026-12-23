/**
 * A frase em cima dos cartões do bloco "Agora" (achado 13 do teste de
 * 22/12/2026): a operação falava com o advogado como se ele fosse o
 * estagiário. Cada um lê o que é dele agora, em uma frase curta.
 *
 * Puro. O broker é parceiro de fora e continua lendo as frases de sempre.
 */

/** A frase da etapa para quem não tem frase própria. */
const PADRAO: Record<string, string> = {
  precificacao: 'Defina o preço, mande a proposta e marque "Enviei a proposta".',
  due_diligence_juridica: 'O advogado dá o parecer; enquanto isso, junte os documentos do cedente.',
  due_diligence_fiscal: 'Junte as certidões e o Serasa do cedente e mande para análise.',
  analise_investimento: 'Decida a compra com o resumo abaixo.',
  cartorio: 'Marque o cartório e assine a escritura de cessão.',
  pagamento: 'Pague o cedente e anexe o comprovante para finalizar.',
};

function fraseDeSempre(etapa: string, precoAceito: boolean | null): string | null {
  // Aceite: enquanto o credor não respondeu, a regra da due diligence e os
  // botões do cartão da proposta já dizem o que fazer.
  if (etapa === 'aceite')
    return precoAceito === true
      ? 'O credor aceitou: escolha o advogado e peça os documentos pessoais.'
      : null;
  return PADRAO[etapa] ?? null;
}

export type SituacaoAgora = {
  perfil: string;
  etapa: string;
  precoAceito: boolean | null;
  /** Quem está vendo é o advogado desta operação. */
  ehAdvogado: boolean;
  /** A operação está com o advogado (false = devolvida, ou ainda sem advogado). */
  comAdvogado: boolean;
  /** Há um pedido do jurídico esperando resposta. */
  pedidoAberto: boolean;
  /** O estagiário respondeu um pedido e o advogado ainda não decidiu. */
  respondeu: boolean;
  /** Todos os documentos obrigatórios do cedente já foram enviados. */
  cedenteCompleto: boolean;
  /** A pessoa tem tarefa aberta nesta operação. */
  temPendencia: boolean;
};

export function fraseAgora(s: SituacaoAgora): string | null {
  const deSempre = fraseDeSempre(s.etapa, s.precoAceito);
  if (s.perfil === 'broker' || ['finalizada', 'cancelada'].includes(s.etapa)) return deSempre;

  // Com tarefa aberta ao lado, "nada para você" seria mentira.
  const nada = s.temPendencia ? 'Veja suas pendências.' : 'Nada para você agora.';
  const ddJuridica = s.etapa === 'due_diligence_juridica';
  if (ddJuridica && s.ehAdvogado) {
    if (s.comAdvogado)
      return s.respondeu
        ? 'O estagiário respondeu. Confira e dê o parecer.'
        : 'Sua vez: leia os autos e dê o parecer.';
    // Não diz "você devolveu": o pedido pode ser do advogado de antes da troca.
    if (s.pedidoAberto)
      return 'Há um pedido com o estagiário. Volta para você quando ele responder.';
  }
  if (s.perfil === 'juridico') return nada;
  if (s.etapa === 'aceite' && s.precoAceito === false)
    return 'O credor recusou este preço. Negocie outro valor e mande uma proposta nova.';

  if (s.perfil === 'comercial') {
    if (ddJuridica && s.comAdvogado)
      return s.cedenteCompleto
        ? `O advogado está com o parecer. ${nada}`
        : 'O advogado está com o parecer. Enquanto isso, junte os documentos do cedente.';
    if (ddJuridica && s.pedidoAberto) return 'O jurídico devolveu com um pedido. Responda abaixo.';
    if (s.etapa === 'analise_investimento') return `A compra está em decisão. ${nada}`;
    // Que a gestão está pagando já está escrito no cartão logo abaixo.
    if (s.etapa === 'pagamento') return nada;
  }
  if (s.perfil === 'gestao' && s.etapa === 'analise_investimento')
    return 'Esperando a decisão da compra.';

  return deSempre;
}

/**
 * No Pagamento o banco guarda o dono (o estagiário) como responsável, mas quem
 * paga é a gestão. O broker continua vendo o nome dele, como sempre viu.
 */
export function estaComGestao(perfil: string, etapa: string): boolean {
  return etapa === 'pagamento' && perfil !== 'broker';
}
