import { describe, expect, it } from 'vitest';
import {
  casarEnteDoBanco,
  dadosDoBanco,
  escolherProcesso,
  valorComCentavos,
  type LeadDoBanco,
  type ProcessoDoBanco,
} from './dados-do-banco';
import type { EnteOpcao } from '@/lib/ia/resolver';

// Tudo inventado (o repositório é público): credor, CPF e números de processo.
const ENTES: EnteOpcao[] = [
  { id: 'inss', nome: 'INSS - Instituto Nacional do Seguro Social', esfera: 'federal' },
  { id: 'uniao', nome: 'União', esfera: 'federal' },
  { id: 'ufal', nome: 'Universidade Federal de Alagoas (UFAL)', esfera: 'federal' },
  { id: 'ufpe', nome: 'Universidade Federal de Pernambuco (UFPE)', esfera: 'federal' },
  { id: 'al', nome: 'Estado de Alagoas', esfera: 'estadual' },
  { id: 'dpe-al', nome: 'Defensoria Pública do Estado de Alagoas (DPE-AL)', esfera: 'estadual' },
  { id: 'mcz', nome: 'Município de Cidade Exemplo', esfera: 'municipal' },
];

const CNJ_FEDERAL = '12345678920244058000'; // 1234567-89.2024.4.05.8000 (TRF5)
const CNJ_ESTADUAL = '76543210120238020001'; // 7654321-01.2023.8.02.0001 (TJAL)

const LEAD: LeadDoBanco = {
  cpf_cnpj: '12345678901',
  numero_processo: CNJ_FEDERAL,
  valor_processo: null,
  ente_devedor: null,
};

const processo = (p: Partial<ProcessoDoBanco> = {}): ProcessoDoBanco => ({
  numero_processo: CNJ_FEDERAL,
  tribunal: 'TRF5',
  esfera: 'Federal',
  ente_devedor_nome: 'INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS',
  natureza_credito: 'Alimentar',
  tipo_requisicao: 'Precatório',
  valor_face: 427123.45,
  autuacao_data: '2019-05-14',
  vencimento_ano: 2027,
  cedente_cpf_provavel: null,
  ...p,
});

const dados = (p: ProcessoDoBanco | null, lead: Partial<LeadDoBanco> = {}, podeMunicipal = false) =>
  dadosDoBanco({ lead: { ...LEAD, ...lead }, processo: p, entes: ENTES, podeMunicipal });

describe('casarEnteDoBanco', () => {
  it('INSS do Banco casa com o cadastro, mesmo com as palavras em outra ordem', () => {
    expect(casarEnteDoBanco('INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS', ENTES)?.id).toBe('inss');
  });

  it("'ESTADO DE ALAGOAS' casa com o Estado, não com a Defensoria", () => {
    expect(casarEnteDoBanco('ESTADO DE ALAGOAS', ENTES)?.id).toBe('al');
  });

  it("'UNIÃO FEDERAL' casa com a União", () => {
    expect(casarEnteDoBanco('UNIÃO FEDERAL', ENTES)?.id).toBe('uniao');
  });

  it('nome que bate com dois cadastros fica vazio', () => {
    expect(casarEnteDoBanco('UNIVERSIDADE FEDERAL', ENTES)).toBeNull();
  });

  it('nome desconhecido ou vazio fica vazio', () => {
    expect(casarEnteDoBanco('ESTADO DE EXEMPLO DO NORTE', ENTES)).toBeNull();
    expect(casarEnteDoBanco('', ENTES)).toBeNull();
    expect(casarEnteDoBanco(null, ENTES)).toBeNull();
  });
});

describe('escolherProcesso', () => {
  const a = { numero_processo: CNJ_ESTADUAL };
  const b = { numero_processo: CNJ_FEDERAL };

  it('fica com o que tem o número do CRM (com ou sem máscara)', () => {
    expect(escolherProcesso([a, b], '1234567-89.2024.4.05.8000')).toBe(b);
  });

  it('sem número igual, o primeiro', () => {
    expect(escolherProcesso([a, b], null)).toBe(a);
    expect(escolherProcesso([a, b], '00000000000000000000')).toBe(a);
  });

  it('sem processo, null', () => {
    expect(escolherProcesso([], CNJ_FEDERAL)).toBeNull();
    expect(escolherProcesso(null, CNJ_FEDERAL)).toBeNull();
  });
});

describe('dadosDoBanco', () => {
  it('traz número, tipo, natureza, esfera, tribunal, devedor, autuação, LOA e valor', () => {
    expect(dados(processo())).toEqual({
      passo1: {
        numero_processo: '1234567-89.2024.4.05.8000',
        tipo: 'precatorio',
        natureza: 'alimentar',
        esfera: 'federal',
        ente_devedor_id: 'inss',
        tribunal: 'TRF5 - Tribunal Regional Federal 5ª Região (AL, CE, PB, PE, RN, SE)',
        data_autuacao: '2019-05-14',
        loa: '2027',
      },
      valorParaComparar: '427.123,45',
      veioDoBanco: true,
    });
  });

  it('RPV e natureza comum', () => {
    const r = dados(processo({ tipo_requisicao: 'RPV', natureza_credito: 'Comum' }));
    expect(r.passo1.tipo).toBe('rpv');
    expect(r.passo1.natureza).toBe('comum');
  });

  it('estadual: Estado de Alagoas e TJAL', () => {
    const r = dados(
      processo({
        numero_processo: CNJ_ESTADUAL,
        tribunal: 'TJAL',
        esfera: 'Estadual',
        ente_devedor_nome: 'ESTADO DE ALAGOAS',
      }),
    );
    expect(r.passo1).toMatchObject({
      numero_processo: '7654321-01.2023.8.02.0001',
      esfera: 'estadual',
      ente_devedor_id: 'al',
      tribunal: 'TJAL - Tribunal de Justiça de Alagoas',
    });
  });

  it('devedor ambíguo fica vazio, mas a esfera do Banco entra', () => {
    const r = dados(processo({ ente_devedor_nome: 'UNIVERSIDADE FEDERAL' }));
    expect(r.passo1.ente_devedor_id).toBeUndefined();
    expect(r.passo1.esfera).toBe('federal');
  });

  it('devedor casado com esfera diferente da do Banco não entra', () => {
    const r = dados(
      processo({ esfera: 'Estadual', ente_devedor_nome: 'UNIÃO FEDERAL', tribunal: 'TJAL' }),
    );
    expect(r.passo1.ente_devedor_id).toBeUndefined();
    expect(r.passo1.esfera).toBe('estadual');
  });

  it('sem sigla no Banco, o tribunal sai do número CNJ', () => {
    const r = dados(processo({ tribunal: null }));
    expect(r.passo1.tribunal).toBe(
      'TRF5 - Tribunal Regional Federal 5ª Região (AL, CE, PB, PE, RN, SE)',
    );
  });

  it('sem esfera (nem devedor casado), não preenche tribunal', () => {
    const r = dados(processo({ esfera: null, ente_devedor_nome: null }));
    expect(r.passo1.esfera).toBeUndefined();
    expect(r.passo1.tribunal).toBeUndefined();
    expect(r.passo1.numero_processo).toBe('1234567-89.2024.4.05.8000');
  });

  it('LOA fora de 2020 a 2050 é ignorada', () => {
    expect(dados(processo({ vencimento_ano: 2019 })).passo1.loa).toBeUndefined();
    expect(dados(processo({ vencimento_ano: 2051 })).passo1.loa).toBeUndefined();
    expect(dados(processo({ vencimento_ano: null })).passo1.loa).toBeUndefined();
  });

  it('valor sempre com centavos, mesmo redondo ou vindo como texto', () => {
    expect(dados(processo({ valor_face: 1500000 })).valorParaComparar).toBe('1.500.000,00');
    expect(dados(processo({ valor_face: '98412.5' })).valorParaComparar).toBe('98.412,50');
  });

  it('o total nunca vira o principal: a conta corrigiria duas vezes', () => {
    const r = dados(processo({ valor_face: 388129.82 }), { valor_processo: 388129.82 });
    expect(JSON.stringify(r)).not.toContain('valor_principal');
    expect(r.valorParaComparar).toEqual('388.129,82');
  });

  it('sem valor de face, usa o valor do CRM; sem nenhum, não mostra', () => {
    expect(
      dados(processo({ valor_face: null }), { valor_processo: 231480.17 }).valorParaComparar,
    ).toEqual('231.480,17');
    expect(dados(processo({ valor_face: null })).valorParaComparar).toBeNull();
  });

  it('municipal sem permissão: não preenche esfera, tribunal nem devedor', () => {
    const r = dados(processo({ esfera: null, ente_devedor_nome: 'MUNICIPIO DE CIDADE EXEMPLO' }));
    expect(r.passo1.esfera).toBeUndefined();
    expect(r.passo1.ente_devedor_id).toBeUndefined();
    expect(r.passo1.tribunal).toBeUndefined();
  });

  it('municipal com permissão: preenche esfera e devedor', () => {
    const r = dados(
      processo({ esfera: null, ente_devedor_nome: 'MUNICIPIO DE CIDADE EXEMPLO' }),
      {},
      true,
    );
    expect(r.passo1.esfera).toBe('municipal');
    expect(r.passo1.ente_devedor_id).toBe('mcz');
  });

  it('CPF provável do Banco só entra se o CRM não tem CPF', () => {
    const p = processo({ cedente_cpf_provavel: '98765432100' });
    expect(dados(p).passo1.cedente_cpf).toBeUndefined();
    expect(dados(p, { cpf_cnpj: null }).passo1.cedente_cpf).toBe('987.654.321-00');
  });

  it('credor sem processo no Banco usa só o que está no CRM', () => {
    const r = dados(null, {
      numero_processo: '1234567-89.2024.4.05.8000',
      valor_processo: 231480.17,
      ente_devedor: 'INSS - Instituto Nacional do Seguro Social',
    });
    expect(r).toEqual({
      passo1: {
        numero_processo: '1234567-89.2024.4.05.8000',
        esfera: 'federal',
        ente_devedor_id: 'inss',
        tribunal: 'TRF5 - Tribunal Regional Federal 5ª Região (AL, CE, PB, PE, RN, SE)',
      },
      valorParaComparar: '231.480,17',
      veioDoBanco: false,
    });
  });

  it('número que não é CNJ não entra', () => {
    const r = dados(null, { numero_processo: '123', ente_devedor: null });
    expect(r.passo1.numero_processo).toBeUndefined();
  });
});

describe('valorComCentavos', () => {
  it('formata em reais com duas casas', () => {
    expect(valorComCentavos(427123.45)).toBe('427.123,45');
    expect(valorComCentavos(0.5)).toBe('0,50');
  });
});
