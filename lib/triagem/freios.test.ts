import { describe, expect, it } from 'vitest';
import type { Publicacao } from '@/lib/djen/types';
import { aplicarFreios, limparTexto, montarPublicacoes, trechoConfere } from './freios';
import { decisaoIASchema, type DecisaoIA } from './schema';

const LIDO =
  'Expeça-se o precatório em favor da parte autora, no valor homologado. Intime-se o Estado.';

const bom = (extra: Partial<DecisaoIA> = {}): DecisaoIA => ({
  decisao: 'BOM',
  confianca: 'alta',
  motivo_em_uma_frase: 'Precatório expedido.',
  fase: 'expedido',
  pago_em_parte: false,
  so_valor_baixo: false,
  tipo: 'precatorio',
  credor: 'Pessoa de Teste',
  outros_credores: [],
  devedor: 'Estado de Alagoas',
  esfera: 'estadual',
  duvidas: [],
  provas: [{ trecho: 'Expeça-se o precatório em favor da parte autora', data: '2026-12-01' }],
  pendencias: [],
  quem_resolve: 'nada',
  gancho_para_ligacao: 'Espera na fila.',
  valor_do_credor: 0,
  ...extra,
});

describe('limparTexto', () => {
  it('tira o negrito invisível do TJ de Alagoas em volta do nome', () => {
    const texto = 'AUTORA: \u0001B1\u0004Maria de Teste\u0001B0\u0004 - RÉU: Estado de Alagoas';
    expect(limparTexto(texto)).toBe('AUTORA: Maria de Teste - RÉU: Estado de Alagoas');
    expect(trechoConfere('AUTORA: Maria de Teste - RÉU', texto)).toBe(true);
  });

  it('tira HTML, traduz acento e esconde CPF', () => {
    expect(limparTexto('<style>a{}</style><p>A&Ccedil;&Atilde;O&nbsp;de 111.222.333-44</p>')).toBe(
      'AÇÃO de [CPF oculto]',
    );
  });
});

describe('trechoConfere', () => {
  it('ignora maiúscula e pontuação e aceita corte com reticências', () => {
    expect(trechoConfere('EXPEÇA-SE o precatório [...] no valor homologado', LIDO)).toBe(true);
  });
  it('recusa trecho inventado ou vazio', () => {
    expect(trechoConfere('crédito cedido ao fundo', LIDO)).toBe(false);
    expect(trechoConfere('...', LIDO)).toBe(false);
  });
});

describe('aplicarFreios', () => {
  it('mantém o BOM com prova que existe', () => {
    const r = aplicarFreios(bom(), LIDO);
    expect(r.decisao).toBe('BOM');
    expect(r.provas[0]!.confere).toBe(true);
  });

  it.each([
    ['sem prova', { provas: [] }],
    ['prova inventada', { provas: [{ trecho: 'isso não está lá', data: '' }] }],
    ['dívida de município', { esfera: 'municipal' as const }],
    ['RPV', { tipo: 'rpv' as const }],
    ['sem devedor', { devedor: ' ' }],
    ['dúvida que mata', { pendencias: ['Se for só do advogado, não serve.'] }],
    ['estado que não é Alagoas', { devedor: 'Estado da Bahia' }],
    ['estado que não se sabe qual é', { devedor: 'Fazenda Pública Estadual' }],
  ])('BOM vira CONFERIR: %s', (_, extra) => {
    const r = aplicarFreios(bom(extra), LIDO);
    expect(r.decisao).toBe('CONFERIR');
    expect(r.quem_resolve).toBe('juridico');
    expect(r.gancho_para_ligacao).toBe('');
    expect(r.pendencias.length).toBeGreaterThan(0);
  });

  it('não descarta com prova inventada', () => {
    const r = aplicarFreios(
      bom({ decisao: 'DESCARTAR', provas: [{ trecho: 'cedido ao fundo', data: '' }] }),
      LIDO,
    );
    expect(r.decisao).toBe('CONFERIR');
  });

  it('Alagoas e autarquia de Alagoas passam', () => {
    expect(aplicarFreios(bom({ devedor: 'Alagoas Previdência' }), LIDO).decisao).toBe('BOM');
    expect(aplicarFreios(bom({ devedor: 'ESTADO DE ALAGOAS' }), LIDO).decisao).toBe('BOM');
  });

  it('Alagoas sem o precatório expedido espera; federal nessa fase já serve (Renato, 18/12)', () => {
    const al = aplicarFreios(bom({ tipo: 'direito_creditorio' }), LIDO);
    expect(al).toMatchObject({ decisao: 'ACOMPANHAR', quem_resolve: 'esperar' });
    expect(al.gancho_para_ligacao).toBe('');
    const fed = {
      tipo: 'direito_creditorio' as const,
      esfera: 'federal' as const,
      devedor: 'INSS',
    };
    expect(aplicarFreios(bom(fed), LIDO).decisao).toBe('BOM');
    // Com problema de prova, o jurídico olha antes de esperar.
    expect(aplicarFreios(bom({ tipo: 'direito_creditorio', provas: [] }), LIDO).decisao).toBe(
      'CONFERIR',
    );
  });

  it('federal passa de qualquer lugar do Brasil', () => {
    const r = aplicarFreios(bom({ esfera: 'federal', devedor: 'INSS' }), LIDO);
    expect(r.decisao).toBe('BOM');
  });

  it.each([
    ['Empresa Brasileira de Correios e Telégrafos (ECT)', 'federal', /Correios/],
    ['CASAL - Companhia de Saneamento de Alagoas', 'estadual', /CASAL/],
  ] as const)('%s nunca é "vale ligar"', (devedor, esfera, motivo) => {
    const r = aplicarFreios(bom({ devedor, esfera, valor_do_credor: 500_000 }), LIDO);
    expect(r).toMatchObject({ decisao: 'CONFERIR', quem_resolve: 'regra_da_rgt' });
    expect(r.pendencias).toHaveLength(1);
    expect(r.pendencias[0]).toMatch(motivo);
    // Tirado pela IA, continua fora, mesmo pago em parte ou de valor médio.
    for (const extra of [{ pago_em_parte: true }, { so_valor_baixo: true }])
      expect(
        aplicarFreios(bom({ decisao: 'DESCARTAR', devedor, esfera, ...extra }), LIDO).decisao,
      ).toBe('DESCARTAR');
  });

  it('descarta outro estado quando a IA traz a prova', () => {
    const r = aplicarFreios(
      bom({ decisao: 'DESCARTAR', devedor: 'Estado da Bahia', gancho_para_ligacao: '' }),
      LIDO,
    );
    expect(r.decisao).toBe('DESCARTAR');
  });

  describe('valor de referência (federal R$ 100 mil, Alagoas R$ 70 mil)', () => {
    it.each([
      [
        'federal abaixo de R$ 100 mil',
        { esfera: 'federal' as const, devedor: 'União', valor_do_credor: 99_000 },
      ],
      ['Alagoas abaixo de R$ 70 mil', { valor_do_credor: 69_999.9 }],
    ])('vale ligar vira conferir para a gestão: %s', (_, extra) => {
      const r = aplicarFreios(bom(extra), LIDO);
      expect(r.decisao).toBe('CONFERIR');
      expect(r.quem_resolve).toBe('regra_da_rgt');
      expect(r.pendencias[0]).toMatch(/abaixo da referência/);
    });

    it.each([
      [
        'federal a partir de R$ 100 mil',
        { esfera: 'federal' as const, devedor: 'União', valor_do_credor: 100_000 },
      ],
      ['Alagoas a partir de R$ 70 mil', { valor_do_credor: 70_000 }],
      // Valor que não aparece não descarta nem segura: vira pendência.
      [
        'valor que não apareceu',
        {
          valor_do_credor: 0,
          pendencias: ['O valor não apareceu; a referência é R$ 70 mil (Estado de Alagoas).'],
        },
      ],
    ])('vale ligar continua: %s', (_, extra) => {
      expect(aplicarFreios(bom(extra), LIDO).decisao).toBe('BOM');
    });

    const tirar = (extra: Partial<DecisaoIA>) =>
      aplicarFreios(
        bom({ decisao: 'DESCARTAR', so_valor_baixo: true, gancho_para_ligacao: '', ...extra }),
        LIDO,
      );
    it('"não serve" só pelo valor: acima de R$ 30 mil a gestão decide (Renato, 18/12)', () => {
      for (const valor_do_credor of [30_000.01, 50_000, 69_999, 0])
        expect(tirar({ valor_do_credor })).toMatchObject({
          decisao: 'CONFERIR',
          quem_resolve: 'regra_da_rgt',
        });
      for (const valor_do_credor of [20_000, 30_000])
        expect(tirar({ valor_do_credor }).decisao).toBe('DESCARTAR');
    });
    it('o valor não salva RPV, município nem outro estado', () => {
      expect(tirar({ valor_do_credor: 50_000, tipo: 'rpv' }).decisao).toBe('DESCARTAR');
      expect(tirar({ valor_do_credor: 50_000, esfera: 'municipal' }).decisao).toBe('DESCARTAR');
      expect(tirar({ valor_do_credor: 50_000, devedor: 'Estado da Bahia' }).decisao).toBe(
        'DESCARTAR',
      );
    });

    it('problema de prova junto com o valor: vai para o jurídico', () => {
      const r = aplicarFreios(bom({ valor_do_credor: 10_000, provas: [] }), LIDO);
      expect(r.decisao).toBe('CONFERIR');
      expect(r.quem_resolve).toBe('juridico');
    });
  });

  it.each([
    ['na fase', { fase: 'Precatório pago em parte (prioridade por idade)' }],
    [
      'na pendência',
      { pendencias: ['Credora recebeu a parcela superpreferencial; há saldo a receber.'] },
    ],
    [
      'na dúvida',
      {
        duvidas: [
          {
            pergunta: 'Já recebeu?',
            como_resolveu: 'leitura',
            resposta: 'Já recebeu uma parte pela doença.',
          },
        ],
      },
    ],
  ])('pago em parte nunca vale ligar sozinho: vai para a gestão (%s)', (_, extra) => {
    const r = aplicarFreios(bom(extra), LIDO);
    expect(r.decisao).toBe('CONFERIR');
    expect(r.quem_resolve).toBe('regra_da_rgt');
  });

  it('"prioridade na tramitação" não é pagamento', () => {
    const r = aplicarFreios(
      bom({ pendencias: ['Credora idosa, com prioridade na tramitação.'] }),
      LIDO,
    );
    expect(r.decisao).toBe('BOM');
  });

  it('descarta dívida de município quando a prova existe', () => {
    expect(aplicarFreios(bom({ decisao: 'DESCARTAR', esfera: 'municipal' }), LIDO).decisao).toBe(
      'DESCARTAR',
    );
  });
});

describe('montarPublicacoes', () => {
  const pub = (dia: string, texto: string) =>
    ({
      dataDisponibilizacao: dia,
      siglaTribunal: 'TJXX',
      orgao: { id: 1, nome: 'Vara' },
      classe: { codigo: '1', nome: 'Precatório' },
      tipoComunicacao: 'Intimação',
      destinatarios: [],
      advogados: [],
      texto,
    }) as unknown as Publicacao;

  it('põe a mais nova primeiro e junta repetidas', () => {
    const t = montarPublicacoes([
      pub('2026-01-01', 'velha'),
      pub('2026-12-01', 'nova'),
      pub('2026-12-01', 'nova'),
    ]);
    expect(t).toMatch(/^2 publicações distintas/);
    expect(t.indexOf('nova')).toBeLessThan(t.indexOf('velha'));
  });
  it('avisa quando não há nada', () => {
    expect(montarPublicacoes([])).toBe('Nenhuma publicação encontrada para esse número.');
  });
});

it('a decisão recusa campo a mais ou faltando', () => {
  expect(decisaoIASchema.safeParse(bom()).success).toBe(true);
  expect(decisaoIASchema.safeParse({ ...bom(), extra: 1 }).success).toBe(false);
  expect(decisaoIASchema.safeParse({ decisao: 'BOM' }).success).toBe(false);
});

describe('pago em parte: uma pessoa decide (Renato, 17/12/2026)', () => {
  it.each([
    'A pessoa pode pedir prioridade por idade e receber uma parte antes. Se isso acontecer, a compra vira um caso de saldo restante.',
    'Confirmar na ligação que essa parte ainda não foi paga. Se já tiver sido, o caso passa a ser de pagamento em parte, com saldo a receber.',
    'O credor é idoso e tem direito a receber uma parcela preferencial quando o Estado repassar o dinheiro do orçamento de 2027.',
    'A parcela superpreferencial só será paga com os recursos de 2027.',
    'A parcela superpreferencial foi concedida, mas ainda não foi paga.',
    'Confirmar se o credor já recebeu a parcela preferencial.',
  ])('prioridade que ainda não saiu não segura o "vale ligar": %s', (frase) => {
    expect(decide({ pendencias: [frase] }).decisao).toBe('BOM');
  });

  it.each([
    'O credor tem direito à parcela superpreferencial e já recebeu essa parte.',
    'A parcela superpreferencial foi paga em maio; o resto será pago em 2027.',
    'Já recebeu a parcela preferencial. Falta ver se há saldo.',
    'O precatório foi parcialmente pago.',
    'Houve pagamento parcial; ainda não se sabe o saldo.',
    'Há saldo a receber.',
  ])('o que já saiu continua indo para a gestão: %s', (frase) => {
    expect(decide({ pendencias: [frase] })).toMatchObject({
      decisao: 'CONFERIR',
      quem_resolve: 'regra_da_rgt',
    });
  });

  it.each([
    ['Não há sinal disso no texto.', 'BOM'],
    ['Sim, em 2024.', 'CONFERIR'],
  ])('a pergunta sozinha não é afirmação: resposta "%s" vira %s', (resposta, esperado) => {
    const duvidas = [
      { pergunta: 'Já recebeu uma parte por prioridade?', como_resolveu: 'Leitura', resposta },
    ];
    expect(aplicarFreios(bom({ duvidas }), LIDO).decisao).toBe(esperado);
  });

  const lido = `${LIDO} Requisição da parcela superpreferencial paga.`;
  const prova = [{ trecho: 'parcela superpreferencial paga', data: '2026-12-01' }];
  const decide = (extra: Partial<DecisaoIA>) =>
    aplicarFreios(bom({ provas: prova, gancho_para_ligacao: '', ...extra }), lido);

  it('"não serve" de crédito que a IA marcou como pago em parte vira conferir da gestão', () => {
    const r = decide({
      decisao: 'DESCARTAR',
      pago_em_parte: true,
      motivo_em_uma_frase: 'A prioridade por idade já foi paga e o que sobra é pequeno.',
    });
    expect(r).toMatchObject({ decisao: 'CONFERIR', quem_resolve: 'regra_da_rgt' });
  });

  it('"vale ligar" pago em parte também vai pra gestão', () => {
    expect(decide({ pago_em_parte: true })).toMatchObject({
      decisao: 'CONFERIR',
      quem_resolve: 'regra_da_rgt',
    });
  });

  it('pago por inteiro (a IA marca false) continua "não serve", com qualquer palavra', () => {
    for (const motivo_em_uma_frase of [
      'O precatório já foi pago por inteiro, sem saldo remanescente.',
      'Prioridade por idade concedida e o precatório foi quitado.',
      'Credor em estado de saúde grave recebeu todo o valor.',
    ])
      expect(
        decide({ decisao: 'DESCARTAR', pago_em_parte: false, motivo_em_uma_frase }).decisao,
      ).toBe('DESCARTAR');
  });

  it('pago em parte, mas com outro motivo que vale sozinho: continua "não serve"', () => {
    const base = { decisao: 'DESCARTAR' as const, pago_em_parte: true };
    expect(decide({ ...base, esfera: 'municipal', devedor: 'Município de Teste' }).decisao).toBe(
      'DESCARTAR',
    );
    expect(decide({ ...base, devedor: 'Estado de São Paulo' }).decisao).toBe('DESCARTAR');
    expect(decide({ ...base, tipo: 'rpv' }).decisao).toBe('DESCARTAR');
    expect(decide({ ...base, esfera: 'privada', devedor: 'Empresa de Teste' }).decisao).toBe(
      'DESCARTAR',
    );
    expect(decide({ ...base, tipo: 'nao_e_credito' }).decisao).toBe('DESCARTAR');
  });
});
