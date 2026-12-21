/**
 * Buscar contato do credor ("Com contato" / "Sem contato").
 *
 * Etapa entre o Banco de processos e o Distribuir: a partir do CPF, as APIs de
 * dados cadastrais devolvem telefones e e-mails. Usamos mais de uma (Direct
 * Data e Credilink) e cruzamos — cada uma acha coisa que a outra perde.
 * Desenho completo: RGT-OS/processes/localizado-desenho.md.
 *
 * Esta pasta é só lógica pura (sem banco, sem rede): ler a resposta de cada
 * API pro mesmo formato, juntar as fontes e ordenar pra quem liga.
 */

export type Fonte = 'directdata' | 'credilink';

export const NOME_FONTE: Record<Fonte, string> = {
  directdata: 'Direct Data',
  credilink: 'Credilink',
};

/**
 * Óbito tem três estados de propósito. "Não verificado" NUNCA vira "vivo":
 * a Credilink não tem o produto de óbito no contrato da RGT e devolve vazio,
 * o que já fez um credor falecido parecer vivo no teste de 16/12.
 */
export type Obito = 'sim' | 'nao' | 'nao_verificado';

export type TipoTelefone = 'celular' | 'fixo';

export type Telefone = {
  /** Só dígitos, com DDD, sem 55: 10 (fixo) ou 11 (celular). */
  numero: string;
  tipo: TipoTelefone;
  /** null = a fonte não informou. */
  whatsapp: boolean | null;
  /** Nota de 1 a 5 da Credilink (`statustelefone`); null quando a fonte não dá nota. */
  estrelas: number | null;
  operadora: string | null;
  /** false = telefone de parente ou de outra pessoa ligada ao credor. */
  doCredor: boolean;
  /** Quando não é do credor: de quem é ("Irmão(A)", "Mãe"...). */
  deQuem: string | null;
};

export type Parente = {
  nome: string;
  grau: string | null;
  obito: Obito;
};

/** O que UMA fonte devolveu, já traduzido pro nosso formato. */
export type ResultadoFonte = {
  fonte: Fonte;
  /** false = a fonte não achou ninguém com esse CPF (e cobra mesmo assim). */
  encontrado: boolean;
  /** Por que não achou ("menor de idade", "CPF inválido"...); null quando achou. */
  motivo: string | null;
  /** CPF que a fonte devolveu: só dígitos, 11, com os zeros à esquerda. */
  cpf: string | null;
  nome: string | null;
  /** Situação do CPF na Receita como a fonte escreve ("REGULAR", "SUSPENSA", "TITULAR FALECIDO"...). */
  situacaoReceita: string | null;
  /** AAAA-MM-DD */
  dataNascimento: string | null;
  obito: Obito;
  /** AAAA-MM-DD, quando a fonte informa. */
  obitoData: string | null;
  telefones: Telefone[];
  emails: string[];
  /** Uma linha por endereço, na ordem da fonte. Ausente = a fonte não informa. */
  enderecos?: string[];
  parentes: Parente[];
};

/** Um telefone depois de juntar as fontes. */
export type TelefoneConsolidado = Telefone & {
  fontes: Fonte[];
  /** Achado em 2 fontes ou mais: o número mais confiável. */
  confirmado: boolean;
};

export type EmailConsolidado = { email: string; fontes: Fonte[] };

export type ContatoConsolidado = {
  /** "Com contato" quando há pelo menos um telefone ou e-mail do próprio credor. */
  comContato: boolean;
  /** Já em ordem: o primeiro é pra quem o estagiário liga primeiro. */
  telefones: TelefoneConsolidado[];
  emails: EmailConsolidado[];
  /** Ausente nas buscas feitas antes de 21/12/2026. */
  enderecos?: string[];
  obito: Obito;
  obitoData: string | null;
  dataNascimento: string | null;
  idade: number | null;
  /** 60 anos ou mais: prioridade por idade no pagamento do precatório. */
  idoso: boolean;
  parentes: Parente[];
  /** Fontes consultadas, achando ou não. */
  fontes: Fonte[];
  /** Nome que cada fonte devolveu, pra conferir se bate com o do processo. */
  nomes: Partial<Record<Fonte, string>>;
};
