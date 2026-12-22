import { z } from 'zod';

/** O que a IA de triagem devolve sobre um processo. Puro: a tela também usa. */

export const DECISOES = ['BOM', 'DESCARTAR', 'ACOMPANHAR', 'CONFERIR'] as const;
export type Decisao = (typeof DECISOES)[number];

/** `.describe()` vai junto pro modelo, na definição da ferramenta. */
export const decisaoIASchema = z.strictObject({
  decisao: z.enum(DECISOES),
  confianca: z.enum(['alta', 'media', 'baixa']),
  motivo_em_uma_frase: z.string(),
  fase: z.string(),
  pago_em_parte: z
    .boolean()
    .describe(
      'O credor já recebeu uma parte (ex.: prioridade por idade ou doença) e o saldo que sobra ainda é dele, a receber? false se nada foi pago, se foi pago tudo, se o saldo foi vendido, cedido ou penhorado, ou se o texto não mostra.',
    ),
  so_valor_baixo: z
    .boolean()
    .describe(
      'true só se a decisão é DESCARTAR e o único motivo é o valor ser baixo. false em todos os outros casos, inclusive RPV, pago, vendido ou devedor que a RGT não compra.',
    ),
  tipo: z
    .enum(['precatorio', 'rpv', 'direito_creditorio', 'nao_e_credito', 'indefinido'])
    .describe(
      'precatorio: o precatório já foi expedido (há ofício requisitório, número ou lugar na fila). direito_creditorio: decisão final e cálculo aprovado, mas o precatório ainda não saiu, mesmo que o juiz já tenha mandado expedir.',
    ),
  credor: z.string(),
  outros_credores: z.array(z.string()),
  devedor: z.string(),
  esfera: z.enum(['federal', 'estadual', 'municipal', 'privada', 'indefinida']),
  duvidas: z.array(
    z.strictObject({ pergunta: z.string(), como_resolveu: z.string(), resposta: z.string() }),
  ),
  provas: z.array(z.strictObject({ trecho: z.string(), data: z.string() })),
  pendencias: z.array(z.string()),
  quem_resolve: z.enum(['nada', 'esperar', 'dados_do_tribunal', 'juridico', 'regra_da_rgt']),
  gancho_para_ligacao: z
    .string()
    .describe(
      'Só para BOM: em uma frase, o que o estagiário deve saber antes de ligar. Vazio nos outros.',
    ),
  valor_do_credor: z
    .number()
    .describe('Valor em reais do credor principal citado no texto. 0 se não aparece.'),
});
export type DecisaoIA = z.infer<typeof decisaoIASchema>;

/** Depois dos freios do app: cada prova diz se o trecho existe mesmo no texto lido. */
export type ResultadoTriagem = Omit<DecisaoIA, 'provas'> & {
  provas: { trecho: string; data: string; confere: boolean }[];
  /**
   * Gravado pelo app (não pela IA): o processo que a IA quis consultar no
   * tribunal e se ela chegou a ver os dados. A fila usa pra reler com o
   * tribunal só quem ficou sem os dados, e consultando o número certo.
   */
  tribunal?: { numero: string; viu_dados: boolean };
};

/** A leitura como a tela recebe. */
export type TriagemDaTela = {
  prospeccao_id: string;
  decisao: Decisao;
  resultado: ResultadoTriagem;
  created_at: string;
};

export const DECISAO_TEXTO: Record<Decisao, { rotulo: string; explica: string; cls: string }> = {
  BOM: {
    rotulo: 'Vale ligar',
    explica: 'Crédito que a RGT compra, sem sinal de venda, pagamento ou bloqueio.',
    cls: 'bg-green-100 text-green-800',
  },
  ACOMPANHAR: {
    rotulo: 'Ainda cedo',
    explica: 'Ainda está cedo. Reler quando sair publicação nova.',
    cls: 'bg-sky-100 text-sky-800',
  },
  CONFERIR: {
    rotulo: 'Com dúvida',
    explica: 'Ficou uma dúvida que precisa de mais informação.',
    cls: 'bg-amber-100 text-amber-900',
  },
  DESCARTAR: {
    rotulo: 'Não serve',
    explica: 'Há um motivo escrito no processo que impede a compra.',
    cls: 'bg-neutral-200 text-neutral-700',
  },
};

export const ESFERA_TEXTO: Record<DecisaoIA['esfera'], string | null> = {
  federal: 'Federal',
  estadual: 'Estadual',
  municipal: 'Municipal',
  privada: 'Privada',
  indefinida: null,
};

export const QUEM_RESOLVE_TEXTO: Record<DecisaoIA['quem_resolve'], string | null> = {
  nada: null,
  esperar: 'Esperar a próxima publicação',
  dados_do_tribunal: 'Completar os dados do processo',
  juridico: 'Jurídico',
  regra_da_rgt: 'Decisão da gestão',
};
