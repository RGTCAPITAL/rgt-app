import { describe, expect, it } from 'vitest';
import {
  codigosDedup,
  consolidarProcesso,
  escolherAdvogado,
  escolherCredor,
  motivoNaoCredor,
  peritosCitados,
} from './consolidar';
import { mapCruParaPublicacao } from './mappers';
import type { Publicacao, RedFlag } from './types';
import type { DjenItem, Polo } from './types.raw';

/*
 * Fixtures com nomes FICTÍCIOS (o repo é público), copiando o formato dos
 * textos reais do TRT19 levantados em 23/10: cabeçalho do PJe com dois
 * espaços entre campos, destinatários em ordem alfabética, ente no polo A
 * quando recorre, perito como polo A.
 */

const CNJ = '00009991120235190004';
const CNJ_MASC = '0000999-11.2023.5.19.0004';
const VARA =
  'PODER JUDICIÁRIO  JUSTIÇA DO TRABALHO  TRIBUNAL REGIONAL DO TRABALHO DA 19ª REGIÃO  4ª VARA DO TRABALHO DE MACEIÓ';

interface AdvFixture {
  id: number;
  nome: string;
  oab: string;
  uf?: string;
}

let seq = 900_000_000;

function pub(opts: {
  texto: string;
  data?: string;
  destinatarios?: Array<[string, Polo]>;
  advogados?: AdvFixture[];
  cancelada?: boolean;
}): Publicacao {
  const id = ++seq;
  const data = opts.data ?? '2025-06-10';
  const item: DjenItem = {
    id,
    hash: `hash${id}`,
    data_disponibilizacao: data,
    datadisponibilizacao: data.split('-').reverse().join('/'),
    siglaTribunal: 'TRT19',
    tipoComunicacao: 'Intimação',
    nomeOrgao: '4ª Vara do Trabalho de Maceió',
    idOrgao: 1,
    texto: opts.texto,
    numero_processo: CNJ,
    numeroprocessocommascara: CNJ_MASC,
    meio: 'D',
    meiocompleto: 'Diário de Justiça Eletrônico Nacional',
    link: null,
    tipoDocumento: 'Notificação',
    nomeClasse: 'CUMPRIMENTO DE SENTENÇA',
    codigoClasse: '156',
    numeroComunicacao: 1,
    ativo: true,
    status: 'P',
    motivo_cancelamento: opts.cancelada ? 'Publicada por engano' : null,
    data_cancelamento: opts.cancelada ? data : null,
    destinatarios: (opts.destinatarios ?? []).map(([nome, polo]) => ({
      comunicacao_id: id,
      nome,
      polo,
    })),
    destinatarioadvogados: (opts.advogados ?? []).map((a, i) => ({
      id: id * 10 + i,
      comunicacao_id: id,
      advogado_id: a.id,
      created_at: `${data}T10:00:00`,
      updated_at: `${data}T10:00:00`,
      advogado: { id: a.id, nome: a.nome, numero_oab: a.oab, uf_oab: a.uf ?? 'AL' },
    })),
  };
  return mapCruParaPublicacao(item);
}

const ESTADO = 'ESTADO DE ALAGOAS';
const ESTATAL = 'COMPANHIA ESTADUAL DE SERVICOS GERAIS';
const NOTIFICACAO_SIMPLES = 'Tomar ciência do(a) Intimação de ID 1a2b3c4.';

// ---------------------------------------------------------------------------

describe('motivoNaoCredor', () => {
  it('ente público: Estado, União, INSS e Caixa', () => {
    expect(motivoNaoCredor(ESTADO)).toBe('ente público');
    expect(motivoNaoCredor('UNIÃO FEDERAL (AGU)')).toBe('ente público');
    expect(motivoNaoCredor('INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS')).toBe('ente público');
    expect(motivoNaoCredor('CAIXA ECONOMICA FEDERAL')).toBe('ente público');
  });

  it('empresa, escritório ou sindicato', () => {
    expect(motivoNaoCredor('BRITO SA E CAMPOS SOCIEDADE DE ADVOGADOS')).toBe(
      'empresa, escritório ou sindicato',
    );
    expect(motivoNaoCredor('VIGILANCIA BOA ESPERANCA LTDA - ME')).toBe(
      'empresa, escritório ou sindicato',
    );
    expect(motivoNaoCredor('SERVICOS TECNICOS DO NORDESTE S/A')).toBe(
      'empresa, escritório ou sindicato',
    );
    expect(motivoNaoCredor('ALFA PRECATÓRIOS FIDC')).toBe('empresa, escritório ou sindicato');
    expect(motivoNaoCredor('5.ª VARA DO TRABALHO DE MACEIÓ')).toBe(
      'empresa, escritório ou sindicato',
    );
  });

  it('sindicato com "ESTADO DE ..." no nome não vira ente', () => {
    expect(motivoNaoCredor('SINDICATO DOS ENGENHEIROS NO ESTADO DE ALAGOAS')).toBe(
      'empresa, escritório ou sindicato',
    );
  });

  it('órgão, cartório e empresa sem LTDA no nome também não são o credor', () => {
    for (const nome of [
      'SÃO PAULO PREVIDÊNCIA - SPPREV',
      'DEPARTAMENTO DE ESTRADAS E RODAGEM - DER',
      'OFICIAL DE REGISTRO DE IMOVEIS TITULOS E DOCUMENTOS',
      'ESCRITORIO CENTRAL DE ARRECADACAO E DISTRIBUICAO',
      'ALFA COMERCIO DE PRODUTOS LIMITADA',
      'CONSORCIO ALFA BETA',
      'USUÁRIO DO SISTEMA',
      'EM SEGREDO DE JUSTIÇA',
      'CADASTRO NACIONAL DE PESSOAS JURÍDICAS',
      'DISTRITO FEDERAL',
      'HOSPITAL ALFA SA - UNIDADE CENTRO',
    ]) {
      expect(motivoNaoCredor(nome), nome).not.toBeNull();
    }
    // Sobrenomes parecidos continuam sendo gente.
    for (const nome of ['BRUNO CAMARA DE SOUZA', 'ANA DA ANUNCIACAO', 'CARLA ESCOLASTICA DE SA']) {
      expect(motivoNaoCredor(nome), nome).toBeNull();
    }
  });

  it('Sá é sobrenome, não S.A.', () => {
    expect(motivoNaoCredor('PEDRO DE SÁ LOBO')).toBeNull();
    expect(motivoNaoCredor('PEDRO DE SA LOBO')).toBeNull();
  });

  it('advogado do processo: nome igual ou prefixo', () => {
    const advogados = ['TIAGO LINS BARRETO'];
    expect(motivoNaoCredor('TIAGO LINS BARRETO', { advogados })).toBe('advogado do processo');
    expect(motivoNaoCredor('TIAGO LINS', { advogados })).toBe('advogado do processo');
    expect(motivoNaoCredor('TIAGO LIMA', { advogados })).toBeNull();
  });

  it('perito: compara normalizado (acento e caixa não importam)', () => {
    const peritos = new Set(['Ademir Souto Cavalcânti']);
    expect(motivoNaoCredor('ADEMIR SOUTO CAVALCANTI', { peritos })).toBe('perito');
  });

  it('pessoa física comum passa', () => {
    expect(motivoNaoCredor('LUCIANA MOTA FARIAS')).toBeNull();
  });
});

// ---------------------------------------------------------------------------

describe('peritosCitados', () => {
  it('pega os formatos reais: perito contábil, perita, perito credor com CRC', () => {
    const pubs = [
      pub({
        texto: 'Intime-se o perito contábil ADEMIR SOUTO CAVALCANTI para atualizar os cálculos.',
      }),
      pub({
        texto: 'INTIME-SE a perita GLÓRIA MENDES ARAÚJO para, no prazo de 5 dias, depositar.',
      }),
      pub({
        texto: 'Libere-se em favor do perito credor: OTAVIO RAMOS PIRES - CRC/AL 9999 o valor.',
      }),
    ];
    expect(peritosCitados(pubs)).toEqual(
      new Set(['ADEMIR SOUTO CAVALCANTI', 'GLORIA MENDES ARAUJO', 'OTAVIO RAMOS PIRES']),
    );
  });

  it('ignora "perito" sem nome em maiúscula depois', () => {
    const pubs = [
      pub({
        texto:
          'O Sr. Perito considerou as férias. Remetam-se os autos ao perito do Juízo para retificação.',
      }),
      pub({
        texto:
          'intime-se o perito contábil para atualizar o crédito devido a MARIA DAS DORES LEAL.',
      }),
    ];
    expect(peritosCitados(pubs).size).toBe(0);
  });
});

// ---------------------------------------------------------------------------

describe('escolherCredor', () => {
  it('descarta sociedade de advogados que vem antes na ordem alfabética', () => {
    const pubs = [
      pub({
        texto: `${VARA}  ATOrd ${CNJ_MASC}  AUTOR: MARTA DE SOUZA LIMA  RÉU: ${ESTADO} E OUTROS (1)  Destinatário: MARTA DE SOUZA LIMA    NOTIFICAÇÃO PJe-JT`,
        destinatarios: [
          [ESTADO, 'P'],
          ['BRITO SA E CAMPOS SOCIEDADE DE ADVOGADOS', 'A'],
          ['MARTA DE SOUZA LIMA', 'A'],
        ],
      }),
    ];
    const c = escolherCredor(pubs);
    expect(c.nome).toBe('MARTA DE SOUZA LIMA');
    expect(c.fonte).toBe('cabecalho');
    expect(c.outros).toEqual([]);
  });

  it('ente como AGRAVANTE no polo A → a AGRAVADA pessoa física é a credora', () => {
    const pubs = [
      pub({
        texto: `SEGUNDA TURMA  Relatora: FULANA DE TAL  AP ${CNJ_MASC}  AGRAVANTE: ${ESTADO}  AGRAVADA: ROSANA FERREIRA DIAS E OUTROS (1)  PROCESSO nº ${CNJ_MASC} (AP) AGRAVANTE: ${ESTADO} AGRAVADA: ROSANA FERREIRA DIAS, ${ESTATAL} RELATORA: FULANA DE TAL`,
        destinatarios: [
          [ESTATAL, 'P'],
          [ESTADO, 'A'],
          ['ROSANA FERREIRA DIAS', 'P'],
        ],
      }),
    ];
    const c = escolherCredor(pubs);
    expect(c.nome).toBe('ROSANA FERREIRA DIAS');
    expect(c.fonte).toBe('recurso');
    // O "E OUTROS (1)" do recurso é a estatal, não um litisconsorte.
    expect(c.plurima).toBe(false);
  });

  // Caso real do TRF5 (30/12): o autor vinha com o nome escondido e a regra lia
  // só o "AUTOR:" de "REPRESENTANTE DO(A) AUTOR:". O representante virava credor.
  it('autor com nome escondido: o representante dele não vira credor', () => {
    const c = escolherCredor([
      pub({
        texto: `${CNJ_MASC} AUTOR: J. R. O. S. REPRESENTANTE do(a) AUTOR: HELENA PRADO COUTO Advogado do(a) AUTOR: RUI SALES MOTA - PE12345 RÉU: ${ESTADO}`,
      }),
    ]);
    expect(c.nome).toBeNull();
    expect(c.outros).toEqual([]);
  });

  it.each([
    'REPRESENTANTE DO(A) AUTOR: HELENA PRADO COUTO',
    'Advogado do(a) AUTOR: HELENA PRADO COUTO - PE12345',
    'Advogados do(a) AUTORA: HELENA PRADO COUTO - PE12345',
    'ADVOGADO DO EXEQUENTE: HELENA PRADO COUTO',
    'CURADORA DA REQUERENTE: HELENA PRADO COUTO',
    'Procurador(a) do(a) RECORRIDO: HELENA PRADO COUTO',
  ])('"%s" não é o credor, nem entre os outros', (trecho) => {
    const c = escolherCredor([
      pub({
        texto: `${CNJ_MASC} AUTOR: MARTA DE SOUZA LIMA ${trecho}  RÉU: ${ESTADO}`,
        destinatarios: [
          ['HELENA PRADO COUTO', 'A'],
          ['MARTA DE SOUZA LIMA', 'A'],
        ],
      }),
    ]);
    expect(c.nome).toBe('MARTA DE SOUZA LIMA');
    expect(c.outros).toEqual([]);
  });

  it('corta "POLO PASSIVO", "REPRESENTANTES POLO ATIVO" e a curadora do fim do nome', () => {
    for (const resto of [
      `POLO PASSIVO:${ESTADO}`,
      'REPRESENTANTES POLO ATIVO: RUI SALES MOTA - PE12345',
      'CURADORA: HELENA PRADO COUTO',
    ]) {
      const c = escolherCredor([
        pub({
          texto: `${CNJ_MASC} EXEQUENTE: MARTA DE SOUZA LIMA ${resto}`,
          destinatarios: [['MARTA DE SOUZA LIMA', 'A']],
        }),
      ]);
      expect(c.nome).toBe('MARTA DE SOUZA LIMA');
      expect(c.outros).toEqual([]);
    }
  });

  // As formas abaixo saíram da varredura de 30/12 nos 55 tribunais do Banco.
  describe('o nome tem que bater com as partes que o Diário lista', () => {
    it('STJ: "RELATOR  : MINISTRO..." não vira credor, e o agravado vem limpo', () => {
      const c = escolherCredor([
        pub({
          texto: `AGRAVO EM RECURSO ESPECIAL Nº 999999/PI (2025/0099999-9)  RELATOR  : MINISTRO OTAVIO REIS PRADO  AGRAVANTE  : ${ESTADO}  AGRAVADO  : MARTA DE SOUZA LIMA  ADVOGADO  : RUI SALES MOTA - PI12345`,
          destinatarios: [
            [`1. ${ESTADO} (AGRAVANTE)`, 'A'],
            ['1. MARTA DE SOUZA LIMA (AGRAVADO)', 'P'],
          ],
        }),
      ]);
      expect(c.nome).toBe('MARTA DE SOUZA LIMA');
      expect(c.outros).toEqual([]);
    });

    it('STJ: o credor que recorre vem como "1. NOME (RECORRENTE)" no polo A', () => {
      const c = escolherCredor([
        pub({
          texto: 'RELATORA  : MINISTRA CELIA REIS PRADO  RECORRENTE  : MARTA DE SOUZA LIMA',
          destinatarios: [
            ['1. MARTA DE SOUZA LIMA (RECORRENTE)', 'A'],
            [`1. ${ESTADO} (RECORRIDO)`, 'P'],
          ],
        }),
      ]);
      expect(c.nome).toBe('MARTA DE SOUZA LIMA');
    });

    it.each([
      'ASSISTENTE TÉCNICO DA PARTE AUTORA: HELENA PRADO COUTO (evento 10).',
      'Precedente. RECORRENTE: FAZENDA NACIONAL. RECORRIDO: HELENA PRADO COUTO. ADVOGADO',
      'ADVOGADO(A) AUTORA: HELENA PRADO COUTO',
    ])('"%s" não ganha de quem está na lista', (trecho) => {
      const c = escolherCredor([
        pub({
          texto: trecho,
          destinatarios: [
            ['MARTA DE SOUZA LIMA', 'A'],
            [ESTADO, 'P'],
          ],
        }),
      ]);
      expect(c.nome).toBe('MARTA DE SOUZA LIMA');
      expect(c.outros).toEqual([]);
    });

    it('o rótulo diz uma pessoa e a lista só traz outra: na dúvida, vazio', () => {
      const c = escolherCredor([
        pub({
          texto: 'QUALQUER ROTULO NOVO AUTORA: HELENA PRADO COUTO  ',
          destinatarios: [['MARTA DE SOUZA LIMA', 'A']],
        }),
      ]);
      expect(c).toMatchObject({ nome: null, fonte: null, outros: [] });
    });

    it('herdeiros separados por vírgula: vale o que está na lista', () => {
      const c = escolherCredor([
        pub({
          texto: `${CNJ_MASC} EXEQUENTE: ANA LIMA PRADO, MARTA DE SOUZA LIMA, BRUNO LIMA PRADO SUCEDIDO: JOSE LIMA PRADO ADVOGADO do(a) EXEQUENTE: RUI SALES MOTA - SP123456`,
          destinatarios: [['MARTA DE SOUZA LIMA', 'A']],
        }),
      ]);
      expect(c.nome).toBe('MARTA DE SOUZA LIMA');
      expect(c.fonte).toBe('cabecalho');
    });

    it('nome escondido no Diário: só vale o nome do texto que bate com as iniciais', () => {
      const com = (nome: string) =>
        escolherCredor([
          pub({
            texto: `Processo: Precatório ${CNJ_MASC}  REQUERENTE: ${nome}  REQUERIDO: ${ESTADO}`,
            destinatarios: [
              ['M.D.S.L.', 'A'],
              [ESTADO, 'P'],
            ],
          }),
        ]).nome;
      expect(com('MARTA DE SOUZA LIMA')).toBe('MARTA DE SOUZA LIMA');
      expect(com('HELENA PRADO COUTO')).toBeNull();
    });

    it('iniciais com espaço, e o representante num rótulo que a regra não conhece', () => {
      const c = escolherCredor([
        pub({
          texto: `${CNJ_MASC} AUTOR: M. D. S. L. RESPONSÁVEL PELA AUTORA: HELENA PRADO COUTO`,
          destinatarios: [['M. D. S. L.', 'A']],
        }),
      ]);
      expect(c.nome).toBeNull();
    });

    it('grafia um pouco diferente na lista (Sousa/Souza, sobrenome a mais) ainda é a pessoa', () => {
      const c = escolherCredor([
        pub({
          texto: `${CNJ_MASC} EXEQUENTE: MARTA DE SOUZA LIMA  EXECUTADO: ${ESTADO}`,
          destinatarios: [['MARTA DE SOUSA LIMA PRADO', 'A']],
        }),
      ]);
      expect(c.nome).toMatch(/^MARTA DE SOU[SZ]A LIMA/);
    });

    it.each(['CUIDA-SE DE AGRAVO', 'D E C I S Ã O CUIDA-SE', 'S E N T E N Ç A'])(
      'texto grudado no nome ("%s"): vale o nome limpo da lista',
      (resto) => {
        const c = escolherCredor([
          pub({
            texto: `AGRAVANTE: ${ESTADO} AGRAVADO: MARTA DE SOUZA LIMA ${resto}`,
            destinatarios: [['MARTA DE SOUZA LIMA', 'P']],
          }),
        ]);
        expect(c.nome).toBe('MARTA DE SOUZA LIMA');
        expect(c.outros).toEqual([]);
      },
    );

    it('Diário que só lista o ente (ou ninguém): sem confirmação, sem nome', () => {
      for (const destinatarios of [[[ESTADO, 'P']], []] as Array<Array<[string, Polo]>>) {
        const c = escolherCredor([
          pub({
            texto: `${CNJ_MASC}  EXEQUENTE: MARTA DE SOUZA LIMA  EXECUTADO: ${ESTADO}`,
            destinatarios,
          }),
        ]);
        expect(c).toMatchObject({ nome: null, fonte: null, outros: [] });
      }
    });

    it('pai e filho com o mesmo nome não se confirmam', () => {
      const c = escolherCredor([
        pub({
          texto: `${CNJ_MASC} EXEQUENTE: JOSE LIMA PRADO  EXECUTADO: ${ESTADO}`,
          destinatarios: [['JOSE LIMA PRADO FILHO', 'A']],
        }),
      ]);
      expect(c.nome).toBeNull();
    });
  });

  // Revisão independente de 30/12: a mãe, o curador e o cessionário vêm na lista
  // de partes, do lado do credor. Só o texto conta a diferença.
  describe('quem representa o credor também está na lista', () => {
    const MENOR: [string, Polo] = ['J. R. O. S.', 'A'];
    const HELENA: [string, Polo] = ['HELENA PRADO COUTO', 'A'];

    it.each([
      'AUTOR: J. R. O. S. REPRESENTANTE do(a) AUTOR: HELENA PRADO COUTO ADVOGADO do(a) AUTOR: RUI SALES MOTA - AL1234',
      'AUTOR: J. R. O. S. REPRESENTANTE: HELENA PRADO COUTO',
      'AUTOR: J. R. O. S., REPRESENTADO POR SUA GENITORA, HELENA PRADO COUTO  RÉU: INSS',
      'AUTOR: J. R. O. S., MENOR IMPÚBERE, REPRESENTADO POR SUA MÃE HELENA PRADO COUTO  RÉU: INSS',
      'AUTOR: J. R. O. S., NESTE ATO REPRESENTADO POR HELENA PRADO COUTO  RÉU: INSS',
      'REQUERENTE: J. R. O. S.  CESSIONÁRIO: HELENA PRADO COUTO',
      'Intimação da parte autora para ciência do precatório.',
    ])('menor com nome escondido: "%s"', (texto) => {
      for (const destinatarios of [[MENOR, HELENA], [HELENA]]) {
        if (destinatarios.length === 1 && texto.startsWith('Intimação')) continue;
        const c = escolherCredor([pub({ texto: `${CNJ_MASC} ${texto}`, destinatarios })]);
        expect(c).toMatchObject({ nome: null, outros: [] });
      }
    });

    it('menor com nome aberto: vale o menor, nunca quem o representa', () => {
      const c = escolherCredor([
        pub({
          texto: `${CNJ_MASC} Intime-se PEDRO COUTO LIMA, representado por sua genitora HELENA PRADO COUTO.`,
          destinatarios: [HELENA, ['PEDRO COUTO LIMA', 'A']],
        }),
      ]);
      expect(c.nome).toBe('PEDRO COUTO LIMA');
      expect(c.outros).toEqual([]);
    });

    it('a viúva que é autora E representa os filhos continua credora', () => {
      const c = escolherCredor([
        pub({
          texto: `${CNJ_MASC} EXEQUENTE: HELENA PRADO COUTO, J. R. O. S. REPRESENTANTE: HELENA PRADO COUTO`,
          destinatarios: [HELENA, MENOR],
        }),
      ]);
      expect(c.nome).toBe('HELENA PRADO COUTO');
    });

    it.each(['ADVOGADO', 'PROCURADOR', 'PERITA', 'CURADOR', 'REPRESENTANTE'])(
      'a lista diz "(%s)" no nome: não é parte',
      (papel) => {
        const c = escolherCredor([
          pub({
            texto: 'Ciência às partes.',
            destinatarios: [[`1. RUI SALES MOTA (${papel})`, 'A']],
          }),
        ]);
        expect(c.nome).toBeNull();
      },
    );

    it.each(['PERITO CONTADOR: ', 'Perito(a) nomeado(a): ', 'Sr. Perito, Dr. '])(
      'perito em outra forma: "%s"',
      (rotulo) => {
        const c = escolherCredor([
          pub({
            texto: `${rotulo}CARLOS NEVES PINTO. Ciência às partes.`,
            destinatarios: [
              ['CARLOS NEVES PINTO', 'A'],
              ['MARTA DE SOUZA LIMA', 'A'],
            ],
          }),
        ]);
        expect(c.nome).toBe('MARTA DE SOUZA LIMA');
        expect(c.outros).toEqual([]);
      },
    );
  });

  it('rótulo terminado em ")" com dois espaços não é cabeçalho sem rótulo', () => {
    const c = escolherCredor([
      pub({
        texto:
          'APELADO  : J R O S  REPRESENTANTE(S)  : HELENA PRADO COUTO  ADVOGADO(S)  : RUI SALES MOTA',
        destinatarios: [['HELENA PRADO COUTO', 'P']],
      }),
    ]);
    expect(c.nome).toBeNull();
  });

  it('a lista diz que o credor morreu, ou gruda um número no nome', () => {
    const com = (nome: string) =>
      escolherCredor([
        pub({ texto: 'EXEQUENTE: MARTA DE SOUZA LIMA', destinatarios: [[nome, 'A']] }),
      ]);
    expect(com('MARTA DE SOUZA LIMA (FALECIDA)')).toMatchObject({
      nome: 'MARTA DE SOUZA LIMA (ESPÓLIO)',
      espolio: true,
    });
    // Nome social na frente: é por ele que a pessoa é chamada.
    expect(com('MARTA DE SOUZA LIMA registrado(a) civilmente como RUI SOUZA LIMA').nome).toBe(
      'MARTA DE SOUZA LIMA',
    );
    expect(com('MARTA DE SOUZA LIMA 2').nome).toBe('MARTA DE SOUZA LIMA');
    expect(com('MARTA DE SOUZA LIMA (REGISTRO ANTIGO)').nome).toBe('MARTA DE SOUZA LIMA');
  });

  it('nome em minúsculas na lista passa pela mesma limpeza', () => {
    const so = (nome: string) =>
      escolherCredor([pub({ texto: 'Intimação.', destinatarios: [[nome, 'A']] })]);
    expect(so('Espólio de Marta de Souza Lima').nome).toBe('MARTA DE SOUZA LIMA (ESPÓLIO)');
    expect(so('Sucessão de Marta de Souza Lima').nome).toBe('MARTA DE SOUZA LIMA (ESPÓLIO)');
    expect(so('Marta de Souza Lima representada por Helena Prado Couto').nome).toBe(
      'MARTA DE SOUZA LIMA',
    );
  });

  it('"nome" gigante (texto inteiro em maiúsculas) não derruba a coleta', () => {
    const c = escolherCredor([
      pub({
        texto: `EXEQUENTE: ${'PALAVRA '.repeat(6000)}`,
        destinatarios: [['MARTA DE SOUZA LIMA', 'A']],
      }),
    ]);
    expect(c).toMatchObject({ nome: 'MARTA DE SOUZA LIMA', fonte: 'polo' });
  });

  describe('advogado e escritório, em qualquer forma', () => {
    it.each([
      'RUI SALES ADVOGADOS ASSOCIADOS',
      'RUI SALES SOCIEDADE INDIVIDUAL DE ADVOCACIA',
      'RUI SALES ADVOGADOS',
      'RUI SALES ADVOCACIA E CONSULTORIA',
    ])('%s cobrando honorários não vira o credor RUI SALES', (escritorio) => {
      const c = escolherCredor([
        pub({
          texto: `${CNJ_MASC} EXEQUENTE: ${escritorio} EXECUTADO: ${ESTADO}`,
          destinatarios: [
            [escritorio, 'A'],
            ['MARTA DE SOUZA LIMA', 'A'],
            [ESTADO, 'P'],
          ],
        }),
      ]);
      expect(c.nome).toBe('MARTA DE SOUZA LIMA');
      expect(c.outros).toEqual([]);
    });

    it('escritório só no texto, sem ninguém na lista: fica sem credor', () => {
      const c = escolherCredor([
        pub({
          texto: `${CNJ_MASC} EXEQUENTE: RUI SALES ADVOGADOS ASSOCIADOS EXECUTADO: ${ESTADO}`,
        }),
      ]);
      expect(c.nome).toBeNull();
    });

    it.each([
      'RUI SALES MOTA - PE12345',
      'RUI SALES MOTA (OAB 12345/PE)',
      'RUI SALES MOTA - OAB PE12345-A',
      'RUI SALES MOTA OAB/PE nº 12.345',
      'RUI SALES MOTA, OAB: 12345/PE',
      'Rui Sales Mota - OAB/PE 12345',
    ])('quem tem OAB colada no nome não é o credor: "%s"', (comOab) => {
      const c = escolherCredor([
        pub({
          texto: `${CNJ_MASC} EXEQUENTE: RUI SALES MOTA  EXECUTADO: ${ESTADO}  Intimado: ${comOab}`,
        }),
      ]);
      expect(c.nome).toBeNull();
    });

    it('o credor antes do advogado, sem pontuação no meio, não herda a OAB', () => {
      const c = escolherCredor([
        pub({
          texto: `${CNJ_MASC} EXEQUENTE: MARTA DE SOUZA LIMA ADVOGADO: RUI SALES MOTA - PE12345  Advogada: ANA MARTA DE SOUZA LIMA - PE54321`,
          destinatarios: [['MARTA DE SOUZA LIMA', 'A']],
        }),
      ]);
      expect(c.nome).toBe('MARTA DE SOUZA LIMA');
    });
  });

  it('"NOME DO EXEQUENTE:" continua valendo como credor', () => {
    const c = escolherCredor([
      pub({
        texto: `${CNJ_MASC} NOME DO EXEQUENTE: MARTA DE SOUZA LIMA  `,
        destinatarios: [['MARTA DE SOUZA LIMA', 'A']],
      }),
    ]);
    expect(c).toMatchObject({ nome: 'MARTA DE SOUZA LIMA', fonte: 'cabecalho' });
  });

  it('aceita rótulo colado na palavra anterior ("ALAGOASAGRAVADOS:")', () => {
    const pubs = [
      pub({
        texto: `PROCESSO nº ${CNJ_MASC} (AP)AGRAVANTE: ESTADO DE ALAGOASAGRAVADOS: ROSANA FERREIRA DIAS, ${ESTATAL}`,
        destinatarios: [
          [ESTADO, 'A'],
          ['ROSANA FERREIRA DIAS', 'P'],
        ],
      }),
    ];
    expect(escolherCredor(pubs).nome).toBe('ROSANA FERREIRA DIAS');
  });

  it('perito do conjunto (opts.peritos) não vira credor', () => {
    // Sem cabeçalho nenhum: só o polo decide, e o perito vem antes no alfabeto.
    const pubs = [
      pub({
        texto: NOTIFICACAO_SIMPLES,
        destinatarios: [
          ['ADEMIR SOUTO CAVALCANTI', 'A'],
          [ESTADO, 'P'],
          ['LUCIANA MOTA FARIAS', 'A'],
        ],
      }),
    ];
    const c = escolherCredor(pubs, { peritos: new Set(['ADEMIR SOUTO CAVALCANTI']) });
    expect(c.nome).toBe('LUCIANA MOTA FARIAS');
    expect(c.fonte).toBe('polo');
    expect(c.outros).not.toContain('ADEMIR SOUTO CAVALCANTI');
  });

  it('perito citado no próprio processo não vira credor', () => {
    const pubs = [
      pub({
        data: '2025-06-10',
        texto: NOTIFICACAO_SIMPLES,
        destinatarios: [
          ['ADEMIR SOUTO CAVALCANTI', 'A'],
          [ESTADO, 'P'],
          ['LUCIANA MOTA FARIAS', 'A'],
        ],
      }),
      pub({
        data: '2025-03-02',
        texto:
          'DESPACHO Intime-se o perito contábil ADEMIR SOUTO CAVALCANTI para atualizar os cálculos.',
        destinatarios: [
          ['ADEMIR SOUTO CAVALCANTI', 'A'],
          [ESTADO, 'P'],
          ['LUCIANA MOTA FARIAS', 'A'],
        ],
      }),
    ];
    expect(escolherCredor(pubs).nome).toBe('LUCIANA MOTA FARIAS');
  });

  it('descarta a Caixa no polo A', () => {
    const pubs = [
      pub({
        texto: `${VARA}  ATOrd ${CNJ_MASC}  AUTOR: DENIS ARAGAO PINTO  RÉU: ${ESTATAL} E OUTROS (1)  NOTIFICAÇÃO PJE - JT`,
        destinatarios: [
          ['CAIXA ECONOMICA FEDERAL', 'A'],
          [ESTATAL, 'P'],
          ['DENIS ARAGAO PINTO', 'A'],
        ],
      }),
    ];
    expect(escolherCredor(pubs).nome).toBe('DENIS ARAGAO PINTO');
  });

  it('só ente e empresa no polo A → nome null', () => {
    const pubs = [
      pub({
        texto: NOTIFICACAO_SIMPLES,
        destinatarios: [
          [ESTADO, 'A'],
          ['SERVICOS TECNICOS DO NORDESTE S/A', 'A'],
          ['E.A.D.O.', 'A'],
        ],
      }),
    ];
    expect(escolherCredor(pubs)).toEqual({
      nome: null,
      fonte: null,
      plurima: false,
      espolio: false,
      outros: [],
    });
  });

  it('corta a cauda "ADVOGADO: Dr. ..." e mantém o Sá do sobrenome', () => {
    const pubs = [
      pub({
        texto: `PROCESSO nº ${CNJ_MASC} (AP) AGRAVANTE: ${ESTADO} AGRAVADO: RAIMUNDO DE SÁ MOREIRA ADVOGADO: Dr. Tiago Lins Barreto AGRAVADA: ${ESTATAL}`,
        destinatarios: [
          [ESTADO, 'A'],
          ['RAIMUNDO DE SÁ MOREIRA', 'P'],
        ],
      }),
    ];
    expect(escolherCredor(pubs).nome).toBe('RAIMUNDO DE SÁ MOREIRA');
  });

  it('espólio "NOME (ESPÓLIO DE) E OUTROS (3)" → "NOME (ESPÓLIO)", espólio e plúrima', () => {
    const pubs = [
      pub({
        texto: `${VARA}  CumSen ${CNJ_MASC}  EXEQUENTE: GERALDO BATISTA NEVES (ESPÓLIO DE) E OUTROS (3)  EXECUTADO: ${ESTADO} E OUTROS (1)  INTIMAÇÃO  Fica V. Sa. intimado`,
        destinatarios: [
          [ESTADO, 'P'],
          ['GERALDO BATISTA NEVES', 'A'],
        ],
      }),
    ];
    const c = escolherCredor(pubs);
    expect(c.nome).toBe('GERALDO BATISTA NEVES (ESPÓLIO)');
    expect(c.espolio).toBe(true);
    expect(c.plurima).toBe(true);
    expect(c.fonte).toBe('cabecalho');
  });

  it('espólio com a caixa quebrada do DJEN ("ESPóLIO") não corta o nome', () => {
    const pubs = [
      pub({
        texto: `${VARA}  CumSen ${CNJ_MASC}  EXEQUENTE: GERALDO BATISTA NEVES (ESPóLIO DE)  EXECUTADO: ${ESTADO}`,
        destinatarios: [['GERALDO BATISTA NEVES', 'A']],
      }),
    ];
    expect(escolherCredor(pubs).nome).toBe('GERALDO BATISTA NEVES (ESPÓLIO)');
  });

  it('cabeçalho sem rótulo conta como cabeçalho', () => {
    const pubs = [
      pub({
        texto: `${VARA}   ${CNJ_MASC}  : GERALDO BATISTA NEVES (ESPÓLIO DE) E OUTROS (3)  : ${ESTATAL} E OUTROS (1)  Destinatário: GERALDO BATISTA NEVES    NOTIFICAÇÃO PJe-JT`,
        destinatarios: [
          ['ADEMIR SOUTO CAVALCANTI', 'A'],
          ['GERALDO BATISTA NEVES', 'A'],
          [ESTATAL, 'P'],
        ],
      }),
    ];
    const c = escolherCredor(pubs);
    expect(c.nome).toBe('GERALDO BATISTA NEVES (ESPÓLIO)');
    expect(c.fonte).toBe('cabecalho');
    expect(c.plurima).toBe(true);
    // Só polo A (+1) contra cabeçalho (10): o perito não detectado fica atrás.
    expect(c.outros).toEqual(['ADEMIR SOUTO CAVALCANTI']);
  });

  it('acórdão sem rótulo com a estatal primeiro: o 2º nome é o recorrido', () => {
    const pubs = [
      pub({
        texto: `SEGUNDA TURMA  Relatora: FULANA DE TAL   ${CNJ_MASC}  : ${ESTATAL} E OUTROS (1)  : LUCIANA MOTA FARIAS  PROCESSO nº ${CNJ_MASC} (AP)`,
        destinatarios: [
          [ESTATAL, 'A'],
          ['LUCIANA MOTA FARIAS', 'P'],
        ],
      }),
    ];
    const c = escolherCredor(pubs);
    expect(c.nome).toBe('LUCIANA MOTA FARIAS');
    expect(c.fonte).toBe('recurso');
  });

  it('cabeçalho vence polo; empate vai pra publicação mais recente', () => {
    const cabecalho = pub({
      data: '2025-01-10',
      texto: `${VARA}  ATOrd ${CNJ_MASC}  AUTOR: MARTA DE SOUZA LIMA  RÉU: ${ESTADO}`,
      destinatarios: [
        ['ANA BEATRIZ COSTA', 'A'],
        ['MARTA DE SOUZA LIMA', 'A'],
      ],
    });
    expect(escolherCredor([cabecalho]).nome).toBe('MARTA DE SOUZA LIMA');

    const antiga = pub({
      data: '2024-01-10',
      texto: NOTIFICACAO_SIMPLES,
      destinatarios: [['ANA BEATRIZ COSTA', 'A']],
    });
    const recente = pub({
      data: '2025-01-10',
      texto: NOTIFICACAO_SIMPLES,
      destinatarios: [['BRUNO DIAS ROCHA', 'A']],
    });
    // Ordem de entrada invertida de propósito: a função não confia nela.
    expect(escolherCredor([antiga, recente]).nome).toBe('BRUNO DIAS ROCHA');
  });

  it('ignora publicação cancelada', () => {
    const pubs = [
      pub({
        cancelada: true,
        texto: `${VARA}  ATOrd ${CNJ_MASC}  AUTOR: MARTA DE SOUZA LIMA  RÉU: ${ESTADO}`,
      }),
      pub({ texto: NOTIFICACAO_SIMPLES, destinatarios: [['LUCIANA MOTA FARIAS', 'A']] }),
    ];
    expect(escolherCredor(pubs).nome).toBe('LUCIANA MOTA FARIAS');
  });
});

// ---------------------------------------------------------------------------

const ADV_CREDOR: AdvFixture = { id: 501, nome: 'VITOR HUGO SALES', oab: '12345' };
const ADV_DEVEDOR: AdvFixture = { id: 502, nome: 'ALINE MOURA BASTOS', oab: '6789' };
const ADV_DEVEDOR_2: AdvFixture = { id: 503, nome: 'CAMILA REIS FONTES', oab: '4321' };

describe('escolherAdvogado', () => {
  it('escolhe o do lado credor, mesmo vindo depois na ordem alfabética', () => {
    const pubs = [
      pub({
        texto: `${VARA}  CumSen ${CNJ_MASC}  EXEQUENTE: LUCIANA MOTA FARIAS  EXECUTADO: ${ESTATAL} E OUTROS (1)  DESTINATÁRIO(S): EXEQUENTE: LUCIANA MOTA FARIAS  ADVOGADO: VITOR HUGO SALES, OAB: 12345  EXECUTADO: ${ESTATAL}  ADVOGADO: ALINE MOURA BASTOS, OAB: 6789     NOTIFICAÇÃO PJe-JT`,
        destinatarios: [
          [ESTATAL, 'P'],
          ['LUCIANA MOTA FARIAS', 'A'],
        ],
        advogados: [ADV_DEVEDOR, ADV_CREDOR],
      }),
    ];
    expect(escolherAdvogado(pubs, 'LUCIANA MOTA FARIAS')).toEqual({
      nome: 'VITOR HUGO SALES',
      oab: '12345/AL',
    });
  });

  it('formato "fica notificado ... por seu advogado(a)": um voto pra cada lado', () => {
    const pubs = [
      pub({
        data: '2025-05-02',
        texto: `${VARA}  ATOrd ${CNJ_MASC}  AUTOR: DENIS ARAGAO PINTO  RÉU: ${ESTATAL} E OUTROS (1)  NOTIFICAÇÃO PJE - JTPor meio da presente, fica regularmente notificada(o) a(o) RECLAMADA(O)/RECORRIDO(A): ${ESTATAL}, por seu advogado(a): ALINE MOURA BASTOS, OAB: 6789`,
        destinatarios: [
          [ESTATAL, 'P'],
          ['DENIS ARAGAO PINTO', 'A'],
        ],
        advogados: [ADV_DEVEDOR, ADV_CREDOR],
      }),
      pub({
        data: '2025-05-01',
        texto: `${VARA}  ATOrd ${CNJ_MASC}  AUTOR: DENIS ARAGAO PINTO  RÉU: ${ESTATAL} E OUTROS (1)  NOTIFICAÇÃO PJE - JT Por meio da presente, fica regularmente notificado(a) a(o) DENIS ARAGAO PINTO, por seu advogado(a): VITOR HUGO SALES, OAB: 12345, a fim de cumprir`,
        destinatarios: [
          [ESTATAL, 'P'],
          ['DENIS ARAGAO PINTO', 'A'],
        ],
        advogados: [ADV_DEVEDOR, ADV_CREDOR],
      }),
    ];
    expect(escolherAdvogado(pubs)?.nome).toBe('VITOR HUGO SALES');
  });

  it('nunca escolhe o advogado do executado: só ele no texto → null', () => {
    const pubs = [
      pub({
        texto: `${VARA}  CumSen ${CNJ_MASC}  EXEQUENTE: LUCIANA MOTA FARIAS  EXECUTADO: ${ESTATAL} E OUTROS (1)  INTIMAÇÃO Fica intimado(a) executoriamente ${ESTATAL}, por seu(s) advogado(s) legalmente constituídos nos autos: Advogados do executado: ALINE MOURA BASTOS, CAMILA REIS FONTES, para comprovar o pagamento`,
        destinatarios: [
          [ESTATAL, 'P'],
          ['LUCIANA MOTA FARIAS', 'A'],
        ],
        advogados: [ADV_DEVEDOR, ADV_DEVEDOR_2, ADV_CREDOR],
      }),
    ];
    expect(escolherAdvogado(pubs, 'LUCIANA MOTA FARIAS')).toBeNull();
  });

  it('consolidarProcesso lista os advogados do lado que deve (o recálculo só apaga esses)', () => {
    const pubs = [
      pub({
        texto: `${VARA}  CumSen ${CNJ_MASC}  EXEQUENTE: LUCIANA MOTA FARIAS  EXECUTADO: ${ESTATAL} E OUTROS (1)  DESTINATÁRIO(S): EXEQUENTE: LUCIANA MOTA FARIAS  ADVOGADO: VITOR HUGO SALES, OAB: 12345  EXECUTADO: ${ESTATAL}  ADVOGADO: ALINE MOURA BASTOS, OAB: 6789     NOTIFICAÇÃO PJe-JT`,
        destinatarios: [
          [ESTATAL, 'P'],
          ['LUCIANA MOTA FARIAS', 'A'],
        ],
        advogados: [ADV_DEVEDOR, ADV_CREDOR],
      }),
    ];
    const r = consolidarProcesso(pubs);
    expect(r.advogado?.nome).toBe('VITOR HUGO SALES');
    expect(r.advogadosDevedor.map((a) => a.nome)).toEqual(['ALINE MOURA BASTOS']);
  });

  it('texto que não cita advogado → null (nunca cai em advogados[0])', () => {
    const pubs = [
      pub({
        texto: NOTIFICACAO_SIMPLES,
        destinatarios: [['LUCIANA MOTA FARIAS', 'A']],
        advogados: [ADV_DEVEDOR, ADV_CREDOR],
      }),
    ];
    expect(escolherAdvogado(pubs, 'LUCIANA MOTA FARIAS')).toBeNull();
  });

  it('troca de seção não vota: beneficiário de alvará logo depois do "RÉU:"', () => {
    const dest: Array<[string, Polo]> = [
      [ESTADO, 'P'],
      ['DENIS ARAGAO PINTO', 'A'],
    ];
    const pubs = [
      pub({
        data: '2025-09-01',
        texto: `${VARA}  ATOrd ${CNJ_MASC}  AUTOR: DENIS ARAGAO PINTO  RÉU: ${ESTADO}  INTIMAÇÃO Fica o(a) beneficiário(a) VITOR HUGO SALES intimado(a) de que foi expedido alvará judicial`,
        destinatarios: dest,
        advogados: [ADV_CREDOR],
      }),
      pub({
        data: '2025-08-01',
        texto: `${VARA}  ATOrd ${CNJ_MASC}  AUTOR: DENIS ARAGAO PINTO  RÉU: ${ESTADO}  NOTIFICAÇÃO PJE - JT Por meio da presente, fica regularmente notificado(a) a(o) DENIS ARAGAO PINTO, por seu advogado(a): VITOR HUGO SALES, OAB: 12345`,
        destinatarios: dest,
        advogados: [ADV_CREDOR],
      }),
    ];
    // Se o alvará contasse como voto de devedor (o "ESTADO" do cabeçalho é a
    // parte mais perto), ficaria 1 x 1 e o advogado do credor sumiria.
    expect(escolherAdvogado(pubs)?.nome).toBe('VITOR HUGO SALES');
  });

  it('"Advogado(s) de: NOME" — a parte vem depois do advogado', () => {
    const pubs = [
      pub({
        texto: `${VARA}   ${CNJ_MASC}  : DENIS ARAGAO PINTO E OUTROS (1)  : ${ESTATAL} E OUTROS (1)  DESTINATÁRIO(S):  Vitor Hugo Sales, OAB: 12345 Advogado(s) de: DENIS ARAGAO PINTO`,
        destinatarios: [
          [ESTATAL, 'P'],
          ['DENIS ARAGAO PINTO', 'A'],
        ],
        advogados: [ADV_CREDOR],
      }),
    ];
    expect(escolherAdvogado(pubs)?.nome).toBe('VITOR HUGO SALES');
  });

  it('a mesma OAB com e sem hífen (e id diferente) conta como um advogado só', () => {
    // O DJEN troca o id entre publicações e às vezes a grafia do nome junto.
    // Só a OAB normalizada liga "LEMOS 6191-B" a "LEMES 6191B".
    const credorComHifen: AdvFixture = { id: 610, nome: 'OSCAR PEIXOTO LEMOS', oab: '6191-B' };
    const credorSemHifen: AdvFixture = { id: 611, nome: 'OSCAR PEIXOTO LEMES', oab: '6191B' };
    const outroCredor: AdvFixture = { id: 612, nome: 'RITA CAMPOS VELOSO', oab: '7777' };
    const notifica = (adv: string) =>
      `${VARA}  ATOrd ${CNJ_MASC}  AUTOR: DENIS ARAGAO PINTO  RÉU: ${ESTADO}  NOTIFICAÇÃO PJE - JT Por meio da presente, fica regularmente notificado(a) a(o) DENIS ARAGAO PINTO, por seu advogado(a): ${adv}, a fim de cumprir`;
    const dest: Array<[string, Polo]> = [
      [ESTADO, 'P'],
      ['DENIS ARAGAO PINTO', 'A'],
    ];
    const pubs = [
      // A mais recente cita a outra advogada: se o Oscar fosse contado como
      // dois advogados de 1 voto cada, ela venceria pelo desempate de recência.
      pub({
        data: '2025-09-01',
        texto: notifica('RITA CAMPOS VELOSO'),
        destinatarios: dest,
        advogados: [credorSemHifen, outroCredor],
      }),
      pub({
        data: '2025-08-01',
        texto: notifica('OSCAR PEIXOTO LEMES'),
        destinatarios: dest,
        advogados: [credorSemHifen],
      }),
      pub({
        data: '2025-07-01',
        texto: notifica('OSCAR PEIXOTO LEMOS'),
        destinatarios: dest,
        advogados: [credorComHifen],
      }),
    ];
    const adv = escolherAdvogado(pubs);
    // Grafia da publicação mais recente onde ele aparece listado.
    expect(adv).toEqual({ nome: 'OSCAR PEIXOTO LEMES', oab: '6191B/AL' });
  });
});

// ---------------------------------------------------------------------------

function flag(codigo: string): RedFlag {
  return { codigo, categoria: 'NAVEGACIONAL', cor: 'cinza', precisao: 1, trecho: '', contexto: '' };
}

describe('codigosDedup', () => {
  it('deduplica mantendo a ordem da primeira aparição', () => {
    const flags = ['9', 'X1', '9', '4e', 'X1', '10'].map(flag);
    expect(codigosDedup(flags)).toEqual(['9', 'X1', '4e', '10']);
  });

  it('lista vazia → vazia', () => {
    expect(codigosDedup([])).toEqual([]);
  });
});

describe('consolidarProcesso', () => {
  it('junta credor, advogado e red flags das publicações válidas', () => {
    const pubs = [
      pub({
        data: '2025-09-01',
        texto: `${VARA}  CumSen ${CNJ_MASC}  EXEQUENTE: LUCIANA MOTA FARIAS  EXECUTADO: ${ESTADO}  DESTINATÁRIO(S): EXEQUENTE: LUCIANA MOTA FARIAS  ADVOGADO: VITOR HUGO SALES, OAB: 12345  DESPACHO Expeça-se ofício requisitório. Certifique-se o trânsito em julgado.`,
        destinatarios: [
          ['ADEMIR SOUTO CAVALCANTI', 'A'],
          [ESTADO, 'P'],
          ['LUCIANA MOTA FARIAS', 'A'],
        ],
        advogados: [ADV_DEVEDOR, ADV_CREDOR],
      }),
      pub({
        data: '2025-08-01',
        cancelada: true,
        texto: 'Homologo a cessão de crédito formalizada entre as partes.',
        destinatarios: [['ADEMIR SOUTO CAVALCANTI', 'A']],
      }),
    ];
    const r = consolidarProcesso(pubs, { peritos: new Set(['ADEMIR SOUTO CAVALCANTI']) });
    expect(r.credor.nome).toBe('LUCIANA MOTA FARIAS');
    expect(r.credor.outros).toEqual([]);
    expect(r.advogado).toEqual({ nome: 'VITOR HUGO SALES', oab: '12345/AL' });
    expect(r.redFlags).toEqual(codigosDedup(pubs[0]!.redFlags));
    // A cessão estava só na publicação cancelada.
    expect(r.redFlags).not.toContain('1');
  });
});
