/**
 * O que uma operação espera do estagiário (ou broker) que trouxe o credor,
 * para aparecer no "Hoje" dele (achado 5 do teste de 22/12/2026).
 *
 * Puro. Segue o que a tela da operação libera (acoesDisponiveis, em
 * lib/fluxo/passagens.ts): o responsável só decide na DD Jurídica, quando está
 * com o advogado; nas outras etapas quem toca é o dono. Análise é do Renato e
 * pagamento, da gestão.
 */
import { TAREFA } from '@/lib/fluxo/passagens';

export type OperacaoLida = {
  id: string;
  etapa_atual: string;
  preco_aceito: boolean | null;
  dono_id: string;
  juridico_id: string | null;
  responsavel_atual_id: string | null;
  cartorio_em: string | null;
  tarefas:
    { titulo: string; descricao: string | null; status: string; created_at: string }[] | null;
};

export type EsperaOperacao = {
  /** O que fazer, curto: "Mandar a proposta". */
  titulo: string;
  /** Uma frase; no pedido do jurídico, o texto do pedido. */
  detalhe: string;
};

const diaHora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/** A tarefa aberta mais nova do fluxo com este começo de título. */
const tarefaAberta = (op: OperacaoLida, prefixo: string) =>
  (op.tarefas ?? [])
    .filter(
      (t) =>
        (t.status === 'pendente' || t.status === 'em_andamento') && t.titulo.startsWith(prefixo),
    )
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null;

export function esperaDaOperacao(op: OperacaoLida, pessoaId: string): EsperaOperacao | null {
  if (op.dono_id !== pessoaId) return null;
  switch (op.etapa_atual) {
    case 'precificacao':
      return {
        titulo: 'Mandar a proposta',
        detalhe: 'Defina o preço e mande a proposta para o credor.',
      };
    case 'aceite':
      if (op.preco_aceito === true)
        return {
          titulo: 'Enviar para o jurídico',
          detalhe: 'O credor aceitou. Escolha o advogado.',
        };
      // Recusou: a operação não deixa registrar outra resposta até a gestão
      // voltar a etapa para refazer a proposta.
      if (op.preco_aceito === false)
        return {
          titulo: 'Proposta recusada',
          detalhe: 'O credor recusou o preço. Combine com a gestão se vale mandar outra proposta.',
        };
      return {
        titulo: 'Registrar a resposta',
        detalhe: 'O credor aceitou ou recusou o preço? Registre na operação.',
      };
    case 'due_diligence_juridica': {
      if (op.juridico_id === null)
        return { titulo: 'Enviar para o jurídico', detalhe: 'Escolha o advogado da operação.' };
      if (op.responsavel_atual_id === op.juridico_id) return null;
      const pedido = tarefaAberta(op, TAREFA.pedidoDoJuridico)?.descricao?.trim();
      return {
        titulo: 'Responder o jurídico',
        detalhe: pedido ? `O jurídico pediu: ${pedido}` : 'O jurídico devolveu com um pedido.',
      };
    }
    case 'due_diligence_fiscal':
      return {
        titulo: 'Juntar documentos e certidões',
        detalhe: 'Junte os documentos, as certidões e o Serasa e mande para análise.',
      };
    case 'cartorio':
      return op.cartorio_em
        ? {
            titulo: 'Anexar a escritura',
            detalhe: `Cartório marcado para ${diaHora.format(new Date(op.cartorio_em))}. Depois de assinar, anexe a escritura.`,
          }
        : { titulo: 'Marcar o cartório', detalhe: 'A compra foi aprovada. Marque o cartório.' };
    // Compra reprovada: falta contar ao credor.
    case 'cancelada': {
      const aviso = tarefaAberta(op, TAREFA.avisarCredor);
      return (
        aviso && {
          titulo: 'Avisar o credor',
          detalhe: aviso.descricao?.trim() || 'A compra não vai sair. Avise o credor.',
        }
      );
    }
    default:
      return null;
  }
}
