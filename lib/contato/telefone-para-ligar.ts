import type { ContatoConsolidado, TelefoneConsolidado } from './tipos';

export type BuscaGravada = {
  busca_por: string;
  encontrado: boolean;
  resultado: (ContatoConsolidado & { cpf?: string | null }) | null;
};

/**
 * O telefone que vai pra mão do estagiário, ou por que não há um. Só vale o que
 * veio pelo CPF (achado pelo nome pode ser homônimo) e de credor vivo. A lista
 * "Prontos para distribuir" e o cartão do CRM usam a mesma regra: o número que
 * a gestão vê é o que chega na pasta.
 */
export function telefoneParaLigar(
  b: BuscaGravada | undefined,
): { telefone: TelefoneConsolidado; falta: null } | { telefone: null; falta: string } {
  if (!b) return { telefone: null, falta: 'Ainda não buscamos o telefone' };
  if (!b.encontrado || !b.resultado) return { telefone: null, falta: 'Telefone não encontrado' };
  if (b.resultado.obito === 'sim')
    return { telefone: null, falta: 'Credor falecido: a conversa é com os herdeiros' };
  if (b.busca_por !== 'cpf')
    return { telefone: null, falta: 'Achado só pelo nome: confirmar se é a mesma pessoa' };
  const telefone = b.resultado.telefones.find((t) => t.doCredor);
  return telefone ? { telefone, falta: null } : { telefone: null, falta: 'Só telefone de parente' };
}
