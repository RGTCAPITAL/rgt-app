// Dados todos fictícios (repo público): nomes, CPFs e telefones inventados.
import { describe, expect, it } from 'vitest';

import { consolidar, precisaOutraFonte } from './consolidar';
import { lerCredilink } from './credilink';
import { lerDirectData } from './directdata';
import {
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
    expect(r.encontrado).toBe(true);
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

function respostaCredilink(corpo: Record<string, unknown>, code = '200') {
  return {
    service: 'completo',
    code,
    code_message: 'Consulta realizada com sucesso',
    credilink_webservice: corpo,
  };
}

const clBase = {
  nome_completo: 'FULANA DE TAL',
  cpf: CPF,
  data_nascimento: '30/11/1964',
  consulta_telefone_proprietario: {
    telefone: [
      {
        telefone: '82999990001',
        whatsapp: 'S',
        statustelefone: '5',
        operadora: 'TIM',
        cpfcnpj: CPF,
      },
      {
        telefone: '82977770004',
        whatsapp: 'N',
        statustelefone: '1',
        operadora: 'VIVO',
        cpfcnpj: CPF,
      },
    ],
  },
  parentes: {
    telefone: {
      nome: 'CICLANO DE TAL',
      grau_parentesco: 'IRMAO',
      telefone: '82966660005',
      statustelefone: '4',
      cpfcnpj: '99988877766',
    },
  },
  outros_contatos: { telefone: [{ telefone: '', numero: '' }] },
  consulta_emails_proprietario: { emails: 'fulana@exemplo.com; outra@exemplo.com' },
  obito: { registro: [] },
};

describe('Credilink', () => {
  it('lê estrelas, WhatsApp e separa telefone de parente', () => {
    const r = lerCredilink(respostaCredilink(clBase), { cpf: CPF });
    expect(r.encontrado).toBe(true);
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
        estrelas: 4,
        doCredor: false,
        deQuem: 'IRMAO',
      }),
    ]);
    expect(r.emails).toEqual(['fulana@exemplo.com', 'outra@exemplo.com']);
    expect(r.parentes).toEqual([
      { nome: 'CICLANO DE TAL', grau: 'IRMAO', obito: 'nao_verificado' },
    ]);
  });

  it('sem produto de óbito no contrato: "não verificado", nunca "vivo"', () => {
    expect(lerCredilink(respostaCredilink(clBase), { cpf: CPF }).obito).toBe('nao_verificado');
    expect(lerCredilink(respostaCredilink(clBase), { cpf: CPF, obitoContratado: true }).obito).toBe(
      'nao',
    );
  });

  it('registro de óbito do próprio CPF vale; de outro CPF não', () => {
    const com = (nu_cpf: string) =>
      lerCredilink(
        respostaCredilink({ ...clBase, obito: { registro: [{ dt_obito: '10/05/2025', nu_cpf }] } }),
        {
          cpf: CPF,
        },
      );
    expect(com(CPF)).toMatchObject({ obito: 'sim', obitoData: '2025-05-10' });
    expect(com('99988877766').obito).toBe('nao_verificado');
  });

  it('erro da Credilink: não encontrado', () => {
    const r = lerCredilink({ code: '400', code_message: 'CL-399' }, { cpf: CPF });
    expect(r).toMatchObject({ encontrado: false, telefones: [] });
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
