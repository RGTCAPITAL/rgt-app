/**
 * Conferir planilha: a pessoa sobe uma lista de precatórios e a plataforma
 * procura cada um no Diário oficial para dizer se o crédito já foi vendido
 * (pedido do Renato, 28/12/2026). Tipos e textos, sem banco e sem tela.
 *
 * Por que só Alagoas: lá o Tribunal publica a venda no Diário com um texto
 * padrão, debaixo do número do PRECATÓRIO (não do processo de origem).
 */

/** Precatório de Alagoas: Justiça estadual (8), tribunal 02. */
export const ehDeAlagoas = (numero: string) => /^\d{13}802\d{4}$/.test(numero);

export const SITUACOES = [
  'livre',
  'so_advogado',
  'em_analise',
  'credor_vendeu',
  'conferir',
  'sem_publicacao',
  'outro_tribunal',
] as const;
export type Situacao = (typeof SITUACOES)[number];

/**
 * O nome que a pessoa lê. "Livre" sozinho prometeria demais: a venda feita no
 * papel, sem avisar o Tribunal, não sai no Diário.
 */
export const SITUACAO_TEXTO: Record<Situacao, { rotulo: string; explica: string }> = {
  livre: {
    rotulo: 'Sem sinal de venda',
    explica: 'O Diário fala do precatório e não fala de venda.',
  },
  so_advogado: {
    rotulo: 'Só o advogado vendeu',
    explica: 'Não há sinal de venda da parte do credor.',
  },
  em_analise: {
    rotulo: 'Venda em análise',
    explica: 'Pediram ao Tribunal para registrar uma venda. Ainda sem decisão.',
  },
  credor_vendeu: {
    rotulo: 'Credor já vendeu',
    explica: 'O Tribunal registrou a venda da parte do credor.',
  },
  conferir: {
    rotulo: 'Conferir',
    explica: 'O texto não deixou claro. Alguém precisa ler.',
  },
  sem_publicacao: {
    rotulo: 'Sem publicação',
    explica: 'O Diário não tem nada com esse número. Não dá para saber.',
  },
  outro_tribunal: {
    rotulo: 'Outro tribunal',
    explica: 'Por enquanto a conferência só lê Alagoas.',
  },
};

/** As que dá para comprar do credor: só estas vão para o Banco. */
export const VAI_PRO_BANCO: readonly Situacao[] = ['livre', 'so_advogado'];

/**
 * O precatório tem dois donos: o credor, com uns 80%, e o advogado, com uns 20%
 * de honorários. Quem vendeu cada parte muda tudo.
 */
export type QuemVendeu = 'credor' | 'advogado' | 'outro' | 'nao_diz';

export type Venda = {
  /** Dia da publicação que fala da venda (YYYY-MM-DD). */
  data: string;
  comprador: string;
  /** Do valor do precatório inteiro. Null quando o texto não diz. */
  percentual: number | null;
  quem: QuemVendeu;
  /** Nome de quem vendeu, como está no Diário. */
  vendedor: string | null;
};

export const AVISOS = ['pago', 'penhora', 'falecimento'] as const;
export type Aviso = (typeof AVISOS)[number];
export const AVISO_TEXTO: Record<Aviso, string> = {
  pago: 'Fala em pagamento',
  penhora: 'Tem penhora',
  falecimento: 'Credor falecido ou herdeiros',
};

/** O que o Diário diz de um precatório. */
export type Leitura = {
  situacao: Situacao;
  /** Uma frase curta. Obrigatória em "conferir": diz o que a pessoa tem que olhar. */
  motivo: string | null;
  credor: string | null;
  devedor: string | null;
  vendas: Venda[];
  /** Quanto do precatório o credor já vendeu (0 a 100). Null sem percentual no texto. */
  pctCredor: number | null;
  /** Quanto saiu da parte do advogado ou de outra pessoa. */
  pctOutros: number | null;
  avisos: Aviso[];
  /** Quantas publicações o Diário tem com esse número. */
  publicacoes: number;
  ultimaPublicacao: string | null;
  /** O pedaço do texto que decidiu, para a pessoa conferir (até 600 letras). */
  trecho: string | null;
  trechoEm: string | null;
};

export type StatusConferencia = 'montando' | 'andando' | 'pronta';
export type StatusItem = 'pendente' | 'feito' | 'erro';

/** Uma linha da planilha, já com as colunas reconhecidas. */
export type LinhaPlanilha = {
  /** 20 dígitos do precatório. */
  numero: string;
  origem: string | null;
  valor: number | null;
  orcamento: number | null;
  natureza: string | null;
  /** A linha inteira como veio, na ordem de `colunas`, para devolver no Excel. */
  original: (string | number | null)[];
};

export const MAX_LINHAS = 5000;
/** Quantas linhas vão por vez para o servidor: a planilha inteira não cabe num envio só. */
export const LINHAS_POR_ENVIO = 400;
/** O Diário aceita umas 18 consultas por minuto. */
export const POR_MINUTO = 17;

/** Um item já conferido (ou esperando a vez), como a tela e o Excel usam. */
export type ItemConferencia = {
  id: string;
  ordem: number;
  numero: string;
  origem: string | null;
  valor: number | null;
  orcamento: number | null;
  natureza: string | null;
  status: StatusItem;
  situacao: Situacao | null;
  motivo: string | null;
  credor: string | null;
  devedor: string | null;
  vendas: Venda[];
  pctCredor: number | null;
  pctOutros: number | null;
  avisos: Aviso[];
  publicacoes: number | null;
  ultimaPublicacao: string | null;
  trecho: string | null;
  trechoEm: string | null;
  consultadoEm: string | null;
  /** Já está no Banco de processos. */
  prospeccaoId: string | null;
};

export type Fatia = {
  qtd: number;
  soma: number;
  /** Dessas, as que ainda dá para mandar ao Banco: com o nome do credor e fora dele. */
  mandar?: { qtd: number; soma: number };
};

/** Uma conferência com as contas prontas: serve à lista e ao topo do resultado. */
export type ResumoConferencia = {
  id: string;
  nome: string;
  status: StatusConferencia;
  criadaEm: string;
  concluidaEm: string | null;
  criadaPor: string | null;
  total: Fatia;
  /** Situações e também 'pendente' e 'erro'. Chave que falta = zero. */
  porSituacao: Partial<Record<Situacao | 'pendente' | 'erro', Fatia>>;
};
