import { describe, expect, it } from 'vitest';

import { camposDoEndereco, dadosParaCadastro } from './dados-para-cadastro';
import { lerDirectData } from './directdata';
import type { BuscaGravada } from './telefone-para-ligar';

const CREDOR = { nome: 'MARIA INVENTADA DE SOUZA', cpf: '529.982.247-25' };
const RUA = 'R DAS FLORES, 10 - CENTRO, MACEIO/AL - CEP 57000-000';
const AVENIDA = 'AV BRASIL, 200, AP 3 - PINA, RECIFE/PE - CEP 51000-000';

const busca = (resultado: object = {}, o: object = {}) =>
  ({
    busca_por: 'cpf',
    encontrado: true,
    ...o,
    resultado: {
      cpf: '52998224725',
      obito: 'nao',
      dataNascimento: '1950-03-12',
      enderecos: [RUA, AVENIDA],
      nomes: { directdata: 'MARIA INVENTADA DE SOUSA' },
      ...resultado,
    },
  }) as unknown as BuscaGravada;

describe('camposDoEndereco', () => {
  const vazio = {
    cep: '',
    logradouro: '',
    numero: '',
    complemento: '',
    bairro: '',
    cidade: '',
    uf: '',
  };
  it.each([
    [
      RUA,
      {
        cep: '57000-000',
        logradouro: 'R DAS FLORES',
        numero: '10',
        bairro: 'CENTRO',
        cidade: 'MACEIO',
        uf: 'AL',
      },
    ],
    [
      AVENIDA,
      {
        cep: '51000-000',
        logradouro: 'AV BRASIL',
        numero: '200',
        complemento: 'AP 3',
        bairro: 'PINA',
        cidade: 'RECIFE',
        uf: 'PE',
      },
    ],
    [
      'AV DO SOL, SN, BL 10 AP 201 - JATIUCA, MACEIO/AL - CEP 57000-001',
      {
        cep: '57000-001',
        logradouro: 'AV DO SOL',
        numero: 'SN',
        complemento: 'BL 10 AP 201',
        bairro: 'JATIUCA',
        cidade: 'MACEIO',
        uf: 'AL',
      },
    ],
    [
      'R A - LADO PAR, 10B, CASA, FUNDOS - CENTRO, MACEIO/AL',
      {
        logradouro: 'R A - LADO PAR',
        numero: '10B',
        complemento: 'CASA, FUNDOS',
        bairro: 'CENTRO',
        cidade: 'MACEIO',
        uf: 'AL',
      },
    ],
    // Sem número: o que vem depois da rua é complemento, não número.
    [
      'SITIO BOA VISTA, ZONA RURAL - MACEIO/AL',
      { logradouro: 'SITIO BOA VISTA', complemento: 'ZONA RURAL', cidade: 'MACEIO', uf: 'AL' },
    ],
  ])('%s', (linha, campos) => {
    expect(camposDoEndereco(linha)).toEqual({ ...vazio, ...campos });
  });
  it('sem rua, sem cidade ou com UF que não existe: não oferece', () => {
    expect(camposDoEndereco('CENTRO, MACEIO/AL - CEP 57000-000')).toBeNull();
    expect(camposDoEndereco('R DAS FLORES, 10')).toBeNull();
    expect(camposDoEndereco('R DAS FLORES, 10 - CENTRO, MACEIO/XX')).toBeNull();
  });
  it('lê de volta o que a Direct Data grava', () => {
    const r = lerDirectData({
      metaDados: { resultado: 'Sucesso' },
      retorno: {
        cpf: '52998224725',
        nome: 'MARIA INVENTADA DE SOUZA',
        enderecos: [
          {
            logradouro: 'R DAS FLORES',
            numero: 10,
            complemento: 'AP 2',
            bairro: 'CENTRO',
            cidade: 'MACEIO',
            uf: 'AL',
            cep: '57000000',
          },
        ],
      },
    });
    expect(camposDoEndereco(r.enderecos![0])).toEqual({
      cep: '57000-000',
      logradouro: 'R DAS FLORES',
      numero: '10',
      complemento: 'AP 2',
      bairro: 'CENTRO',
      cidade: 'MACEIO',
      uf: 'AL',
    });
  });
});

describe('dadosParaCadastro', () => {
  const nada = { nascimento: null, enderecos: [] };

  it('busca pelo CPF do credor: nascimento e endereços', () => {
    const r = dadosParaCadastro([busca()], CREDOR);
    expect(r.nascimento).toBe('1950-03-12');
    expect(r.enderecos.map((e) => e.texto)).toEqual([RUA, AVENIDA]);
  });
  it('junta as buscas: a mais nova vale, e o que falta nela vem da anterior', () => {
    const nova = busca({ dataNascimento: '1950-03-13', enderecos: undefined });
    const r = dadosParaCadastro([nova, busca()], CREDOR);
    expect(r.nascimento).toBe('1950-03-13');
    expect(r.enderecos).toHaveLength(2);
  });
  it.each([
    ['achado só pelo nome', busca({}, { busca_por: 'nome' }), CREDOR],
    ['não achou ninguém', busca({}, { encontrado: false }), CREDOR],
    ['CPF de outra pessoa', busca({ cpf: '11144477735' }), CREDOR],
    ['busca sem CPF', busca({ cpf: null }), { ...CREDOR, cpf: '' }],
    ['o CPF é de outro nome', busca({ nomes: { directdata: 'JOSE INVENTADO LIMA' } }), CREDOR],
    ['a fonte não disse o nome', busca({ nomes: undefined }), CREDOR],
    ['credor falecido', busca({ obito: 'sim' }), CREDOR],
  ])('%s: não traz nada', (_, b, credor) => {
    expect(dadosParaCadastro([b], credor)).toEqual(nada);
  });
  it('a busca mais nova diz que faleceu: a antiga também não vale', () => {
    expect(dadosParaCadastro([busca({ obito: 'sim' }), busca()], CREDOR)).toEqual(nada);
  });
  it('endereço que não dá para separar em campos fica de fora', () => {
    const r = dadosParaCadastro([busca({ enderecos: ['CENTRO, MACEIO/AL', RUA] })], CREDOR);
    expect(r.enderecos.map((e) => e.texto)).toEqual([RUA]);
  });
});
