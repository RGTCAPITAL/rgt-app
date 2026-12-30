import { describe, expect, it } from 'vitest';
import { dataIso, interpretar, semDocumento } from './interpretar';
import { CONSULTAS, type Consulta } from './tipos';

/**
 * Mesmo formato das respostas de 24/12/2026, com todos os valores inventados:
 * nome, CPF (válido só na conta), CNPJ, números de processo e códigos.
 */
const CREDORA = 'Credora Teste da Silva';
const CPF = '529.982.247-25';
const CNPJ = '11.222.333/0001-81';
const PDF = 'https://apiv3.directd.com.br/api/Historico?ConsultaUid=uid-teste&Extensao=PDF';

type Campos = Record<string, unknown>;

const TRF: Campos = {
  codigoValidacao: '0-0000-0000-1',
  dataEmissao: '24/12/2026 06:23:48',
  dataValidade: '24/03/2027 00:00:00',
  documento: CPF,
  nomeEntidade: 'CREDORA TESTE DA SILVA',
  numeroCertidao: '00001/2026',
  possuiProcesso: false,
  processos: [],
  status: 'Não constam processos.',
};
const NADA_CONSTA: Record<Consulta, Campos> = {
  federal_civel: { ...TRF, tipoCertidao: 'Cível' },
  federal_criminal: { ...TRF, tipoCertidao: 'Criminal' },
  trabalhista: {
    nome: 'CREDORA TESTE DA SILVA',
    documentoConsultado: CPF,
    numeroCertidao: '000000001/2026',
    dataExpedicao: '24/12/2026 06:23:48',
    dataValidade: '22/06/2027 00:00:00',
    possuiProcesso: false,
    totalProcessos: 0,
    status: `Certifica-se que CREDORA TESTE DA SILVA, inscrito(a) no CPF sob o nº ${CPF}, NÃO CONSTA como inadimplente no Banco Nacional de Devedores Trabalhistas.`,
    processos: [],
  },
  tributos_federais: {
    titulo: 'CERTIDÃO NEGATIVA DE DÉBITOS RELATIVOS AOS TRIBUTOS FEDERAIS',
    cpf: CPF,
    nome: 'CREDORA TESTE DA SILVA',
    emitidaAs: '24/12/2026 06:23:48',
    validaAte: '22/06/2027',
    status: 'NADA CONSTA',
    possuiDividas: false,
    listaDividas: [],
    codigoControleCertidao: 'AAAA.BBBB.CCCC.DDDD',
  },
  tributos_estaduais: {
    nomeEntidade: 'CREDORA TESTE DA SILVA',
    documentoConsultado: CPF,
    uf: 'AL',
    inscricaoEstadual: null,
    dataEmissao: '24/12/2026 06:23:48',
    dataValidade: '22/02/2027 00:00:00',
    possuiDebito: false,
    debitos: [],
    efeitoNegativa: null,
    numeroCertidao: null,
    status: 'Entidade não possui débitos',
    codigoValidacao: 'AAAA-BBBB-CCCC-DDDD',
    observacao: 'Certidão Negativa De Débitos De Tributos Estaduais - Alagoas',
  },
};

const PROCESSO = {
  numero: '0000001-11.2099.4.05.8000',
  classeProcessual: 'EXECUÇÃO FISCAL',
  juizo: '1ª Vara de Teste',
  local: null,
};

const resposta = (retorno: unknown, meta: Campos = {}) => ({
  metaDados: { resultado: 'Sucesso', urlComprovante: PDF, ...meta },
  retorno,
});
/** A resposta limpa da consulta, com o que o teste quiser mudar. */
const ler = (consulta: Consulta, muda: Campos = {}, meta: Campos = {}) =>
  interpretar(consulta, resposta({ ...NADA_CONSTA[consulta], ...muda }, meta), CREDORA);

describe('certidão limpa', () => {
  it.each(CONSULTAS)('%s: nada consta, com PDF e o nome certo', (consulta) => {
    expect(ler(consulta)).toMatchObject({
      resultado: 'limpa',
      resumo: 'Nada consta.',
      detalhes: [],
      processosTotal: null,
      url: PDF,
    });
  });

  it.each([
    ['federal_civel', '2027-03-24', '0-0000-0000-1'],
    ['federal_criminal', '2027-03-24', '0-0000-0000-1'],
    ['trabalhista', '2027-06-22', null],
    ['tributos_federais', '2027-06-22', 'AAAA.BBBB.CCCC.DDDD'],
    ['tributos_estaduais', '2027-02-22', 'AAAA-BBBB-CCCC-DDDD'],
  ] as const)('%s: guarda emissão, validade e código', (consulta, validaAte, codigo) => {
    expect(ler(consulta)).toMatchObject({ emitidaEm: '2026-12-24', validaAte, codigo });
  });
});

describe('o órgão não emitiu', () => {
  const semPdf = { resultado: 'Sucesso Com Ressalvas', urlComprovante: null };

  it('imposto com ressalvas é pendência, mesmo com efeitoNegativa = true', () => {
    const l = ler(
      'tributos_estaduais',
      {
        possuiDebito: null,
        efeitoNegativa: true,
        dataEmissao: null,
        dataValidade: null,
        codigoValidacao: null,
        status: 'A entidade possui pendências que impedem a emissão',
        observacao: 'Não foi possível emitir a Certidão',
      },
      semPdf,
    );
    expect(l).toMatchObject({ resultado: 'pendencia', validaAte: null, codigo: null, url: null });
    expect(l?.resumo).toMatch(/^O órgão não emitiu a certidão/);
  });

  it('tribunal com ressalvas é pendência, sem afirmar que há processo', () => {
    const l = ler(
      'federal_civel',
      { possuiProcesso: null, nomeEntidade: null, status: 'Não foi possível realizar a emissão' },
      semPdf,
    );
    expect(l?.resultado).toBe('pendencia');
    expect(l?.resumo).toMatch(/pode haver processo/);
  });

  it.each(CONSULTAS)('%s: sem PDF e sem o campo de sempre também é pendência', (c) => {
    const vazio = { possuiProcesso: null, possuiDividas: null, possuiDebito: null };
    expect(ler(c, vazio, { urlComprovante: null })?.resultado).toBe('pendencia');
  });

  it.each(CONSULTAS)('%s: ressalvas nunca vira limpa, nem se o resto disser que está', (c) => {
    expect(ler(c, {}, { resultado: 'Sucesso Com Ressalvas' })?.resultado).toBe('pendencia');
  });
});

describe('certidão positiva', () => {
  it('um processo: conta e mostra número, classe e vara', () => {
    expect(
      ler('federal_civel', {
        possuiProcesso: true,
        processos: [PROCESSO],
        status: 'Constam processos.',
      }),
    ).toMatchObject({
      resultado: 'pendencia',
      resumo: 'Consta 1 processo contra o credor.',
      detalhes: ['0000001-11.2099.4.05.8000 · EXECUÇÃO FISCAL, 1ª Vara de Teste'],
      processosTotal: 1,
    });
  });

  it('lista grande: mostra os cinco primeiros e o total que o órgão informou', () => {
    const processos = Array.from({ length: 8 }, (_, i) => ({
      codigo: `000000${i}-11.2099.5.19.0001`,
      local: 'Vara do Trabalho de Teste',
    }));
    const l = ler('trabalhista', { possuiProcesso: true, totalProcessos: 3702, processos });
    expect(l?.detalhes).toHaveLength(5);
    expect(l).toMatchObject({
      resumo: 'Constam 3.702 processos contra o credor.',
      processosTotal: 3702,
    });
  });

  it('processo na lista vale mais que o campo dizendo que não há', () => {
    expect(ler('federal_criminal', { processos: [PROCESSO] })?.resultado).toBe('pendencia');
  });

  it('o campo diz que há, mas a lista veio vazia: ainda é pendência', () => {
    expect(ler('trabalhista', { possuiProcesso: true })).toMatchObject({
      resultado: 'pendencia',
      resumo: 'Consta processo contra o credor.',
    });
  });

  it('imposto com dívida é pendência', () => {
    expect(
      ler('tributos_federais', {
        titulo: 'CERTIDÃO POSITIVA DE DÉBITOS',
        status: 'CONSTA',
        possuiDividas: true,
        listaDividas: [{ descricao: 'IRPF', valor: 10 }],
      }),
    ).toMatchObject({
      resultado: 'pendencia',
      resumo: 'Consta dívida no nome do credor.',
      detalhes: ['IRPF, 10'],
    });
  });
});

describe('positiva com efeito de negativa', () => {
  it('dívida parcelada ou suspensa: uma pessoa confere', () => {
    const l = ler('tributos_federais', {
      titulo: 'CERTIDÃO POSITIVA COM EFEITOS DE NEGATIVA DE DÉBITOS',
      status: 'CONSTA',
      possuiDividas: true,
    });
    expect(l?.resultado).toBe('conferir');
    expect(l?.resumo).toMatch(/positiva com efeito de negativa/);
  });

  it('em tribunal não alivia: continua pendência', () => {
    expect(
      ler('trabalhista', { possuiProcesso: true, status: 'Positiva com efeito de negativa' })
        ?.resultado,
    ).toBe('pendencia');
  });

  it('a SEFAZ-AL escreve "Efeito Negativo": também é para conferir', () => {
    expect(
      ler('tributos_estaduais', {
        possuiDebito: true,
        status: 'Entidade possui débitos',
        observacao: 'Certidão Positiva com Efeito Negativo',
      })?.resultado,
    ).toBe('conferir');
  });

  // O texto oficial dessa certidão também tem "não constam inscrições em Dívida Ativa".
  it.each<[string, Consulta, Campos]>([
    [
      'o título diz',
      'tributos_federais',
      {
        titulo: 'CERTIDÃO POSITIVA COM EFEITOS DE NEGATIVA DE DÉBITOS',
        status: 'Não constam inscrições em Dívida Ativa da União',
      },
    ],
    ['a observação diz', 'tributos_estaduais', { observacao: 'Certidão Positiva de Débitos' }],
    ['o campo efeitoNegativa diz', 'tributos_estaduais', { efeitoNegativa: true }],
  ])('%s que é positiva e o outro campo diz que não deve: nunca limpa', (_, consulta, campos) => {
    const l = ler(consulta, campos);
    expect(l?.resultado).toBe('conferir');
    expect(l?.resumo).toMatch(/chama esta certidão de positiva/);
  });
});

describe('na dúvida, uma pessoa confere', () => {
  it.each([
    ['federal_civel', 'possuiProcesso'],
    ['federal_criminal', 'possuiProcesso'],
    ['trabalhista', 'possuiProcesso'],
    ['tributos_federais', 'possuiDividas'],
    ['tributos_estaduais', 'possuiDebito'],
  ] as const)('%s: %s vazio não vira limpa', (consulta, campo) => {
    expect(ler(consulta, { [campo]: null })?.resultado).toBe('conferir');
    expect(ler(consulta, { [campo]: undefined })?.resultado).toBe('conferir');
    expect(ler(consulta, { [campo]: 'false' })?.resultado).toBe('conferir');
  });

  it('o campo diz que não há, mas o texto não confirma', () => {
    expect(ler('federal_civel', { status: 'Certidão emitida' })?.resultado).toBe('conferir');
    expect(ler('federal_civel', { status: null })?.resultado).toBe('conferir');
  });

  it('limpa sem o endereço do PDF: quem guarda o arquivo é que marca a falta', () => {
    const l = ler('trabalhista', {}, { urlComprovante: null });
    expect(l).toMatchObject({ resultado: 'limpa', url: null });
  });

  it('saiu com o nome de outra pessoa', () => {
    const l = ler('tributos_federais', { nome: 'OUTRA PESSOA TESTE' });
    expect(l?.resultado).toBe('conferir');
    expect(l?.resumo).toMatch(/outro nome/);
  });

  it('o estado escreve um aviso no lugar do nome de quem não tem cadastro lá (MT)', () => {
    const nomeEntidade = 'Contribuinte não consta no Cadastro de Contribuinte da SEFAZ e PGE';
    expect(ler('tributos_estaduais', { nome: undefined, nomeEntidade })).toMatchObject({
      resultado: 'limpa',
      resumo: 'Nada consta.',
    });
  });

  it('nome com acento, partícula ou sobrenome a mais é a mesma pessoa', () => {
    expect(ler('federal_civel', { nomeEntidade: 'CRÉDORA TESTE SILVA EXEMPLO' })?.resultado).toBe(
      'limpa',
    );
  });

  it('operação sem o nome do credor não confirma ninguém', () => {
    const corpo = resposta(NADA_CONSTA.trabalhista);
    expect(interpretar('trabalhista', corpo, '')?.resultado).toBe('conferir');
  });

  it('a certidão veio sem nome: não dá para saber de quem é', () => {
    const l = ler('federal_civel', { nomeEntidade: null });
    expect(l?.resultado).toBe('conferir');
    expect(l?.resumo).toMatch(/veio sem o nome/);
  });

  it.each([null, '', 'indeterminada', '2027-03-24'])(
    'validade "%s": sem data que se leia, não fica verde para sempre',
    (dataValidade) => {
      const l = ler('federal_civel', { dataValidade });
      expect(l).toMatchObject({ resultado: 'conferir', validaAte: null });
      expect(l?.resumo).toMatch(/não disse até quando vale/);
    },
  );
});

describe('formato que a plataforma não conhece', () => {
  it.each([
    ['nada', null],
    ['texto', 'Sucesso'],
    ['lista', []],
    ['sem metaDados', { retorno: TRF }],
    ['sem retorno', resposta(null)],
    ['retorno em texto', resposta('Não constam processos.')],
    ['falha do órgão', resposta(TRF, { resultado: 'Falha Ao Realizar Consulta' })],
    ['ainda processando', resposta(TRF, { resultado: 'Em Processamento' })],
  ])('%s: devolve null, nunca limpa', (_, corpo) => {
    expect(interpretar('federal_civel', corpo, CREDORA)).toBeNull();
  });

  it('a resposta de uma certidão lida como outra não vira limpa', () => {
    const corpo = resposta(NADA_CONSTA.trabalhista);
    expect(interpretar('tributos_federais', corpo, CREDORA)?.resultado).toBe('conferir');
  });
});

describe('datas', () => {
  it('com ou sem hora, vira ano-mês-dia', () => {
    expect(dataIso('24/12/2026 06:23:48')).toBe('2026-12-24');
    expect(dataIso(' 22/06/2027 ')).toBe('2027-06-22');
    expect(dataIso('29/02/2028')).toBe('2028-02-29');
  });

  it.each(['31/02/2027', '29/02/2027', '00/01/2027', '12/24/2026', '2026-12-24', '', null, 5])(
    '%s não é data: null',
    (v) => expect(dataIso(v)).toBeNull(),
  );
});

describe('CPF e CNPJ não chegam à tela', () => {
  it('tira com ou sem pontuação e deixa o resto do texto', () => {
    expect(semDocumento(`CPF ${CPF}, CNPJ ${CNPJ}.`)).toBe('CPF …, CNPJ ….');
    expect(semDocumento('CPF 52998224725 CNPJ 11222333000181')).toBe('CPF … CNPJ …');
    expect(semDocumento('Valor 1.234,56 na 2ª Vara')).toBe('Valor 1.234,56 na 2ª Vara');
  });

  it('o texto do órgão que traz o CPF não vai para o resumo', () => {
    const l = ler('trabalhista', {
      possuiProcesso: true,
      status: `CREDORA TESTE, CPF ${CPF}, CONSTA como inadimplente`,
    });
    expect(`${l?.resumo} ${l?.detalhes.join(' ')}`).not.toContain(CPF);
  });

  it('a linha do processo perde o CPF e o CNPJ, mas não o número do processo', () => {
    const l = ler('federal_civel', {
      processos: [{ ...PROCESSO, juizo: `Vara de Teste (${CPF})` }, `Execução contra ${CNPJ}`],
    });
    expect(l?.detalhes).toEqual([
      '0000001-11.2099.4.05.8000 · EXECUÇÃO FISCAL, Vara de Teste (…)',
      'Execução contra …',
    ]);
  });
});
