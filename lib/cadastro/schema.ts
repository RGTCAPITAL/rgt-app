import { z } from 'zod';

/**
 * O que a IA devolve sobre um arquivo do credor. Puro: a tela também usa.
 *
 * Todo campo é obrigatório e o que falta vem como texto vazio (ou "nao_consta",
 * nas listas fechadas): campo opcional a IA pula, e nulo pesa no esquema.
 * Em toda lista o último campo é de lista fechada ("confianca", "papel",
 * "tipo"), porque a que termina em texto livre pode parar no primeiro item.
 */

/** As linhas da etapa 2 que a IA lê: valores do enum `tipo_documento` do banco. */
export const LINHAS = [
  'rg',
  'certidao_nascimento',
  'certidao_casamento',
  'comprovante_residencia',
  'comprovante_bancario',
] as const;
export type Linha = (typeof LINHAS)[number];

/** O que o arquivo é de verdade, que pode não ser a linha em que foi posto. */
export const TIPOS_VISTOS = [
  'rg',
  'cnh',
  'carteira_nova',
  'carteira_oab',
  'certidao_nascimento',
  'certidao_casamento',
  'conta_luz',
  'conta_agua',
  'conta_telefone',
  'comprovante_residencia',
  'comprovante_bancario',
  'outro',
] as const;
export type TipoVisto = (typeof TIPOS_VISTOS)[number];

export const TIPOS_ANOTACAO = [
  'divorcio',
  'obito_conjuge',
  'separacao',
  'reconciliacao',
  'casamento',
  'outra',
] as const;
export type TipoAnotacao = (typeof TIPOS_ANOTACAO)[number];

const confianca = z.enum(['alta', 'media', 'baixa']);

export const leituraIASchema = z.strictObject({
  tipo: z.enum(TIPOS_VISTOS),
  legivel: z.boolean().describe('false só quando há dados no papel e quase nada dá para ler.'),
  lado: z.enum(['frente', 'verso', 'os_dois']),
  ano_emissao: z.string().describe('Ano em que este papel foi emitido, 4 dígitos.'),
  anotacoes: z
    .array(
      z.strictObject({
        data: z.string().describe('aaaa-mm-dd'),
        tipo: z.enum(TIPOS_ANOTACAO),
      }),
    )
    .describe('Averbações e anotações da certidão. Vazio em qualquer outro papel.'),
  pessoas: z.array(
    z.strictObject({
      id: z.string().describe('p1, p2...'),
      nomes: z
        .array(z.string())
        .describe('Todos os nomes que o papel dá a ela: antes e depois de casar.'),
      trecho: z.string().describe('A linha em que o CPF está impresso.'),
      cpf: z.string().describe('Como está impresso, com asteriscos se houver.'),
      papel: z.enum(['titular', 'conjuge', 'outro']),
    }),
  ),
  itens: z.array(
    z.strictObject({
      pessoa: z.string().describe('O id da pessoa a quem o dado pertence.'),
      campo: z.enum([
        'rg',
        'rg_orgao',
        'data_nascimento',
        'naturalidade',
        'naturalidade_uf',
        'nome_pai',
        'nome_mae',
        'filiacao',
      ]),
      valor: z.string(),
      trecho: z.string(),
      confianca,
    }),
  ),
  enderecos: z.array(
    z.strictObject({
      de: z
        .enum(['imovel', 'correspondencia', 'empresa'])
        .describe(
          'imovel: onde o cliente recebe o serviço. correspondencia: para onde a conta é enviada. empresa: da companhia, do banco ou da loja.',
        ),
      titular: z.string().describe('O nome do cliente, como está impresso.'),
      titular_cpf: z.string(),
      cep: z.string(),
      logradouro: z.string(),
      numero: z.string(),
      complemento: z.string(),
      bairro: z.string(),
      cidade: z.string(),
      uf: z.string(),
      trecho: z.string(),
      confianca,
    }),
  ),
  contas: z.array(
    z.strictObject({
      titular: z.string().describe('O nome do dono da conta, como está impresso.'),
      titular_cpf: z.string(),
      banco: z.string(),
      agencia: z.string(),
      conta: z.string(),
      tipo_conta: z.enum(['corrente', 'poupanca', 'pagamento', 'nao_consta']),
      pix_tipo: z.enum(['cpf', 'cnpj', 'email', 'telefone', 'aleatoria', 'nao_consta']),
      pix_chave: z.string(),
      trecho: z.string(),
      confianca,
    }),
  ),
});
export type LeituraIA = z.infer<typeof leituraIASchema>;
