import { describe, expect, it } from 'vitest';
import {
  certidoesParaOCartorio,
  contarResultados,
  documentosSemPapel,
  faltaPuxar,
  juntarNomes,
  juntarRascunho,
  linhasDoResumo,
  novidadesDepoisDe,
  precisaDeGente,
  rascunhoRestricao,
  situacaoDasCertidoes,
  travaDaEspera,
  travaDaRestricao,
  type EstadoCertidao,
  type SituacaoCertidao,
} from './situacao';
import {
  CONSULTAS,
  DOCUMENTOS_DA_CONSULTA,
  EM_ANDAMENTO,
  SEM_CADASTRO,
  SO_NO_SITE,
  type Consulta,
  type ConsultaFeita,
  type Uf,
} from './tipos';

const HOJE = '2026-12-24';
const ANTES = '2026-12-24T09:00:00Z';
const PEDIDA = '2026-12-24T10:00:00Z';
const CHEGOU = '2026-12-24T10:03:00Z';
const DEPOIS = '2026-12-24T11:00:00Z';

/** Trabalhista de AL, limpa e valendo, com o PDF "pdf-1". */
const PRONTA: ConsultaFeita = {
  id: 'c-1',
  consulta: 'trabalhista',
  uf: 'AL',
  status: 'pronta',
  resultado: 'limpa',
  resumo: 'Nada consta.',
  detalhes: [],
  emitida_em: null,
  valida_ate: '2027-06-22',
  erro: null,
  documento_ids: ['pdf-1'],
  created_at: PEDIDA,
  concluida_em: CHEGOU,
  criado_por: 'u-1',
};
const PENDENCIA: Partial<ConsultaFeita> = {
  resultado: 'pendencia',
  resumo: 'Consta 1 processo contra o credor.',
  detalhes: ['0000001-11.2099.5.19.0001'],
};
const LIMPA: Partial<ConsultaFeita> = {
  resultado: 'limpa',
  resumo: 'Nada consta.',
  detalhes: [],
};
/** Puxada de novo, uma hora depois. */
const NOVA: Partial<ConsultaFeita> = { id: 'c-2', created_at: DEPOIS, concluida_em: DEPOIS };
const FALHOU: Partial<ConsultaFeita> = {
  id: 'c-2',
  status: 'falhou',
  resultado: null,
  resumo: null,
  valida_ate: null,
  erro: 'O órgão não respondeu. Tente de novo.',
  documento_ids: [],
  created_at: DEPOIS,
  concluida_em: DEPOIS,
};

const pdf = (id = 'pdf-1', uploaded_at = CHEGOU, tipo = 'certidao_trabalhista') => ({
  id,
  tipo,
  uploaded_at,
});
const situacoes = (
  consultas: Partial<ConsultaFeita>[],
  arquivos: ReturnType<typeof pdf>[] = [],
  {
    hojeIso = HOJE,
    diaIso = HOJE,
    uf = 'AL',
  }: { hojeIso?: string; diaIso?: string; uf?: Uf | null } = {},
) =>
  situacaoDasCertidoes({
    consultas: consultas.map((c) => ({ ...PRONTA, ...c })),
    arquivos,
    hojeIso,
    diaIso,
    uf,
  });
const uma = (s: SituacaoCertidao[], consulta: Consulta = 'trabalhista') =>
  s.find((c) => c.consulta === consulta)!;

describe('situação de cada certidão', () => {
  it('ninguém puxou nem anexou: as cinco vazias, na ordem da tela', () => {
    const s = situacoes([]);
    expect(s.map((c) => c.consulta)).toEqual([...CONSULTAS]);
    expect(new Set(s.map((c) => c.estado))).toEqual(new Set(['vazia']));
  });

  it('anexada à mão, sem consulta nossa', () => {
    expect(uma(situacoes([], [pdf()]))).toMatchObject({ estado: 'anexada', uf: null });
  });

  it('a cível federal só está anexada com o 1º e o 2º grau', () => {
    const g1 = pdf('a', ANTES, 'certidao_civel_federal_1_grau');
    const g2 = pdf('b', ANTES, 'certidao_civel_federal_2_grau');
    expect(uma(situacoes([], [g1]), 'federal_civel').estado).toBe('vazia');
    expect(uma(situacoes([], [g1, g2]), 'federal_civel').estado).toBe('anexada');
  });

  it.each(EM_ANDAMENTO)('%s aparece como puxando', (status) => {
    expect(uma(situacoes([{ status, resultado: null }]))).toMatchObject({
      estado: 'puxando',
      pedidaPor: 'u-1',
    });
  });

  it('limpa, com a validade', () => {
    expect(uma(situacoes([{}], [pdf()]))).toMatchObject({
      estado: 'limpa',
      validaAte: '2027-06-22',
      falha: null,
      tinhaPendencia: false,
      noLugar: true,
      esperar: false,
      pedidaPor: null,
      desde: CHEGOU,
    });
  });

  it('limpa, mas apagaram o PDF: volta a faltar', () => {
    expect(uma(situacoes([{}])).estado).toBe('vazia');
  });

  it('conferir mostra o motivo', () => {
    const c = uma(situacoes([{ resultado: 'conferir', resumo: 'Outro nome.' }], [pdf()]));
    expect(c).toMatchObject({ estado: 'conferir', motivo: 'Outro nome.' });
  });

  it('pendência aparece mesmo sem PDF, com os processos', () => {
    expect(uma(situacoes([{ ...PENDENCIA, documento_ids: [] }]))).toMatchObject({
      estado: 'pendencia',
      motivo: 'Consta 1 processo contra o credor.',
      detalhes: ['0000001-11.2099.5.19.0001'],
    });
  });

  it('vale até o último dia; se o dia que importa é o seguinte, está vencida', () => {
    const c = [{ valida_ate: '2027-01-10' }];
    expect(uma(situacoes(c, [pdf()], { diaIso: '2027-01-10' })).estado).toBe('limpa');
    expect(uma(situacoes(c, [pdf()], { diaIso: '2027-01-11' }))).toMatchObject({
      estado: 'vencida',
      validaAte: '2027-01-10',
    });
  });

  it('para conferir e vencida ao mesmo tempo: vencida, sem perder o motivo', () => {
    const c = {
      resultado: 'conferir',
      resumo: 'Saiu com outro nome.',
      valida_ate: '2026-12-01',
    } as const;
    const s = situacoes([c], [pdf()]);
    expect(uma(s)).toMatchObject({ estado: 'vencida', motivo: 'Saiu com outro nome.' });
    expect(linhasDoResumo(s)).toEqual(['Trabalhista: Venceu em 01/12/2026. Saiu com outro nome']);
  });

  it('só vencida: a data basta, sem motivo', () => {
    const c = uma(situacoes([{ valida_ate: '2026-12-01' }], [pdf()]));
    expect(c).toMatchObject({ estado: 'vencida', motivo: null, validaAte: '2026-12-01' });
  });

  it('pendência vencida continua pendência', () => {
    const c = uma(situacoes([{ ...PENDENCIA, valida_ate: '2026-12-01' }], [pdf()]));
    expect(c.estado).toBe('pendencia');
  });

  it('o nome diz de onde é a certidão', () => {
    const s = situacoes([{ consulta: 'federal_civel' }, { consulta: 'tributos_estaduais' }]);
    expect(uma(s, 'federal_civel').nome).toBe('Cível federal (TRF5)');
    expect(uma(s, 'tributos_estaduais').nome).toBe('Impostos do estado (AL)');
  });
});

describe('nada consta, mas o PDF não abriu', () => {
  /** `erro` numa "pronta": é assim que puxar.ts marca a limpa que ficou sem o arquivo. */
  const SEM_PDF: Partial<ConsultaFeita> = {
    resultado: 'conferir',
    resumo: 'Nada consta. O PDF não abriu: baixe no site do órgão e anexe.',
    erro: 'O PDF não abriu.',
    documento_ids: [],
  };

  it('fica para conferir, dizendo o que fazer, e não conta como falha', () => {
    expect(uma(situacoes([SEM_PDF]))).toMatchObject({
      estado: 'conferir',
      motivo: SEM_PDF.resumo,
      falha: null,
    });
  });

  it('baixaram no site e anexaram: resolvida, sem pedir explicação', () => {
    const s = situacoes([SEM_PDF], [pdf('a-mao', DEPOIS)]);
    expect(uma(s)).toMatchObject({
      estado: 'limpa',
      motivo: 'Nada consta.',
      validaAte: '2027-06-22',
      tinhaPendencia: false,
    });
    expect(travaDaRestricao(s, false, '')).toBeNull();
  });

  it('o arquivo que já estava lá antes da resposta não resolve', () => {
    expect(uma(situacoes([SEM_PDF], [pdf('a-mao', ANTES)])).estado).toBe('conferir');
  });

  it('cível federal: precisa dos dois graus', () => {
    const civel = { ...SEM_PDF, consulta: 'federal_civel' as const };
    const g1 = pdf('a', DEPOIS, 'certidao_civel_federal_1_grau');
    const g2 = pdf('b', DEPOIS, 'certidao_civel_federal_2_grau');
    expect(uma(situacoes([civel], [g1]), 'federal_civel').estado).toBe('conferir');
    expect(uma(situacoes([civel], [g1, g2]), 'federal_civel').estado).toBe('limpa');
  });

  it('anexaram a que a tela pediu, e depois o credor mudou de estado: não passa em silêncio', () => {
    const c = { ...SEM_PDF, consulta: 'tributos_estaduais' as const };
    const arquivo = pdf('a-mao', DEPOIS, DOCUMENTOS_DA_CONSULTA.tributos_estaduais[0]);
    const s = situacoes([c], [arquivo], { uf: 'SP' });
    expect(uma(s, 'tributos_estaduais')).toMatchObject({
      estado: 'outro_estado',
      motivo:
        'Saiu para AL, mas o credor mora em SP. Anexaram outro arquivo: confira de onde ele é.',
    });
    expect(faltaPuxar(s, 'SP')).toContain('tributos_estaduais');
  });

  it('não é problema para quem aprovou a compra', () => {
    expect(novidadesDepoisDe(situacoes([SEM_PDF]), null)).toEqual([]);
  });
});

describe('puxada mais de uma vez', () => {
  it('vale a mais nova, em qualquer ordem da lista', () => {
    const lista = [PENDENCIA, NOVA];
    expect(uma(situacoes(lista, [pdf()])).estado).toBe('limpa');
    expect(uma(situacoes(lista.toReversed(), [pdf()])).estado).toBe('limpa');
    expect(uma(situacoes([{}, { ...NOVA, ...PENDENCIA }], [pdf()])).estado).toBe('pendencia');
  });

  it('falhou depois de pronta: vale a anterior, e a falha aparece', () => {
    expect(uma(situacoes([{}, FALHOU], [pdf()]))).toMatchObject({
      estado: 'limpa',
      falha: 'O órgão não respondeu. Tente de novo.',
    });
    expect(uma(situacoes([PENDENCIA, FALHOU], [pdf()])).estado).toBe('pendencia');
  });

  it('só falhou: continua vazia, com o erro', () => {
    expect(uma(situacoes([FALHOU]))).toMatchObject({ estado: 'vazia', falha: FALHOU.erro });
    expect(uma(situacoes([{ ...FALHOU, erro: null }])).falha).toBe('Não deu para puxar.');
  });

  it('tentando de novo: a falha antiga some', () => {
    const s = situacoes([
      { ...FALHOU, created_at: ANTES },
      { status: 'esperando', resultado: null },
    ]);
    expect(uma(s)).toMatchObject({ estado: 'puxando', falha: null });
  });
});

describe('desde quando o órgão responde isto', () => {
  /** A pendência do TRF5 que chegou no dia `n`; em `c`, o que veio de diferente. */
  const no = (n: number, c: Partial<ConsultaFeita> = {}): Partial<ConsultaFeita> => {
    const dia = `2026-12-${n}T10:00:00Z`;
    return {
      ...PENDENCIA,
      id: `c-${n}`,
      consulta: 'federal_civel',
      created_at: dia,
      concluida_em: dia,
      ...c,
    };
  };
  const desde = (lista: Partial<ConsultaFeita>[]) =>
    uma(situacoes(lista), 'federal_civel').desde?.slice(8, 10);

  it.each<[string, Partial<ConsultaFeita>[], string]>([
    ['uma resposta só', [no(20)], '20'],
    ['três iguais seguidas: a primeira', [no(18), no(19), no(20)], '18'],
    ['limpa no meio: recomeça na volta', [no(17), no(18, LIMPA), no(19), no(20)], '19'],
    ['outra frase: recomeça', [no(18, { resumo: 'Constam 2 processos.' }), no(20)], '20'],
    ['mesma frase, outro processo: recomeça', [no(18, { detalhes: ['outro'] }), no(20)], '20'],
    ['só a validade mudou: é a mesma', [no(18, { valida_ate: '2027-01-01' }), no(20)], '18'],
    [
      'tentativa que falhou no meio não conta',
      [no(18), no(19, { status: 'falhou' }), no(20)],
      '18',
    ],
    ['outro tribunal no meio não conta', [no(18), no(19, { ...LIMPA, uf: 'SP' }), no(20)], '18'],
    [
      'estado vizinho, mesmo tribunal: conta',
      [no(18), no(19, { ...LIMPA, uf: 'PE' }), no(20)],
      '20',
    ],
    ['vizinho que disse o mesmo: a primeira', [no(18, { uf: 'PE' }), no(20)], '18'],
  ])('%s', (_, lista, dia) => {
    expect(desde(lista)).toBe(dia);
    expect(desde(lista.toReversed())).toBe(dia);
  });

  it('é a hora em que a resposta chegou, não a do clique', () => {
    expect(uma(situacoes([PENDENCIA])).desde).toBe(CHEGOU);
    expect(uma(situacoes([{ ...PENDENCIA, concluida_em: null }])).desde).toBe(PEDIDA);
  });

  it('anexar um arquivo depois não muda a data', () => {
    const c = uma(situacoes([PENDENCIA], [pdf('a-mao', DEPOIS)]));
    expect(c).toMatchObject({ estado: 'conferir', desde: CHEGOU });
  });

  it('sem resposta do órgão valendo não há data', () => {
    expect(uma(situacoes([])).desde).toBeNull();
    expect(uma(situacoes([{ status: 'esperando' }])).desde).toBeNull();
    expect(uma(situacoes([FALHOU])).desde).toBeNull();
  });

  it('puxar de novo e vir igual não é novidade para quem aprovou; vir diferente é', () => {
    const aprovada = '2026-12-19T10:00:00Z';
    const novidades = (c: Partial<ConsultaFeita>) =>
      novidadesDepoisDe(situacoes([no(18), no(20, c)]), aprovada);
    expect(novidades({})).toEqual([]);
    expect(novidades({ resumo: 'Constam 2 processos.' })).toEqual([
      'Cível federal (TRF5): Constam 2 processos.',
    ]);
  });

  it('disseram que estava resolvido, e o órgão repete: é novidade', () => {
    const dia19 = '2026-12-19T10:00:00Z';
    const g1 = pdf('a', dia19, 'certidao_civel_federal_1_grau');
    const g2 = pdf('b', dia19, 'certidao_civel_federal_2_grau');
    const quando = (arquivos: ReturnType<typeof pdf>[]) =>
      uma(situacoes([no(18), no(20)], arquivos), 'federal_civel');
    expect(quando([g1, g2])).toMatchObject({ estado: 'pendencia', desde: no(20).concluida_em });
    // Trocar só um dos dois graus não é dizer que resolveu.
    expect(quando([g1]).desde).toBe(no(18).concluida_em);
  });

  it('a mesma pendência, desta vez sem o PDF, não é novidade', () => {
    const semPdf = `${PENDENCIA.resumo} O PDF não abriu: baixe no site do órgão e anexe.`;
    expect(desde([no(18), no(20, { resumo: semPdf, documento_ids: [] })])).toBe('18');
  });
});

describe('vence antes do cartório: quando adianta puxar de novo', () => {
  /** Cartório no dia 15/01, com uma certidão que chegou em `chegou`. */
  const noCartorio = (chegou: string, c: Partial<ConsultaFeita> = {}) =>
    situacoes(
      [{ valida_ate: '2027-01-10', created_at: chegou, concluida_em: chegou, ...c }],
      [pdf()],
      { diaIso: '2027-01-15' },
    );

  it.each([
    // Deu 17 dias de prazo: só a partir de 29/12 a nova chega ao dia 15/01.
    ['o prazo que o órgão deu manda', CHEGOU, {}, '2026-12-29'],
    ['prazo folgado: espera 3 dias', CHEGOU, { emitida_em: '2026-10-01' }, '2026-12-27'],
    // 23h do dia 22 em Maceió: em Londres já é dia 23.
    [
      'os 3 dias são os do Brasil',
      '2026-12-23T02:00:00Z',
      { emitida_em: '2026-10-01' },
      '2026-12-25',
    ],
    ['já passaram os 3 dias', '2026-12-21T10:00:00Z', { emitida_em: '2026-10-01' }, null],
    [
      'já venceu: o órgão dá outra',
      CHEGOU,
      { emitida_em: '2026-10-01', valida_ate: '2026-12-23' },
      null,
    ],
    ['nunca passa do dia do cartório', CHEGOU, { valida_ate: HOJE }, '2027-01-15'],
  ])('%s', (_, chegou, c, dia) => {
    const s = noCartorio(chegou, c);
    expect(uma(s)).toMatchObject({ estado: 'vencida', puxarDesde: dia, esperar: dia !== null });
    expect(faltaPuxar(s, 'AL').includes('trabalhista')).toBe(dia === null);
  });

  it('a Receita devolve a mesma até vencer: só no dia seguinte ao vencimento', () => {
    const s = noCartorio('2026-12-01T10:00:00Z', {
      consulta: 'tributos_federais',
      emitida_em: '2026-07-14',
    });
    expect(uma(s, 'tributos_federais').puxarDesde).toBe('2027-01-11');
  });

  it('vale no dia do cartório: limpa, sem espera', () => {
    const c = uma(noCartorio(CHEGOU, { valida_ate: '2027-01-15' }));
    expect(c).toMatchObject({ estado: 'limpa', esperar: false, puxarDesde: null });
  });

  it('a resposta ruim que chegou depois da compra é novidade mesmo assim', () => {
    const s = noCartorio(CHEGOU, { resultado: 'conferir', resumo: 'Tem dívida parcelada.' });
    expect(novidadesDepoisDe(s, ANTES)).toEqual(['Trabalhista: Tem dívida parcelada.']);
    expect(novidadesDepoisDe(noCartorio(CHEGOU), ANTES)).toEqual([]);
  });

  it('subiram outro arquivo: a validade conhecida não some, e pede para olhar o novo', () => {
    const s = situacoes([{ valida_ate: '2027-01-10' }], [pdf(), pdf('a-mao', DEPOIS)], {
      diaIso: '2027-01-15',
    });
    expect(uma(s)).toMatchObject({
      estado: 'vencida',
      validaAte: '2027-01-10',
      motivo: 'Anexaram outro arquivo: confira até quando ele vale.',
      problema: false,
    });
  });
});

describe('certidão de um lugar onde o credor não mora', () => {
  const g1 = pdf('pdf-1', CHEGOU, 'certidao_civel_federal_1_grau');
  const g2 = pdf('pdf-2', CHEGOU, 'certidao_civel_federal_2_grau');
  const estadual = pdf('pdf-3', CHEGOU, 'cnd_tributos_estaduais');
  /** As três certidões limpas, puxadas para `uf`, com o credor morando em AL. */
  const puxadasPara = (uf: Uf) =>
    situacoes(
      [
        { uf },
        { uf, consulta: 'federal_civel', documento_ids: ['pdf-1', 'pdf-2'] },
        { uf, consulta: 'tributos_estaduais', documento_ids: ['pdf-3'] },
      ],
      [pdf(), g1, g2, estadual],
    );

  it('limpa, mas de outro estado: não vale; a nacional vale', () => {
    const s = puxadasPara('AM');
    expect(uma(s, 'federal_civel')).toMatchObject({
      estado: 'outro_estado',
      nome: 'Cível federal (TRF1)',
      motivo: 'Saiu para TRF1, mas o credor mora em AL.',
    });
    expect(uma(s, 'tributos_estaduais')).toMatchObject({
      estado: 'outro_estado',
      motivo: 'Saiu para AM, mas o credor mora em AL.',
    });
    expect(uma(s).estado).toBe('limpa');
  });

  it('estado vizinho do mesmo tribunal: a federal vale, a do estado não', () => {
    const s = puxadasPara('PE');
    expect(uma(s, 'federal_civel').estado).toBe('limpa');
    expect(uma(s, 'tributos_estaduais').estado).toBe('outro_estado');
  });

  const AM = { consulta: 'tributos_estaduais', uf: 'AM' } as const;
  const AL = { ...NOVA, consulta: 'tributos_estaduais', uf: 'AL' } as const;

  it('vale a do lugar certo, mesmo que a de fora seja mais nova', () => {
    const s = situacoes([AL, { ...AM, created_at: '2026-12-24T12:00:00Z' }], [estadual]);
    expect(uma(s, 'tributos_estaduais')).toMatchObject({ estado: 'limpa', uf: 'AL' });
  });

  it('a pendência de fora continua à vista, mas a do estado certo ainda falta', () => {
    const s = situacoes([{ ...AM, ...PENDENCIA }]);
    expect(uma(s, 'tributos_estaduais')).toMatchObject({
      estado: 'pendencia',
      noLugar: false,
      motivo: 'Saiu para AM, mas o credor mora em AL. Consta 1 processo contra o credor.',
    });
    expect(documentosSemPapel(s)).toEqual([]);
    expect(faltaPuxar(s, 'AL')).toContain('tributos_estaduais');
  });

  it('pendência de fora no cartório: manda puxar a do estado certo', () => {
    const s = situacoes([{ ...AM, ...PENDENCIA }]);
    expect(certidoesParaOCartorio(s).refazer).toHaveLength(1);
  });

  it('noLugar: a nacional e a do mesmo tribunal servem; a de outro estado não', () => {
    const lugar = (uf: Uf) =>
      puxadasPara(uf).flatMap((c) => (c.estado === 'vazia' ? [] : [[c.consulta, c.noLugar]]));
    expect(lugar('PE')).toEqual([
      ['federal_civel', true],
      ['trabalhista', true],
      ['tributos_estaduais', false],
    ]);
    expect(lugar('AM')).toEqual([
      ['federal_civel', false],
      ['trabalhista', true],
      ['tributos_estaduais', false],
    ]);
  });

  it('anexaram a certa à mão: resolvida', () => {
    const s = situacoes([AM], [pdf('a-mao', DEPOIS, 'cnd_tributos_estaduais')]);
    expect(uma(s, 'tributos_estaduais')).toMatchObject({ estado: 'anexada', noLugar: true });
  });

  describe('sem o estado do credor no cadastro', () => {
    const semUf = (c: Partial<ConsultaFeita> = {}) =>
      situacoes([{ ...AM, ...c }, {}], [estadual, pdf()], { uf: null });

    it('a que depende do lugar não fica verde; a nacional fica', () => {
      const s = semUf();
      expect(uma(s, 'tributos_estaduais')).toMatchObject({
        estado: 'conferir',
        motivo: 'Falta no cadastro o estado do credor.',
        noLugar: true,
      });
      expect(uma(s).estado).toBe('limpa');
      expect(travaDaRestricao(s, false, '')).toBe(
        'Escreva o que você conferiu em Impostos do estado (AM).',
      );
    });

    it('pendência e vencida continuam dizendo o que são', () => {
      const pendente = semUf(PENDENCIA);
      expect(uma(pendente, 'tributos_estaduais').estado).toBe('pendencia');
      expect(documentosSemPapel(pendente)).toEqual(['cnd_tributos_estaduais']);
      const vencida = semUf({ valida_ate: '2026-12-01' });
      expect(uma(vencida, 'tributos_estaduais').estado).toBe('vencida');
    });

    it('anexada à mão: não depende do cadastro', () => {
      const s = situacoes([AM], [pdf('a-mao', DEPOIS, 'cnd_tributos_estaduais')], { uf: null });
      expect(uma(s, 'tributos_estaduais').estado).toBe('anexada');
    });
  });
});

describe('pendência achada em outro lugar', () => {
  /** Morava em AL, com processo no TRF5; o cadastro mudou para SP. */
  const civel = (c: Partial<ConsultaFeita>) => ({ ...c, consulta: 'federal_civel' as const });
  const EM_AL = civel({ ...PENDENCIA, uf: 'AL' });
  const EM_SP = civel({ ...NOVA, uf: 'SP' });
  const pdfs = [
    pdf('pdf-1', CHEGOU, 'certidao_civel_federal_1_grau'),
    pdf('pdf-2', CHEGOU, 'certidao_civel_federal_2_grau'),
  ];
  const naSP = (consultas: Partial<ConsultaFeita>[], diaIso = HOJE) =>
    situacoes(consultas, pdfs, { uf: 'SP', diaIso });

  it('ainda não puxou para o lugar novo: segue pendência', () => {
    expect(uma(naSP([EM_AL]), 'federal_civel')).toMatchObject({
      estado: 'pendencia',
      noLugar: false,
    });
  });

  it('a limpa do lugar novo não apaga: fica para conferir, dizendo de onde é', () => {
    expect(uma(naSP([EM_AL, EM_SP]), 'federal_civel')).toMatchObject({
      estado: 'conferir',
      nome: 'Cível federal (TRF3)',
      tinhaPendencia: true,
      motivo: 'Puxada antes para TRF5: Consta 1 processo contra o credor.',
      detalhes: ['0000001-11.2099.5.19.0001'],
    });
  });

  it('o mesmo tribunal respondeu de novo, sem pendência: a antiga sai', () => {
    const depois = { id: 'c-3', created_at: DEPOIS, concluida_em: DEPOIS };
    for (const uf of ['AL', 'PE'] as const) {
      const s = naSP([EM_AL, EM_SP, civel({ ...depois, uf })]);
      expect(uma(s, 'federal_civel')).toMatchObject({ estado: 'limpa', tinhaPendencia: false });
    }
  });

  it('a nova tentativa naquele tribunal falhou: a pendência continua à vista', () => {
    const s = naSP([EM_AL, EM_SP, civel({ ...FALHOU, id: 'c-3', uf: 'AL' })]);
    expect(uma(s, 'federal_civel').tinhaPendencia).toBe(true);
  });

  it('a do lugar novo também tem pendência: é ela que aparece', () => {
    const s = naSP([EM_AL, { ...EM_SP, ...PENDENCIA }]);
    expect(uma(s, 'federal_civel')).toMatchObject({
      estado: 'pendencia',
      uf: 'SP',
      motivo:
        'Consta 1 processo contra o credor. Puxada antes para TRF5: Consta 1 processo contra o credor.',
    });
  });

  it('a do lugar novo é para conferir e anexaram um arquivo: a antiga não some', () => {
    const maos = [
      pdf('a', '2026-12-24T12:00:00Z', 'certidao_civel_federal_1_grau'),
      pdf('b', '2026-12-24T12:00:00Z', 'certidao_civel_federal_2_grau'),
    ];
    const duvida = { ...EM_SP, resultado: 'conferir' as const, resumo: 'Saiu com outro nome.' };
    const c = uma(situacoes([EM_AL, duvida], maos, { uf: 'SP' }), 'federal_civel');
    expect(c).toMatchObject({ estado: 'conferir', tinhaPendencia: true });
    expect(c.motivo).toMatch(/Saiu com outro nome\. Puxada antes para TRF5: Consta 1 processo/);
  });

  it('a renovada no cartório só ficou sem o PDF: não é novidade para quem decidiu', () => {
    const janeiro = '2027-01-05T10:00:00Z';
    const semPdf = {
      ...EM_SP,
      id: 'c-3',
      created_at: janeiro,
      concluida_em: janeiro,
      resultado: 'conferir' as const,
      resumo: 'Nada consta. O PDF não abriu: baixe no site do órgão e anexe.',
      erro: 'O PDF não abriu.',
    };
    expect(novidadesDepoisDe(naSP([EM_AL, EM_SP, semPdf]), '2026-12-28T10:00:00Z')).toEqual([]);
  });

  it('a do lugar novo venceu: tem que ser puxada de novo, e a antiga segue à vista', () => {
    const s = naSP([EM_AL, { ...EM_SP, valida_ate: '2026-12-23' }]);
    expect(uma(s, 'federal_civel')).toMatchObject({
      estado: 'vencida',
      tinhaPendencia: true,
      motivo: 'Puxada antes para TRF5: Consta 1 processo contra o credor.',
    });
    expect(faltaPuxar(s, 'SP')).toContain('federal_civel');
  });

  it('nenhuma é do lugar novo: outro estado, com a pendência antiga no motivo', () => {
    expect(uma(naSP([EM_AL, { ...EM_SP, uf: 'AM' }]), 'federal_civel')).toMatchObject({
      estado: 'outro_estado',
      tinhaPendencia: true,
      motivo:
        'Saiu para TRF1, mas o credor mora em SP. Puxada antes para TRF5: Consta 1 processo contra o credor.',
    });
  });

  it('anexaram a do lugar novo à mão: a antiga ainda pede explicação', () => {
    const maos = [
      pdf('a', '2026-12-24T12:00:00Z', 'certidao_civel_federal_1_grau'),
      pdf('b', '2026-12-24T12:00:00Z', 'certidao_civel_federal_2_grau'),
    ];
    const s = situacoes([EM_AL, EM_SP], maos, { uf: 'SP' });
    expect(uma(s, 'federal_civel')).toMatchObject({ estado: 'conferir', tinhaPendencia: true });
  });

  it('a do lugar novo também é para conferir: os dois motivos aparecem', () => {
    const s = naSP([EM_AL, { ...EM_SP, resultado: 'conferir', resumo: 'Saiu com outro nome.' }]);
    expect(uma(s, 'federal_civel').motivo).toMatch(
      /^Saiu com outro nome\. Puxada antes para TRF5: /,
    );
  });

  it('renovar a limpa no cartório não faz a pendência antiga virar novidade', () => {
    const janeiro = '2027-01-05T10:00:00Z';
    const renovada = { ...EM_SP, id: 'c-3', created_at: janeiro, concluida_em: janeiro };
    const s = naSP([EM_AL, EM_SP, renovada]);
    expect(uma(s, 'federal_civel').desde).toBe(CHEGOU);
    expect(novidadesDepoisDe(s, '2026-12-28T10:00:00Z')).toEqual([]);
  });
});

describe('arquivo trocado à mão depois da resposta', () => {
  const meu = pdf('a-mao', DEPOIS);

  it('pendência não some: vira conferir e lembra o que o órgão disse', () => {
    expect(uma(situacoes([PENDENCIA], [pdf(), meu]))).toMatchObject({
      estado: 'conferir',
      tinhaPendencia: true,
      motivo:
        'Anexaram outro arquivo depois. O órgão tinha respondido: Consta 1 processo contra o credor.',
    });
  });

  it('conferir também não some: o comprovante anexado não apaga a dívida', () => {
    const s = situacoes([{ resultado: 'conferir', resumo: 'Tem dívida parcelada.' }], [meu]);
    expect(uma(s)).toMatchObject({
      estado: 'conferir',
      tinhaPendencia: false,
      motivo: 'Anexaram outro arquivo depois. O órgão tinha respondido: Tem dívida parcelada.',
    });
    expect(travaDaRestricao(s, false, '')).toBe('Escreva o que você conferiu em Trabalhista.');
  });

  it('a limpa que ainda vale continua limpa, com a validade', () => {
    const c = uma(situacoes([{}], [pdf(), meu]));
    expect(c).toMatchObject({ estado: 'limpa', validaAte: '2027-06-22' });
  });

  it('a limpa que venceu fica resolvida', () => {
    const c = uma(situacoes([{ valida_ate: '2026-12-01' }], [meu]));
    expect(c).toMatchObject({ estado: 'anexada', validaAte: null, motivo: null });
  });

  it('arquivo anexado antes da resposta não conta como troca', () => {
    const c = uma(situacoes([PENDENCIA], [pdf('a-mao', ANTES)]));
    expect(c.estado).toBe('pendencia');
  });

  it('o PDF que a própria plataforma guardou não conta como troca', () => {
    expect(uma(situacoes([PENDENCIA], [pdf('pdf-1', DEPOIS)])).estado).toBe('pendencia');
  });

  it('cível federal: trocar só um dos dois graus não resolve', () => {
    const c = { ...PENDENCIA, consulta: 'federal_civel' as const };
    const g1 = pdf('a', DEPOIS, 'certidao_civel_federal_1_grau');
    const g2 = pdf('b', DEPOIS, 'certidao_civel_federal_2_grau');
    expect(uma(situacoes([c], [g1]), 'federal_civel').estado).toBe('pendencia');
    expect(uma(situacoes([c], [g1, g2]), 'federal_civel').estado).toBe('conferir');
  });
});

/** Uma situação pronta, para testar as contas da tela. */
const sit = (
  consulta: Consulta,
  estado: EstadoCertidao,
  resto: Partial<SituacaoCertidao> = {},
): SituacaoCertidao => ({
  consulta,
  nome: consulta,
  uf: 'AL',
  estado,
  motivo: null,
  detalhes: [],
  validaAte: null,
  falha: null,
  soNoSite: null,
  site: null,
  falta: null,
  tinhaPendencia: false,
  noLugar: true,
  esperar: false,
  puxarDesde: null,
  problema: estado === 'pendencia' || estado === 'conferir',
  pedidaPor: null,
  desde: null,
  ...resto,
});

describe('faltaPuxar', () => {
  it('nada foi feito: as cinco, mesmo sem saber o estado do credor', () => {
    expect(faltaPuxar(situacoes([]), null)).toEqual([...CONSULTAS]);
  });

  it.each([
    ['vazia', true],
    ['vencida', true],
    ['outro_estado', true],
    ['anexada', false],
    ['puxando', false],
    ['limpa', false],
    ['conferir', false],
    ['pendencia', false],
  ] as const)('%s: puxa de novo? %s', (estado, puxa) => {
    expect(faltaPuxar([sit('tributos_estaduais', estado)], 'AL')).toHaveLength(puxa ? 1 : 0);
  });

  it('acabou de sair e não vale até o cartório: pagar de novo traria a mesma', () => {
    expect(faltaPuxar([sit('tributos_federais', 'vencida', { esperar: true })], 'AL')).toEqual([]);
  });

  const cinco = CONSULTAS.map((c) => sit(c, 'limpa'));

  it('credor mudou de AL para SP: as federais e a do estado, não as nacionais', () => {
    expect(faltaPuxar(cinco, 'SP')).toEqual([
      'federal_civel',
      'federal_criminal',
      'tributos_estaduais',
    ]);
  });

  it('de AL para PE o tribunal é o mesmo: só a do estado', () => {
    expect(faltaPuxar(cinco, 'PE')).toEqual(['tributos_estaduais']);
  });

  it('sem o estado do credor não refaz o que já veio', () => {
    expect(faltaPuxar(cinco, null)).toEqual([]);
  });

  it('a que está sendo puxada não é paga de novo ao trocar de estado', () => {
    expect(faltaPuxar([sit('tributos_estaduais', 'puxando')], 'SP')).toEqual([]);
  });

  it('a anexada à mão não é paga ao trocar de estado', () => {
    expect(faltaPuxar([sit('tributos_estaduais', 'anexada')], 'SP')).toEqual([]);
  });

  it('pendência em AL e o credor agora mora em SP: puxa a de SP', () => {
    expect(faltaPuxar([sit('tributos_estaduais', 'pendencia')], 'SP')).toHaveLength(1);
  });
});

it('travaDaEspera: só segura enquanto chega certidão, e diz qual', () => {
  const s = [sit('trabalhista', 'puxando'), sit('federal_civel', 'puxando')];
  expect(travaDaEspera([...s, sit('tributos_federais', 'pendencia')])).toBe(
    'Ainda está puxando: trabalhista e federal_civel. Espere terminar.',
  );
  expect(
    travaDaEspera([sit('trabalhista', 'pendencia'), sit('federal_civel', 'vazia')]),
  ).toBeNull();
});

describe('travaDaRestricao', () => {
  it('ainda puxando: espera, com ou sem restrição', () => {
    const s = [sit('trabalhista', 'puxando')];
    expect(travaDaRestricao(s, false, '')).toMatch(/^Ainda está puxando: trabalhista/);
    expect(travaDaRestricao(s, true, 'texto')).toMatch(/^Ainda está puxando/);
  });

  it('pendência não segue como "Sem restrição", nem com texto escrito', () => {
    const s = [sit('trabalhista', 'pendencia'), sit('federal_civel', 'pendencia')];
    expect(travaDaRestricao(s, false, 'está tudo certo')).toMatch(
      /^Tem pendência em trabalhista e federal_civel\./,
    );
  });

  it.each(['pendencia', 'outro_estado', 'vencida', 'conferir'] as const)(
    '%s segue como "Com restrição"',
    (e) => expect(travaDaRestricao([sit('trabalhista', e)], true, 'tem 1 processo')).toBeNull(),
  );

  it('de outro estado: escrever não resolve, tem que puxar de novo', () => {
    expect(travaDaRestricao([sit('federal_civel', 'outro_estado')], false, 'está certo')).toBe(
      'Saiu para outro estado: federal_civel. Puxe de novo.',
    );
  });

  it.each([
    ['vencida', 'Venceu: trabalhista. Puxe de novo ou escreva por que segue assim.'],
    ['conferir', 'Escreva o que você conferiu em trabalhista.'],
  ] as const)('%s: só segue "Sem restrição" com o motivo escrito', (e, trava) => {
    const s = [sit('trabalhista', e)];
    expect(travaDaRestricao(s, false, '  ')).toBe(trava);
    expect(travaDaRestricao(s, false, 'Abri o PDF, está certo.')).toBeNull();
  });

  describe('o órgão tinha achado pendência', () => {
    const s = situacoes([PENDENCIA], [pdf('a-mao', DEPOIS)]);
    const TINHA = 'O órgão tinha achado pendência em Trabalhista. Escreva por que está resolvida.';

    it('pede a explicação', () => {
      expect(travaDaRestricao(s, false, '')).toBe(TINHA);
      expect(travaDaRestricao(s, false, 'Processo encerrado, certidão nova anexada.')).toBeNull();
    });

    it('o rascunho que a plataforma escreveu não conta como explicação', () => {
      const rascunho = rascunhoRestricao(s);
      expect(travaDaRestricao(s, false, rascunho)).toBe(TINHA);
      expect(travaDaRestricao(s, false, `\n${rascunho}  `)).toBe(TINHA);
      expect(travaDaRestricao(s, false, `${rascunho}\nJá foi pago.`)).toBeNull();
    });

    it('nem uma parte do rascunho, nem as linhas em outra ordem', () => {
      const duas = [
        sit('trabalhista', 'conferir', { tinhaPendencia: true }),
        sit('tributos_federais', 'conferir', { tinhaPendencia: true }),
      ];
      const linhas = rascunhoRestricao(duas).split('\n');
      const comTexto = (...t: string[]) => travaDaRestricao(duas, false, t.join('\n'));
      expect(comTexto(linhas[0])).toMatch(/^O órgão tinha achado pendência/);
      expect(comTexto(linhas[1], '', ` ${linhas[0]} `)).toMatch(/^O órgão tinha achado pendência/);
      expect(comTexto(linhas[1], 'Já foi pago.', linhas[0])).toBeNull();
    });

    it('completar a linha da plataforma conta como explicação', () => {
      expect(travaDaRestricao(s, false, `${rascunhoRestricao(s)} Já foi pago.`)).toBeNull();
    });
  });

  it('vários problemas: o mais grave primeiro', () => {
    const todos = [
      sit('federal_civel', 'conferir'),
      sit('federal_criminal', 'vencida'),
      sit('trabalhista', 'conferir', { tinhaPendencia: true }),
      sit('tributos_federais', 'outro_estado'),
      sit('tributos_estaduais', 'pendencia'),
    ];
    const comeco = (n: number) => travaDaRestricao(todos.slice(0, n), false, '')?.split(' ')[0];
    expect([5, 4, 3, 2, 1].map(comeco)).toEqual(['Tem', 'Saiu', 'O', 'Venceu:', 'Escreva']);
  });

  it('limpa e anexada à mão não travam', () => {
    const s = [sit('trabalhista', 'limpa'), sit('federal_civel', 'anexada')];
    expect(travaDaRestricao(s, false, '')).toBeNull();
  });
});

describe('textos prontos', () => {
  it('rascunho: uma linha por pendência, e vazio quando não há', () => {
    expect(
      rascunhoRestricao([
        sit('trabalhista', 'pendencia', { nome: 'Trabalhista', motivo: 'Consta 1 processo.' }),
        sit('federal_civel', 'pendencia', { nome: 'Cível federal (TRF5)' }),
        sit('tributos_federais', 'conferir', { motivo: 'não entra' }),
        sit('tributos_estaduais', 'conferir', { motivo: 'Tinha dívida.', tinhaPendencia: true }),
      ]),
    ).toBe(
      'Trabalhista: Consta 1 processo.\nCível federal (TRF5): tem pendência.\ntributos_estaduais: Tinha dívida.',
    );
    expect(rascunhoRestricao([sit('trabalhista', 'limpa')])).toBe('');
  });

  it('juntarRascunho: soma o que falta sem apagar nem repetir', () => {
    expect(juntarRascunho('', 'A: x\nB: y')).toBe('A: x\nB: y');
    expect(juntarRascunho('Serasa limpo.\n', 'A: x')).toBe('Serasa limpo.\nA: x');
    expect(juntarRascunho('A: x\nLiguei para ele.', 'A: x\nB: y')).toBe(
      'A: x\nLiguei para ele.\nB: y',
    );
    expect(juntarRascunho('Serasa limpo.', '')).toBe('Serasa limpo.');
  });

  it('juntarRascunho: tira a linha da plataforma que já não vale, e só ela', () => {
    expect(juntarRascunho('A: x\nLiguei para ele.\n', 'B: y', 'A: x')).toBe(
      'Liguei para ele.\nB: y',
    );
    expect(juntarRascunho('A: x, já pagou', '', 'A: x')).toBe('A: x, já pagou');
    expect(juntarRascunho('A: x', 'A: x', 'A: x')).toBe('A: x');
  });

  it('resumo: o problema primeiro, depois as limpas e a que vence antes', () => {
    expect(
      linhasDoResumo([
        sit('federal_civel', 'limpa', { nome: 'Cível', validaAte: '2027-03-24' }),
        sit('federal_criminal', 'limpa', { nome: 'Criminal', validaAte: '2027-02-01' }),
        sit('trabalhista', 'pendencia', { nome: 'Trabalhista', motivo: 'Consta 1 processo.' }),
        sit('tributos_federais', 'vencida', { nome: 'Federais', validaAte: '2026-12-01' }),
        sit('tributos_estaduais', 'outro_estado', { nome: 'Estado', motivo: 'Saiu para AM.' }),
        sit('tributos_estaduais', 'conferir', { nome: 'Outra' }),
      ]),
    ).toEqual([
      'Trabalhista: Consta 1 processo',
      'Federais: Venceu em 01/12/2026',
      'Estado: Saiu para AM',
      'Outra: conferir',
      'Nada consta em Cível e Criminal',
      'A primeira a vencer vale até 01/02/2027',
    ]);
  });

  it('resumo vazio quando nada foi puxado', () => {
    expect(linhasDoResumo(situacoes([], [pdf()]))).toEqual([]);
  });

  it('junta nomes com vírgula e "e"', () => {
    expect(juntarNomes([])).toBe('');
    expect(juntarNomes(['A'])).toBe('A');
    expect(juntarNomes(['A', 'B', 'C'])).toBe('A, B e C');
  });
});

it('documentosSemPapel: só a pendência do lugar certo dispensa; a cível dispensa os dois', () => {
  expect(
    documentosSemPapel([
      sit('federal_civel', 'pendencia'),
      sit('tributos_estaduais', 'pendencia'),
      sit('federal_criminal', 'pendencia', { noLugar: false }),
      sit('trabalhista', 'conferir', { tinhaPendencia: true }),
      sit('tributos_federais', 'vazia'),
    ]),
  ).toEqual([
    'certidao_civel_federal_1_grau',
    'certidao_civel_federal_2_grau',
    'cnd_tributos_estaduais',
  ]);
});

it.each([
  ['pendencia', true],
  ['conferir', true],
  ['vencida', true],
  ['outro_estado', true],
  ['limpa', false],
  ['anexada', false],
  ['puxando', false],
  ['vazia', false],
] as const)('precisaDeGente: %s? %s', (estado, precisa) => {
  expect(precisaDeGente(sit('trabalhista', estado))).toBe(precisa);
});

describe('certidoesParaOCartorio', () => {
  it('separa a que está chegando, a que é para refazer e a que é para esperar', () => {
    expect(
      certidoesParaOCartorio([
        sit('federal_civel', 'puxando', { nome: 'Cível' }),
        sit('federal_criminal', 'vencida', { nome: 'Criminal', validaAte: '2027-01-10' }),
        sit('trabalhista', 'vencida', {
          nome: 'Trabalhista',
          validaAte: '2027-01-12',
          esperar: true,
          puxarDesde: '2027-01-08',
        }),
        sit('tributos_federais', 'vencida', {
          nome: 'Federais',
          esperar: true,
          puxarDesde: '2027-01-08',
        }),
        sit('tributos_estaduais', 'outro_estado', { nome: 'Estado (AM)', noLugar: false }),
      ]),
    ).toEqual({
      puxando: ['Cível'],
      refazer: ['Criminal (até 10/01/2027)', 'Estado (AM), de outro estado'],
      esperar: ['Trabalhista e Federais, a partir de 08/01/2027'],
    });
  });

  it('o que vale no dia, ou já é tratado como novidade, não entra', () => {
    const outros = (['limpa', 'anexada', 'vazia', 'conferir', 'pendencia'] as const).map((e) =>
      sit('trabalhista', e, { validaAte: '2027-06-22' }),
    );
    expect(certidoesParaOCartorio(outros)).toEqual({ puxando: [], refazer: [], esperar: [] });
  });
});

describe('novidadesDepoisDe a compra aprovada', () => {
  const novidade = (
    estado: EstadoCertidao,
    desde: string | null,
    motivo: string | null = 'Tem dívida.',
  ) => novidadesDepoisDe([sit('trabalhista', estado, { desde, motivo })], CHEGOU);

  it('avisa a pendência e a de conferir que chegaram depois', () => {
    expect(novidade('pendencia', DEPOIS)).toEqual(['trabalhista: Tem dívida.']);
    expect(novidade('conferir', DEPOIS)).toEqual(['trabalhista: Tem dívida.']);
  });

  it('o que já se sabia na aprovação não é novidade', () => {
    expect(novidade('pendencia', PEDIDA)).toEqual([]);
    expect(novidade('pendencia', CHEGOU)).toEqual([]);
    expect(novidade('pendencia', null)).toEqual([]);
  });

  it('limpa ou vencida não entra', () => {
    expect(novidade('limpa', DEPOIS)).toEqual([]);
    expect(novidade('vencida', DEPOIS, null)).toEqual([]);
  });

  it('chegou ao cartório sem parecer da compra: tudo o que está ruim conta', () => {
    const s = [
      sit('trabalhista', 'pendencia', { desde: ANTES, motivo: 'Consta 1 processo.' }),
      sit('federal_civel', 'conferir'),
      sit('tributos_federais', 'limpa', { desde: DEPOIS }),
    ];
    expect(novidadesDepoisDe(s, null)).toEqual([
      'trabalhista: Consta 1 processo.',
      'federal_civel: tem pendência.',
    ]);
  });

  it('compara a hora, não o texto da data', () => {
    // 07:30 em Maceió é 10:30 em Londres: depois das 10:03.
    expect(novidade('pendencia', '2026-12-24T07:30:00-03:00')).toHaveLength(1);
  });
});

describe('contarResultados', () => {
  const linha = (l: Partial<ConsultaFeita>) => ({ ...PRONTA, ...l });

  it('a que falhou não conta como limpa nem pendência', () => {
    expect(
      contarResultados([
        linha({}),
        linha({}),
        linha({ resultado: 'pendencia' }),
        linha({ resultado: 'conferir' }),
        linha(FALHOU),
      ]),
    ).toEqual({ limpas: 2, incompletas: 0, pendencias: 1, conferir: 1, aMao: 0, falhas: 1 });
  });

  it('Minas: as duas federais são incompletas, e a do estado é à mão', () => {
    expect(
      contarResultados([
        linha({ consulta: 'federal_civel', uf: 'MG' }),
        linha({ consulta: 'federal_criminal', uf: 'MG' }),
        linha({ uf: 'MG' }),
        linha({ ...FALHOU, consulta: 'tributos_estaduais', uf: 'MG', erro: SO_NO_SITE }),
      ]),
    ).toEqual({ limpas: 1, incompletas: 2, pendencias: 0, conferir: 0, aMao: 1, falhas: 0 });
  });
});

describe('Minas: a federal que veio não olha tudo', () => {
  const CIVEL = { consulta: 'federal_civel', uf: 'MG' } as const;
  const g1 = pdf('pdf-1', CHEGOU, 'certidao_civel_federal_1_grau');
  const g2 = pdf('pdf-2', CHEGOU, 'certidao_civel_federal_2_grau');
  const outra = pdf('a-outra', DEPOIS, 'certidao_civel_federal_1_grau');
  const civel = (c: Partial<ConsultaFeita>, arquivos: ReturnType<typeof pdf>[], uf: Uf = 'MG') =>
    uma(
      situacoes([{ ...CIVEL, documento_ids: ['pdf-1', 'pdf-2'], ...c }], arquivos, { uf }),
      'federal_civel',
    );

  it('"nada consta" fica para conferir, dizendo o que falta e onde', () => {
    const c = civel({}, [g1, g2]);
    expect(c).toMatchObject({
      estado: 'conferir',
      falta: { site: 'https://certidao.trf6.jus.br' },
      problema: false,
    });
    expect(c.motivo).toBe(
      'Nada consta. A que veio não olha o sistema novo do tribunal. Falta a do sistema novo (eproc).',
    );
    // Puxar de novo traria a mesma, e cada pedido é pago.
    expect(faltaPuxar([c], 'MG')).toEqual([]);
  });

  it('anexou a outra, numa linha só: limpa', () => {
    expect(civel({}, [g1, g2, outra])).toMatchObject({ estado: 'limpa', falta: null });
  });

  it('o PDF não abriu: os dois anexos à mão são a que veio, a outra ainda falta', () => {
    const semPdf: Partial<ConsultaFeita> = {
      resultado: 'conferir',
      erro: 'x',
      documento_ids: [],
    };
    const m1 = pdf('m1', DEPOIS, 'certidao_civel_federal_1_grau');
    const m2 = pdf('m2', DEPOIS, 'certidao_civel_federal_2_grau');
    expect(civel(semPdf, [m1, m2])).toMatchObject({ estado: 'conferir' });
    expect(civel(semPdf, [m1, m2, outra])).toMatchObject({ estado: 'limpa' });
  });

  it('com processo, continua pendência', () => {
    expect(civel(PENDENCIA, [g1, g2])).toMatchObject({ estado: 'pendencia' });
  });

  it('o credor mora em outro estado: o que falta é a de lá', () => {
    expect(civel({}, [g1, g2], 'AL')).toMatchObject({ estado: 'outro_estado', falta: null });
  });

  it.each(['AL', 'SP', 'DF'] as const)('%s: a federal continua limpa', (uf) => {
    expect(civel({ uf }, [g1, g2], uf)).toMatchObject({ estado: 'limpa', falta: null });
  });

  it('para a análise, pede a outra ou o porquê; o resumo do Renato conta', () => {
    const c = civel({}, [g1, g2]);
    expect(travaDaRestricao([c], false, '')).toBe(
      'Em Cível federal (TRF6), falta a do sistema novo (eproc). Anexe ou escreva por que segue assim.',
    );
    expect(travaDaRestricao([c], false, 'Tirei e nada consta.')).toBeNull();
    expect(linhasDoResumo([c])).toEqual([
      'Cível federal (TRF6): Nada consta. A que veio não olha o sistema novo do tribunal. Falta a do sistema novo (eproc)',
    ]);
  });
});

describe('a que só sai no site do órgão', () => {
  const NAO_TEM = {
    ...FALHOU,
    consulta: 'tributos_estaduais',
    uf: 'MG',
    erro: SO_NO_SITE,
  } as const;
  const doEstado = (uf: Uf | null, consultas: Partial<ConsultaFeita>[] = [NAO_TEM]) =>
    uma(situacoes(consultas, [], { uf }), 'tributos_estaduais');

  it('o botão para de oferecer', () => {
    const c = doEstado('MG');
    expect(c).toMatchObject({ estado: 'vazia', soNoSite: 'Impostos do estado (MG)' });
    expect(faltaPuxar([c], 'MG')).toEqual([]);
  });

  it('o credor mora em outro estado: lá pode sair', () => {
    expect(doEstado('AL').soNoSite).toBeNull();
    expect(faltaPuxar([doEstado('AL')], 'AL')).toEqual(['tributos_estaduais']);
  });

  it('já tinha saído para outro estado: a que falta é a de onde ele mora', () => {
    const c = doEstado('MG', [{ consulta: 'tributos_estaduais', uf: 'SP' }, NAO_TEM]);
    expect(c).toMatchObject({ estado: 'outro_estado', soNoSite: 'Impostos do estado (MG)' });
    expect(faltaPuxar([c], 'MG')).toEqual([]);
  });

  it('o estado que não conhece o CPF também é à mão, com o endereço', () => {
    const c = doEstado('RN', [{ ...NAO_TEM, uf: 'RN', erro: SEM_CADASTRO }]);
    expect(c).toMatchObject({
      soNoSite: 'Impostos do estado (RN)',
      site: 'https://uvt.sefaz.rn.gov.br',
    });
    expect(faltaPuxar([c], 'RN')).toEqual([]);
  });

  it('a falha comum continua podendo tentar de novo', () => {
    expect(doEstado('MG', [{ ...NAO_TEM, erro: 'O órgão não respondeu.' }]).soNoSite).toBeNull();
  });
});
