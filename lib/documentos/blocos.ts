/**
 * Os três blocos da tela "Ver documentos" (desenho da Lajedo, aprovado pelo
 * Mateo em 03/12/2026; plano em RGT-OS, processes/fluxo-pos-aceite.md):
 *
 *   1. Documentos do processo — na precificação
 *   2. Documentos do cedente — depois do aceite, enquanto o jurídico analisa
 *   3. Certidões — na DD fiscal
 *
 * Cada item diz o tipo de documento (enum `tipo_documento` do banco), o texto
 * de apoio e se é obrigatório. Obrigatoriedade que depende do cedente (casado,
 * mais de 75 anos) e do tipo de ativo é decidida aqui, num lugar só.
 *
 * Puro: recebe o contexto, devolve as listas.
 */

export type BlocoDocumentos = 'processo' | 'cedente' | 'certidoes';

export type ItemDocumento = {
  /** Valor do enum `tipo_documento`. */
  tipo: string;
  label: string;
  descricao: string;
  obrigatorio: boolean;
  /** Outro tipo que também cumpre este item. */
  tambemVale?: string;
};

/** O arquivo deste tipo é desta linha? */
export const doItem = (i: Pick<ItemDocumento, 'tipo' | 'tambemVale'>, tipo: string) =>
  tipo === i.tipo || tipo === i.tambemVale;

export type ContextoDocumentos = {
  tipoAtivo: string;
  estadoCivil?: string | null;
  /** ISO yyyy-mm-dd. */
  dataNascimento?: string | null;
  /** ISO yyyy-mm-dd; a idade é calculada nesta data (vem do servidor). */
  hojeIso: string;
};

export const BLOCOS: {
  key: BlocoDocumentos;
  numero: number;
  titulo: string;
  subtitulo: string;
  descricao: string;
}[] = [
  {
    key: 'processo',
    numero: 1,
    titulo: 'Documentos do processo',
    subtitulo: 'Precificação',
    descricao: 'Envie os documentos do processo judicial para análise e precificação.',
  },
  {
    key: 'cedente',
    numero: 2,
    titulo: 'Documentos do cedente',
    subtitulo: 'Depois do aceite',
    descricao: 'Complete as informações do cedente e envie os documentos pessoais.',
  },
  {
    key: 'certidoes',
    numero: 3,
    titulo: 'Certidões do cedente',
    subtitulo: 'DD fiscal',
    descricao: 'Anexe as certidões fiscais, cíveis e criminais e o Serasa.',
  },
];

function idade(nascIso: string, hojeIso: string): number {
  const [y, m, d] = nascIso.split('-').map(Number) as [number, number, number];
  const [hy, hm, hd] = hojeIso.split('-').map(Number) as [number, number, number];
  let i = hy - y;
  if (hm < m || (hm === m && hd < d)) i--;
  return i;
}

export function itensDoBloco(bloco: BlocoDocumentos, ctx: ContextoDocumentos): ItemDocumento[] {
  const casado = ctx.estadoCivil === 'casado' || ctx.estadoCivil === 'uniao_estavel';
  const jaFoiCasado = ctx.estadoCivil === 'divorciado' || ctx.estadoCivil === 'viuvo';
  const idoso = ctx.dataNascimento ? idade(ctx.dataNascimento, ctx.hojeIso) > 75 : false;
  const expedido = ctx.tipoAtivo === 'precatorio' || ctx.tipoAtivo === 'rpv';

  if (bloco === 'processo') {
    return [
      {
        tipo: 'oficio_requisitorio',
        label: 'Ofício requisitório',
        descricao: 'Se já expedido. É o documento mais importante.',
        obrigatorio: expedido,
      },
      {
        tipo: 'calculos',
        label: 'Cálculos homologados',
        descricao: 'Cálculos do processo judicial',
        obrigatorio: !expedido,
      },
      {
        tipo: 'cumprimento_sentenca',
        label: 'Cumprimento de sentença',
        descricao: 'Documento de cumprimento de sentença',
        obrigatorio: false,
      },
      {
        tipo: 'decisao_judicial',
        label: 'Decisão judicial',
        descricao: 'Decisão judicial do processo',
        obrigatorio: !expedido,
      },
      {
        tipo: 'diversos_processo',
        label: 'Documentos diversos (processo)',
        descricao: 'Outros documentos relevantes do processo',
        obrigatorio: false,
      },
    ];
  }

  if (bloco === 'cedente') {
    return [
      // Qual serve para quem já foi casado é análise do jurídico (Renato,
      // 30/12/2026): a plataforma aceita as duas.
      jaFoiCasado
        ? {
            tipo: 'certidao_casamento',
            tambemVale: 'certidao_nascimento',
            label: 'Certidão de casamento ou de nascimento',
            descricao: 'Divorciado ou viúvo: serve uma das duas',
            obrigatorio: true,
          }
        : {
            tipo: casado ? 'certidao_casamento' : 'certidao_nascimento',
            label: casado ? 'Certidão de casamento' : 'Certidão de nascimento',
            descricao: 'Solteiro: nascimento · casado: casamento',
            obrigatorio: true,
          },
      {
        tipo: 'comprovante_bancario',
        label: 'Comprovante bancário',
        descricao: 'Oficial: print do aplicativo ou comprovante do banco, não dados digitados',
        obrigatorio: true,
      },
      {
        tipo: 'comprovante_residencia',
        label: 'Comprovante de residência',
        descricao: 'Conta de luz, água ou telefone (últimos 3 meses)',
        obrigatorio: true,
      },
      {
        tipo: 'rg',
        label: 'Documento de identificação',
        descricao: 'RG e CPF ou CNH do cedente',
        obrigatorio: true,
      },
      {
        tipo: 'documento_conjuge',
        label: 'Documento de identificação do cônjuge',
        descricao: 'Se casado: RG e CPF ou CNH do cônjuge',
        obrigatorio: casado,
      },
      {
        tipo: 'laudo_medico',
        label: 'Laudo médico',
        descricao: 'Cedente com mais de 75 anos',
        obrigatorio: idoso,
      },
      {
        tipo: 'contrato_honorarios',
        label: 'Contrato de honorários',
        descricao: 'Contrato com o advogado do processo',
        obrigatorio: false,
      },
      {
        tipo: 'pacto_antenupcial',
        label: 'Pacto antenupcial',
        descricao: 'Se casado em comunhão total de bens',
        obrigatorio: false,
      },
      {
        tipo: 'nota_fiscal_comissao',
        label: 'Nota fiscal',
        descricao: 'Nota fiscal da comissão da operação',
        obrigatorio: false,
      },
      {
        tipo: 'diversos_cedente',
        label: 'Documentos diversos (pessoais)',
        descricao: 'Outros documentos pessoais relevantes',
        obrigatorio: false,
      },
    ];
  }

  return [
    {
      tipo: 'certidao_civel_tj_estadual',
      label: 'Certidão de distribuição cível – estadual',
      descricao: 'Verificar distribuições cíveis',
      obrigatorio: true,
    },
    {
      tipo: 'certidao_fiscal_tj',
      label: 'Certidão de distribuição de execução fiscal – estadual',
      descricao: 'Verificar execuções fiscais',
      obrigatorio: true,
    },
    {
      tipo: 'certidao_civel_federal_1_grau',
      label: 'Certidão judicial cível – federal, 1º grau',
      descricao: 'Verificar ações cíveis',
      obrigatorio: true,
    },
    {
      tipo: 'certidao_civel_federal_2_grau',
      label: 'Certidão judicial cível – federal, 2º grau',
      descricao: 'Verificar ações cíveis',
      obrigatorio: true,
    },
    {
      tipo: 'certidao_criminal_tj',
      label: 'Certidão judicial criminal – estadual',
      descricao: 'Verificar antecedentes criminais',
      obrigatorio: true,
    },
    {
      tipo: 'certidao_criminal_federal',
      label: 'Certidão judicial criminal – federal',
      descricao: 'Verificar antecedentes criminais',
      obrigatorio: true,
    },
    {
      tipo: 'certidao_trabalhista',
      label: 'CND trabalhista',
      descricao: 'Verificar validade e regularidade',
      obrigatorio: true,
    },
    {
      tipo: 'cnd_tributos_estaduais',
      label: 'CND tributos estaduais',
      descricao: 'Verificar validade e regularidade',
      obrigatorio: true,
    },
    {
      tipo: 'cnd_tributos_federais',
      label: 'CND tributos federais e dívida ativa da União',
      descricao: 'Verificar validade e regularidade',
      obrigatorio: true,
    },
    {
      tipo: 'serasa',
      label: 'Serasa',
      descricao: 'Score e dívidas do cedente: com restrição, a compra vai pro Renato decidir',
      obrigatorio: true,
    },
    {
      tipo: 'diversos_certidoes',
      label: 'Documentos diversos (certidões)',
      descricao: 'Outras certidões relevantes',
      obrigatorio: false,
    },
  ];
}

/** Todos os tipos do bloco 3, que são do CPF do credor. */
export const TIPOS_DE_CERTIDAO: readonly string[] = itensDoBloco('certidoes', {
  tipoAtivo: '',
  hojeIso: '',
}).map((i) => i.tipo);

export type SituacaoBloco = {
  enviados: number;
  total: number;
  obrigatoriosEnviados: number;
  obrigatoriosTotal: number;
  completo: boolean;
};

/** Quantos itens têm ao menos um arquivo, e se os obrigatórios estão todos. */
export function situacaoBloco(
  itens: ItemDocumento[],
  tiposComArquivo: ReadonlySet<string>,
): SituacaoBloco {
  const tem = (i: ItemDocumento) => [...tiposComArquivo].some((t) => doItem(i, t));
  const enviados = itens.filter(tem).length;
  const obrig = itens.filter((i) => i.obrigatorio);
  const obrigatoriosEnviados = obrig.filter(tem).length;
  return {
    enviados,
    total: itens.length,
    obrigatoriosEnviados,
    obrigatoriosTotal: obrig.length,
    completo: obrigatoriosEnviados === obrig.length,
  };
}
