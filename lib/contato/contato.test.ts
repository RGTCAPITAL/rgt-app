// Dados todos fictícios (repo público): nomes, CPFs e telefones inventados.
import { describe, expect, it } from 'vitest';

import { consolidar, precisaOutraFonte } from './consolidar';
import { lerCredilink } from './credilink';
import { lerDirectData } from './directdata';
import {
  cpfDe,
  formatarTelefone,
  idadeEm,
  lerSimNao,
  normalizarData,
  normalizarTelefone,
} from './normalizar';
import type { ResultadoFonte } from './tipos';

const HOJE = '2026-12-16';
const CPF = '11122233344';

function respostaDD(retorno: Record<string, unknown> | null, resultado = 'Sucesso') {
  return { metaDados: { consultaNome: 'Cadastro - Pessoa Física - Plus', resultado }, retorno };
}

const ddBase = {
  cpf: '111.222.333-44',
  nome: 'FULANA DE TAL',
  dataNascimento: '30/11/1964 00:00:00',
  telefones: [
    {
      telefoneComDDD: '(82) 99999-0001',
      operadora: 'TIM',
      tipoTelefone: 'CELULAR',
      whatsApp: true,
    },
    {
      telefoneComDDD: '(82) 98888-0002',
      operadora: 'OI',
      tipoTelefone: 'CELULAR',
      whatsApp: false,
    },
    {
      telefoneComDDD: '(82) 3333-0003',
      operadora: 'OI',
      tipoTelefone: 'RESIDENCIAL',
      whatsApp: false,
    },
  ],
  emails: [{ enderecoEmail: 'Fulana@Exemplo.com ' }],
  obito: false,
  situacaoCadastral: 'Regular',
  parentescos: [{ grauParentesco: 'Irmão(A)', nome: 'CICLANO DE TAL', obito: true }],
};

describe('normalizar', () => {
  it('telefone: tira máscara e 55, recusa o que não é telefone', () => {
    expect(normalizarTelefone('(82) 99999-0001')).toBe('82999990001');
    expect(normalizarTelefone('+55 82 3333-0003')).toBe('8233330003');
    expect(normalizarTelefone('082999990001')).toBe('82999990001');
    expect(normalizarTelefone('99999-0001')).toBeNull(); // sem DDD
    expect(normalizarTelefone('82 89999-0001')).toBeNull(); // 11 dígitos sem o 9
    expect(normalizarTelefone('')).toBeNull();
    expect(formatarTelefone('82999990001')).toBe('(82) 99999-0001');
    expect(formatarTelefone('8233330003')).toBe('(82) 3333-0003');
  });

  it('data e idade', () => {
    expect(normalizarData('30/11/1964 00:00:00')).toBe('1964-11-30');
    expect(normalizarData('1964-11-30T00:00:00')).toBe('1964-11-30');
    expect(normalizarData('31/02/1964')).toBeNull();
    expect(normalizarData('')).toBeNull();
    expect(idadeEm('1964-11-30', HOJE)).toBe(62);
    expect(idadeEm('1964-12-17', HOJE)).toBe(61); // aniversário amanhã
  });

  it('CPF: número ou texto, devolve os zeros à esquerda; CNPJ não é CPF', () => {
    expect(cpfDe(122233344)).toBe('00122233344');
    expect(cpfDe('1122233344')).toBe('01122233344');
    expect(cpfDe('111.222.333-44')).toBe('11122233344');
    expect(cpfDe('12345678000199')).toBeNull();
    expect(cpfDe('')).toBeNull();
    expect(cpfDe(null)).toBeNull();
  });

  it('sim/não em vários formatos', () => {
    expect(lerSimNao('S')).toBe(true);
    expect(lerSimNao('Não')).toBe(false);
    expect(lerSimNao(true)).toBe(true);
    expect(lerSimNao('')).toBeNull();
  });
});

describe('Direct Data', () => {
  it('lê telefones, e-mail, nascimento e parentes', () => {
    const r = lerDirectData(respostaDD(ddBase));
    expect(r).toMatchObject({ encontrado: true, cpf: CPF, situacaoReceita: 'Regular' });
    expect(r.telefones.map((t) => [t.numero, t.tipo, t.whatsapp])).toEqual([
      ['82999990001', 'celular', true],
      ['82988880002', 'celular', false],
      ['8233330003', 'fixo', false],
    ]);
    expect(r.telefones.every((t) => t.estrelas === null && t.doCredor)).toBe(true);
    expect(r.emails).toEqual(['fulana@exemplo.com']);
    expect(r.dataNascimento).toBe('1964-11-30');
    expect(r.obito).toBe('nao');
    expect(r.parentes).toEqual([{ nome: 'CICLANO DE TAL', grau: 'Irmão(A)', obito: 'sim' }]);
  });

  it('óbito pela situação na Receita, mesmo com a flag false', () => {
    const r = lerDirectData(
      respostaDD({
        ...ddBase,
        obito: false,
        situacaoCadastral: 'Titular Falecido',
        dataSituacaoCadastral: '17/08/2025 00:00:00',
      }),
    );
    expect(r.obito).toBe('sim');
    expect(r.obitoData).toBe('2025-08-17');
  });

  it('CPF não encontrado: sem contato e óbito não verificado', () => {
    const r = lerDirectData(respostaDD(null, 'Documento ou Entidade Não Encontrada'));
    expect(r).toMatchObject({ encontrado: false, telefones: [], obito: 'nao_verificado' });
  });

  it('resposta vazia ou estranha não quebra', () => {
    expect(lerDirectData(undefined).encontrado).toBe(false);
    expect(lerDirectData({ retorno: { telefones: 'x' } }).encontrado).toBe(false);
  });
});

// Formato real da Credilink (conferido em 18/12/2026), com dados inventados:
// pessoa em credilink_webservice.consulta_ccf619, telefones em <bloco>.telefone[],
// whatsapp/statustelefone numéricos, CPF como número e sem zeros à esquerda.
function respostaCredilink(corpo: Record<string, unknown>, code = '200') {
  return {
    code_message: 'Consulta realizada com sucesso',
    code,
    service: 'completo',
    credilink_webservice: corpo,
  };
}

/** Telefone como a Credilink manda: `numero` é o da casa, `atualizacao` não é data. */
function telCL(campos: Record<string, unknown>) {
  return {
    contador: 1,
    nome: 'FULANA DE TAL',
    telefone: '',
    dt_istalacao: '',
    endereco: 'RUA INVENTADA',
    numero: 123,
    complemento: '',
    bairro: 'CENTRO',
    cep: '00000000',
    cidade: 'MACEIO',
    uf: 'AL',
    cpfcnpj: CPF,
    sexo: 'F',
    mae: 'MAE DE TAL',
    nasc: '30/11/1964',
    titulo_eleitor: '',
    statustelefone: 0,
    atualizacao: 'CAT',
    operadora: 'TIM',
    procon: '(NAO TEM)',
    emails: '',
    whatsapp: '',
    ...campos,
  };
}

function ccf619(campos: Record<string, unknown> = {}) {
  return {
    codigo_consulta: 1,
    nome_completo: 'FULANA DE TAL',
    nomeSocial: '',
    cpf: Number(CPF),
    data_nascimento: '30/11/64',
    dt_nascimento: '30/11/1964',
    idade: 62,
    sexo: 'F',
    filiacao: 'MAE DE TAL',
    signo: 'SAGITARIO',
    statusReceita: 'REGULAR',
    ...campos,
  };
}

// Vivo, com WhatsApp 5★.
const clBase = {
  consulta_ccf619: ccf619(),
  consulta_telefone_proprietario: {
    telefone: [
      telCL({ telefone: '82999990001', whatsapp: 1, statustelefone: 5, operadora: 'TIM' }),
      telCL({ telefone: '82977770004', whatsapp: 0, statustelefone: 1, operadora: 'VIVO' }),
    ],
  },
  consulta_emails_proprietario: { emails: 'Fulana@Exemplo.com,outra@exemplo.com' },
  parentes: {
    telefone: [
      telCL({
        nome: 'CICLANO DE TAL',
        grau_parentesco: 'IRMAO(A)',
        telefone: '82966660005',
        statustelefone: 5,
        cpfcnpj: '99988877766',
      }),
      // parente sem telefone e sem grau: entra na lista de parentes, não na de telefones
      telCL({ nome: 'BELTRANA DE TAL', grau_parentesco: '', telefone: '', cpfcnpj: '55566677788' }),
    ],
  },
  outros_contatos: {},
  comercial: {},
  vizinhos: { telefone: [telCL({ telefone: '82955550009', cpfcnpj: '44455566677' })] },
  moradores: { telefone: [telCL({ telefone: '82955550010', cpfcnpj: '44455566678' })] },
  obito: {},
  rendapf: [{ sequencial: 1, valorrenda: '1000,00' }],
};

// Falecida: certidão de óbito (nu_cpf sem os zeros) + "TITULAR FALECIDO"; sem telefone próprio.
const CPF_ZERO = '00122233344';
const clFalecido = {
  consulta_ccf619: ccf619({ cpf: Number(CPF_ZERO), statusReceita: 'TITULAR FALECIDO' }),
  consulta_telefone_proprietario: {},
  consulta_emails_proprietario: { emails: null },
  parentes: {
    telefone: [
      telCL({
        nome: 'FILHO DE TAL',
        grau_parentesco: 'FILHO(A)',
        telefone: '82944440006',
        whatsapp: 1,
        statustelefone: 5,
        cpfcnpj: '99988877700',
      }),
      telCL({
        nome: 'FILHA DE TAL',
        grau_parentesco: '',
        telefone: '8233330007',
        statustelefone: 0,
        cpfcnpj: '99988877711',
      }),
    ],
  },
  outros_contatos: {},
  comercial: {},
  obito: {
    registro: [
      {
        contador: 1,
        nu_cpf: '122233344',
        nomefalecido: 'FULANA DE TAL',
        dt_nasc: '30/11/1964',
        dt_obito: '10/05/2025',
        dt_lavrat: '12/05/2025',
        uf: '',
      },
    ],
  },
};

describe('Credilink', () => {
  it('lê pessoa do consulta_ccf619, estrelas, WhatsApp 1/0 e separa telefone de parente', () => {
    const r = lerCredilink(respostaCredilink(clBase), { cpf: CPF });
    expect(r).toMatchObject({
      encontrado: true,
      motivo: null,
      cpf: CPF,
      nome: 'FULANA DE TAL',
      situacaoReceita: 'REGULAR',
      dataNascimento: '1964-11-30', // de dt_nascimento; data_nascimento vem com ano de 2 dígitos
    });
    expect(r.telefones).toEqual([
      expect.objectContaining({
        numero: '82999990001',
        whatsapp: true,
        estrelas: 5,
        doCredor: true,
      }),
      expect.objectContaining({
        numero: '82977770004',
        whatsapp: false,
        estrelas: 1,
        doCredor: true,
      }),
      expect.objectContaining({
        numero: '82966660005',
        estrelas: 5,
        doCredor: false,
        deQuem: 'IRMAO(A)',
      }),
    ]); // vizinhos e moradores de fora
    expect(r.emails).toEqual(['fulana@exemplo.com', 'outra@exemplo.com']);
    expect(r.parentes).toEqual([
      { nome: 'CICLANO DE TAL', grau: 'IRMAO(A)', obito: 'nao_verificado' },
      { nome: 'BELTRANA DE TAL', grau: null, obito: 'nao_verificado' },
    ]);
  });

  it('statustelefone 0 = sem nota (o telefone fica); whatsapp vazio = não sabe', () => {
    const r = lerCredilink(
      respostaCredilink({
        ...clBase,
        consulta_telefone_proprietario: {
          telefone: telCL({ telefone: '8233330003', statustelefone: 0, whatsapp: '' }),
        },
      }),
      { cpf: CPF },
    );
    expect(r.telefones[0]).toMatchObject({
      numero: '8233330003',
      tipo: 'fixo',
      estrelas: null,
      whatsapp: null,
      doCredor: true,
    });
  });

  it('CPF começando com 0: cpf e cpfcnpj sem os zeros continuam sendo do credor', () => {
    const r = lerCredilink(
      respostaCredilink({
        ...clBase,
        consulta_ccf619: ccf619({ cpf: Number(CPF_ZERO) }),
        consulta_telefone_proprietario: {
          telefone: [
            telCL({
              telefone: '82999990001',
              cpfcnpj: '122233344',
              whatsapp: 1,
              statustelefone: 5,
            }),
          ],
        },
      }),
      { cpf: CPF_ZERO },
    );
    expect(r.cpf).toBe(CPF_ZERO);
    expect(r.telefones.find((t) => t.numero === '82999990001')?.doCredor).toBe(true);
  });

  it('outros contatos e comercial (CNPJ do trabalho) não são do credor', () => {
    const r = lerCredilink(
      respostaCredilink({
        ...clBase,
        outros_contatos: {
          telefone: [telCL({ telefone: '8232220008', cpfcnpj: '12345678000199' })],
        },
        comercial: {
          telefone: [
            telCL({
              nome: 'EMPRESA INVENTADA LTDA',
              telefone: '8232220011',
              cpfcnpj: '98765432000188',
            }),
          ],
        },
      }),
      { cpf: CPF },
    );
    expect(r.telefones.filter((t) => !t.doCredor).map((t) => [t.numero, t.deQuem])).toEqual([
      ['82966660005', 'IRMAO(A)'],
      ['8232220008', 'Outro contato'],
      ['8232220011', 'Trabalho'],
    ]);
  });

  it('sem telefone: achou a pessoa, mas sem contato', () => {
    const r = lerCredilink(
      respostaCredilink({
        consulta_ccf619: ccf619(),
        consulta_telefone_proprietario: {},
        consulta_emails_proprietario: { emails: null },
        parentes: {},
        outros_contatos: {},
        comercial: {},
        obito: {},
      }),
      { cpf: CPF },
    );
    expect(r).toMatchObject({ encontrado: true, nome: 'FULANA DE TAL', telefones: [], emails: [] });
    expect(consolidar([r], HOJE).comContato).toBe(false);
  });

  it('falecido: certidão (nu_cpf com 9 dígitos) e "TITULAR FALECIDO"; parentes viram o contato', () => {
    const r = lerCredilink(respostaCredilink(clFalecido), { cpf: CPF_ZERO });
    expect(r).toMatchObject({
      encontrado: true,
      obito: 'sim',
      obitoData: '2025-05-10',
      situacaoReceita: 'TITULAR FALECIDO',
    });
    expect(r.telefones.every((t) => !t.doCredor)).toBe(true);
    expect(r.telefones.map((t) => [t.numero, t.deQuem, t.estrelas])).toEqual([
      ['82944440006', 'FILHO(A)', 5],
      ['8233330007', 'Parente', null],
    ]);
    expect(r.parentes.map((p) => p.nome)).toEqual(['FILHO DE TAL', 'FILHA DE TAL']);
    expect(precisaOutraFonte(consolidar([r], HOJE), 10_000, { valorAltoEmail: 200_000 })).toEqual({
      precisa: true,
      motivo: 'credor falecido: buscar contato dos herdeiros',
    });
  });

  it('óbito só pela Receita (sem certidão) também vale', () => {
    for (const statusReceita of ['TITULAR FALECIDO', 'BAIXADA']) {
      const r = lerCredilink(
        respostaCredilink({ ...clFalecido, consulta_ccf619: ccf619({ statusReceita }), obito: {} }),
        { cpf: CPF },
      );
      expect(r).toMatchObject({ obito: 'sim', obitoData: null });
    }
    const suspensa = lerCredilink(
      respostaCredilink({ ...clBase, consulta_ccf619: ccf619({ statusReceita: 'SUSPENSA' }) }),
      { cpf: CPF },
    );
    expect(suspensa).toMatchObject({ obito: 'nao_verificado', situacaoReceita: 'SUSPENSA' });
  });

  it('sem produto de óbito no contrato: "não verificado", nunca "vivo"', () => {
    expect(lerCredilink(respostaCredilink(clBase), { cpf: CPF }).obito).toBe('nao_verificado');
    expect(lerCredilink(respostaCredilink(clBase), { cpf: CPF, obitoContratado: true }).obito).toBe(
      'nao',
    );
  });

  it('registro de óbito de outro CPF não vale', () => {
    const r = lerCredilink(
      respostaCredilink({
        ...clBase,
        obito: { registro: [{ dt_obito: '10/05/2025', nu_cpf: '99988877766' }] },
      }),
      { cpf: CPF },
    );
    expect(r.obito).toBe('nao_verificado');
  });

  it('não encontrado: credilink_webservice vem como o texto "{}" e code vazio', () => {
    const r = lerCredilink(
      { code_message: '', code: '', service: 'completo', credilink_webservice: '{}' },
      { cpf: CPF },
    );
    expect(r).toMatchObject({
      encontrado: false,
      motivo: 'não encontrado',
      telefones: [],
      obito: 'nao_verificado',
    });
  });

  it('códigos 399 (menor de idade) e 016 (CPF inválido): não encontrado com motivo', () => {
    const menor = lerCredilink(
      {
        code_message: 'Registro Pertence a menor de Idade',
        code: '399',
        service: 'completo',
        credilink_webservice: '{}',
      },
      { cpf: CPF },
    );
    expect(menor).toMatchObject({ encontrado: false, motivo: expect.stringContaining('menor') });
    const invalido = lerCredilink(
      {
        code_message: 'CPF/CNPJ Inválido',
        code: '016',
        service: 'completo',
        credilink_webservice: '{}',
      },
      { cpf: CPF },
    );
    expect(invalido).toMatchObject({ encontrado: false, motivo: 'CPF inválido' });
  });

  it('busca por nome que acha empresa (CNPJ) ou outro CPF: não é o credor', () => {
    const empresa = lerCredilink(
      respostaCredilink({
        ...clBase,
        consulta_ccf619: ccf619({
          cpf: 12345678000199,
          statusReceita: 'BAIXADA',
          dt_nascimento: '',
        }),
      }),
      { cpf: CPF },
    );
    expect(empresa).toMatchObject({ encontrado: false, telefones: [], obito: 'nao_verificado' });
    expect(empresa.motivo).toContain('CNPJ');
    const outro = lerCredilink(respostaCredilink(clBase), { cpf: '99988877766' });
    expect(outro).toMatchObject({ encontrado: false, motivo: 'a Credilink devolveu outro CPF' });
  });

  it('resposta vazia ou estranha não quebra', () => {
    expect(lerCredilink(undefined, { cpf: CPF }).encontrado).toBe(false);
    expect(lerCredilink({ credilink_webservice: 'x' }, { cpf: CPF }).encontrado).toBe(false);
    expect(
      lerCredilink(respostaCredilink({ consulta_ccf619: 'x', parentes: { telefone: 'x' } }), {
        cpf: CPF,
      }).encontrado,
    ).toBe(false);
  });
});

describe('consolidar', () => {
  const dd = lerDirectData(respostaDD(ddBase));
  const cl = lerCredilink(respostaCredilink(clBase), { cpf: CPF });

  it('número achado nas duas fontes fica "confirmado" e vai primeiro', () => {
    const c = consolidar([dd, cl], HOJE);
    expect(c.telefones[0]).toMatchObject({
      numero: '82999990001',
      confirmado: true,
      fontes: ['directdata', 'credilink'],
      whatsapp: true,
      estrelas: 5,
    });
  });

  it('ordem: do credor antes de parente; nota 1★ cai pro fim dos do credor', () => {
    const c = consolidar([dd, cl], HOJE);
    expect(c.telefones.map((t) => t.numero)).toEqual([
      '82999990001', // confirmado + WhatsApp + 5★
      '82988880002', // celular
      '8233330003', // fixo
      '82977770004', // celular, mas 1★
      '82966660005', // parente
    ]);
  });

  it('e-mails sem repetir, o confirmado primeiro', () => {
    const c = consolidar([dd, cl], HOJE);
    expect(c.emails).toEqual([
      { email: 'fulana@exemplo.com', fontes: ['directdata', 'credilink'] },
      { email: 'outra@exemplo.com', fontes: ['credilink'] },
    ]);
  });

  it('óbito: uma fonte dizendo "sim" basta', () => {
    const falecido = lerDirectData(
      respostaDD({ ...ddBase, situacaoCadastral: 'Titular Falecido' }),
    );
    expect(consolidar([falecido, cl], HOJE).obito).toBe('sim');
    expect(consolidar([dd, cl], HOJE).obito).toBe('nao'); // a Direct Data verificou
    expect(consolidar([cl], HOJE).obito).toBe('nao_verificado'); // só a Credilink, sem óbito no contrato
  });

  it('idade e prioridade 60+', () => {
    const c = consolidar([dd], HOJE);
    expect(c).toMatchObject({ idade: 62, idoso: true, dataNascimento: '1964-11-30' });
  });

  it('com contato / sem contato', () => {
    expect(consolidar([dd], HOJE).comContato).toBe(true);
    const vazio: ResultadoFonte = { ...dd, encontrado: false };
    expect(consolidar([vazio], HOJE).comContato).toBe(false);
    const soParente: ResultadoFonte = {
      ...cl,
      telefones: cl.telefones.filter((t) => !t.doCredor),
      emails: [],
    };
    expect(consolidar([soParente], HOJE).comContato).toBe(false);
  });

  it('fonte que não achou não entra no contato, mas conta como consultada', () => {
    const vazio: ResultadoFonte = { ...cl, encontrado: false };
    const c = consolidar([dd, vazio], HOJE);
    expect(c.fontes).toEqual(['directdata', 'credilink']);
    expect(c.telefones.every((t) => t.fontes.length === 1)).toBe(true);
  });
});

describe('precisaOutraFonte', () => {
  const regra = { valorAltoEmail: 200_000 };
  const dd = lerDirectData(respostaDD(ddBase));

  it('tem celular com WhatsApp e e-mail: não precisa', () => {
    expect(precisaOutraFonte(consolidar([dd], HOJE), 500_000, regra).precisa).toBe(false);
  });

  it('sem WhatsApp: precisa', () => {
    const semZap = lerDirectData(
      respostaDD({
        ...ddBase,
        telefones: ddBase.telefones.map((t) => ({ ...t, whatsApp: false })),
      }),
    );
    expect(precisaOutraFonte(consolidar([semZap], HOJE), 10_000, regra)).toEqual({
      precisa: true,
      motivo: 'nenhum celular do credor com WhatsApp',
    });
  });

  it('valor alto sem e-mail: precisa; valor baixo sem e-mail: não', () => {
    const semEmail = lerDirectData(respostaDD({ ...ddBase, emails: [] }));
    const c = consolidar([semEmail], HOJE);
    expect(precisaOutraFonte(c, 300_000, regra).precisa).toBe(true);
    expect(precisaOutraFonte(c, 50_000, regra).precisa).toBe(false);
  });

  it('falecido: precisa (contato dos herdeiros)', () => {
    const falecido = lerDirectData(respostaDD({ ...ddBase, obito: true }));
    expect(precisaOutraFonte(consolidar([falecido], HOJE), 10_000, regra).precisa).toBe(true);
  });
});

describe('endereço da Direct Data', () => {
  const resposta = (enderecos?: unknown) => ({
    metaDados: { resultado: 'Sucesso' },
    retorno: { cpf: '52998224725', nome: 'Pessoa de Teste', enderecos },
  });
  it('vira uma linha, sem repetir, e chega no contato consolidado', () => {
    const e = {
      logradouro: 'Rua de Teste',
      numero: '10',
      bairro: 'Centro',
      cidade: 'Maceió',
      uf: 'AL',
      cep: '57000000',
    };
    const lido = lerDirectData(resposta([e, e, {}]));
    expect(consolidar([lido], '2026-12-21').enderecos).toEqual([
      'Rua de Teste, 10 - Centro, Maceió/AL - CEP 57000-000',
    ]);
  });
  it('sem endereço, lista vazia', () => {
    expect(lerDirectData(resposta()).enderecos).toEqual([]);
  });
});
