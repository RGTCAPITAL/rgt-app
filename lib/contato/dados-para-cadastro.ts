import { ehUf } from '@/lib/certidoes/tipos';

import { mesmoNome } from './nomes';
import type { BuscaGravada } from './telefone-para-ligar';

/**
 * O que a busca de contato já trouxe e serve ao cadastro do credor: nascimento
 * e endereços. Puro. A busca nunca traz um endereço só, e a UF do cadastro
 * decide de que estado saem as certidões: endereço é oferta, nunca preenchido.
 */

export type EnderecoDoBanco = {
  /** Como a busca gravou, numa linha. */
  texto: string;
  /** Os campos do formulário. O que a linha não diz vem vazio. */
  campos: Record<
    'cep' | 'logradouro' | 'numero' | 'complemento' | 'bairro' | 'cidade' | 'uf',
    string
  >;
};
export type DadosDaBusca = { nascimento: string | null; enderecos: EnderecoDoBanco[] };

/** "Rua, 10, Ap 2 - Bairro, Cidade/UF - CEP 57000-000": a linha que directdata.ts monta. */
const LINHA = /^(.+) - (?:(.+), )?([^,/]+)\/([A-Z]{2})(?: - CEP (\d{5}-\d{3}))?$/;
const NUMERO = /^(\d+\s?[A-Z]?|S\/?N)$/i;

/** null = não dá para separar em campos: não é oferecido. */
export function camposDoEndereco(linha: string): EnderecoDoBanco['campos'] | null {
  const [, rua, bairro = '', cidade, uf, cep = ''] = LINHA.exec(linha) ?? [];
  if (!rua || !ehUf(uf)) return null;
  const [logradouro, ...resto] = rua.split(', ');
  const numero = NUMERO.test(resto[0] ?? '') ? resto.shift()! : '';
  return { cep, logradouro, numero, complemento: resto.join(', '), bairro, cidade, uf };
}

/**
 * Só vale busca feita pelo CPF do credor, que devolveu o nome dele, de quem está
 * vivo: a data de nascimento de um homônimo pediria laudo médico de outra pessoa.
 *
 * @param buscas  da mais nova para a mais antiga. O que falta na nova vem da
 *                anterior: a Credilink não informa endereço, a Direct Data sim.
 */
export function dadosParaCadastro(
  buscas: readonly BuscaGravada[],
  credor: { nome: string; cpf: string },
): DadosDaBusca {
  const cpf = credor.cpf.replace(/\D/g, '');
  const dele = buscas.flatMap((b) =>
    cpf &&
    b.encontrado &&
    b.busca_por === 'cpf' &&
    b.resultado?.cpf === cpf &&
    Object.values(b.resultado.nomes ?? {}).some((n) => mesmoNome(n, credor.nome))
      ? [b.resultado]
      : [],
  );
  if (dele.some((r) => r.obito === 'sim')) return { nascimento: null, enderecos: [] };
  return {
    nascimento: dele.find((r) => r.dataNascimento)?.dataNascimento ?? null,
    enderecos: (dele.find((r) => r.enderecos?.length)?.enderecos ?? []).flatMap((texto) => {
      const campos = camposDoEndereco(texto);
      return campos ? [{ texto, campos }] : [];
    }),
  };
}
