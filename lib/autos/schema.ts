import { z } from 'zod';

/** O que a IA devolve sobre os autos. Puro: a tela também usa. */

export const TEMAS = [
  { key: 'titularidade', rotulo: 'Quem é o dono do crédito' },
  { key: 'decisao_final', rotulo: 'Decisão final' },
  { key: 'calculo', rotulo: 'Cálculo e valor' },
  { key: 'requisicao', rotulo: 'Precatório' },
  { key: 'cessao', rotulo: 'Venda anterior do crédito' },
  { key: 'penhora', rotulo: 'Penhora ou bloqueio' },
  { key: 'honorarios', rotulo: 'Honorários e descontos' },
  { key: 'pagamento', rotulo: 'Pagamentos já feitos' },
  { key: 'recursos', rotulo: 'Recursos e impugnações' },
  { key: 'pessoa', rotulo: 'Falecimento, menor ou incapaz' },
  { key: 'representacao', rotulo: 'Advogado e procuração' },
] as const;
export type Tema = (typeof TEMAS)[number]['key'];

export const RECOMENDACOES = ['comprar', 'nao_comprar', 'conferir'] as const;
export type Recomendacao = (typeof RECOMENDACOES)[number];

export const parecerIASchema = z.strictObject({
  recomendacao: z.enum(RECOMENDACOES),
  confianca: z.enum(['alta', 'media', 'baixa']),
  resumo: z.string().describe('O caso em até 4 frases, para quem não é advogado.'),
  credor: z.string().describe('Nome do dono atual do crédito. Vazio se os autos não mostram.'),
  devedor: z.string(),
  valor_do_credor: z
    .number()
    .describe('Último valor aprovado para o credor, em reais. 0 se não aparece.'),
  valor_data: z.string().describe('Data a que o valor se refere. Vazio se não aparece.'),
  pontos: z.array(
    z.strictObject({
      tema: z.enum(TEMAS.map((t) => t.key) as [Tema, ...Tema[]]),
      situacao: z
        .enum(['ok', 'atencao', 'problema', 'nao_consta'])
        .describe(
          'ok: os autos resolvem o ponto a favor da compra. atencao: não impede, mas precisa de cuidado. problema: impede a compra. nao_consta: as peças que responderiam não estão nos autos enviados.',
        ),
      texto: z.string().describe('Uma a três frases.'),
      provas: z.array(
        z.strictObject({
          arquivo: z.number().int(),
          pagina: z.number().int(),
          trecho: z.string().describe('Cópia literal, até umas 30 palavras.'),
        }),
      ),
    }),
  ),
  falta: z
    .array(z.string())
    .describe('Peças ou respostas que faltam para fechar o parecer. Vazio se nada falta.'),
  parecer: z.string().describe('O rascunho do parecer, pronto para o advogado corrigir.'),
});
export type ParecerIA = z.infer<typeof parecerIASchema>;

export type Prova = {
  arquivo: number;
  pagina: number;
  trecho: string;
  /** null = folha digitalizada: só dá para conferir olhando. */
  confere: boolean | null;
};
export type Ponto = Omit<ParecerIA['pontos'][number], 'provas'> & { provas: Prova[] };

/** Depois da conferência do app. É o que fica guardado. */
export type ResultadoAutos = Omit<ParecerIA, 'pontos'> & {
  pontos: Ponto[];
  /** O que o app quer que o advogado veja antes do rascunho. */
  avisos: string[];
};

export const RECOMENDACAO_TEXTO: Record<Recomendacao, { rotulo: string; cls: string }> = {
  comprar: { rotulo: 'Favorável à compra', cls: 'bg-green-100 text-green-800' },
  conferir: { rotulo: 'Falta conferir', cls: 'bg-amber-100 text-amber-900' },
  nao_comprar: { rotulo: 'Contrário à compra', cls: 'bg-red-100 text-red-800' },
};

export const SITUACAO_TEXTO: Record<Ponto['situacao'], { rotulo: string; cls: string }> = {
  ok: { rotulo: 'em ordem', cls: 'text-green-700' },
  atencao: { rotulo: 'atenção', cls: 'text-amber-700' },
  problema: { rotulo: 'impede', cls: 'text-red-700' },
  nao_consta: { rotulo: 'não está nos autos', cls: 'text-neutral-600' },
};

export const STATUS_AUTOS = ['enviando', 'lendo', 'pronto', 'erro'] as const;
export type StatusAutos = (typeof STATUS_AUTOS)[number];

/** A leitura como a tela recebe. Sem custo: nenhuma tela fala de gasto (Mateo, 18/12/2026). */
export type AutosDaTela = {
  id: string;
  status: Exclude<StatusAutos, 'enviando'>;
  erro: string | null;
  arquivos: string[];
  paginas: number | null;
  enviadoPor: string | null;
  quando: string;
  resultado: ResultadoAutos | null;
  revisao: {
    decisao: 'aprovado' | 'reprovado';
    texto: string;
    por: string | null;
    quando: string;
  } | null;
};
