import type { SupabaseClient } from '@supabase/supabase-js';
import { reais } from './freios';

/**
 * O que a lista oficial do tribunal já diz sobre um processo do Banco: que o
 * precatório existe, quem deve, quando vence e quanto vale. O Diário quase
 * nunca traz o valor, então a IA recebe isto junto com o pedido.
 */

/** Lotes importados de lista publicada pelo tribunal (não do Diário). */
const LISTAS: Record<string, string> = {
  trt19_venc_2027: 'do Tribunal Regional do Trabalho da 19ª Região',
  tjal_orc_2026_2027: 'do Tribunal de Justiça de Alagoas',
};

export type LinhaDaLista = {
  fonte_lote: string;
  ente_devedor_nome: string | null;
  natureza_credito: string | null;
  vencimento_ano: number | null;
  valor_face: number | string | null;
  numero_precatorio: string | null;
  qtd_rps: number;
  observacao: string | null;
};

/** Puro. Undefined se o processo não veio de uma lista oficial. */
export function textoDaLista(l: LinhaDaLista): string | undefined {
  const tribunal = LISTAS[l.fonte_lote];
  if (!tribunal) return undefined;
  const partes = [
    `Este processo está na lista oficial de precatórios ${tribunal}: o precatório já foi expedido.`,
    l.ente_devedor_nome && `Quem deve: ${l.ente_devedor_nome}.`,
    l.vencimento_ano && `Orçamento de ${l.vencimento_ano}.`,
    l.natureza_credito && `Natureza: ${l.natureza_credito}.`,
  ];
  if (l.qtd_rps > 1) {
    partes.push(
      `A lista tem ${l.qtd_rps} precatórios neste processo e não diz o nome de quem recebe cada um.`,
      // A gestão pode ter trocado a observação: só vale a que veio da lista.
      l.observacao?.startsWith('Lista oficial:') ? l.observacao : null,
      'Não some os valores nem escolha um deles para o credor sem prova no texto.',
    );
  } else {
    // Conferido em 21/12/2026: os 16 maiores do TRT19 têm publicação própria, e a venda sai lá.
    if (l.numero_precatorio)
      partes.push(
        `Número do precatório: ${l.numero_precatorio}. Ele tem publicações próprias, separadas das do processo: leia as desse número também antes de decidir, porque é nelas que costumam aparecer venda, penhora e pagamento, e a notícia mais recente.`,
      );
    if (l.valor_face !== null)
      partes.push(`Valor do precatório na lista: ${reais(Number(l.valor_face))}.`);
    partes.push('A lista não diz o nome de quem recebe.');
  }
  partes.push(
    'A lista não mostra se o crédito foi vendido, penhorado ou pago depois: isso continua sendo com as publicações.',
  );
  return partes.filter(Boolean).join(' ');
}

/** Falha de banco não segura a leitura: ela só fica sem o valor oficial. */
export async function listaDoProcesso(
  sb: SupabaseClient,
  prospeccaoId: string,
): Promise<string | undefined> {
  const { data, error } = await sb
    .from('prospeccao_precatorios')
    .select(
      'fonte_lote, ente_devedor_nome, natureza_credito, vencimento_ano, valor_face, numero_precatorio, qtd_rps, observacao',
    )
    .eq('id', prospeccaoId)
    .maybeSingle<LinhaDaLista>();
  if (error) console.error('[triagem] lista oficial não veio:', error.message);
  return data ? textoDaLista(data) : undefined;
}
