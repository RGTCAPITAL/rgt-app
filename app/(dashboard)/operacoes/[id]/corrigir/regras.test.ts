import { describe, expect, it } from 'vitest';
import {
  chavePixMuda,
  efeitosDaCorrecao,
  errosDaCorrecao,
  formularioDaOperacao,
  linhasDaCorrecao,
  type Formulario,
  type OperacaoParaCorrigir,
} from './regras';

/** CPFs inventados: os dois últimos números fecham a conta. */
const CPF = '52998224725';
const OUTRO_CPF = '111.444.777-35';
const CPF_ERRADO = '12345678900';

const base: OperacaoParaCorrigir = {
  numero_processo: '0001234-56.2020.8.02.0001',
  tipo: 'precatorio',
  esfera: 'estadual',
  natureza: 'alimentar',
  especie: 'credito_total',
  tribunal: 'TJAL - Tribunal de Justiça de Alagoas',
  ente_devedor_id: '550e8400-e29b-41d4-a716-446655440000',
  valor_total: 120_000,
  valor_principal: 100_000,
  valor_juros: 20_000,
  valor_selic: null,
  retencao_honorarios_pct: 0,
  percentual_aquisicao: 100,
  pss_ativo: false,
  pss_pct: null,
  pss_valor: null,
  previdencia_orgao: null,
  rra_ativo: false,
  rra_meses: null,
  data_base: '2024-03-15',
  atualizar_valores_ate: null,
  indice_correcao: 'selic',
  data_autuacao: null,
  data_expedicao_oficio: '2025-06-10',
  loa: 2027,
  cedente_nome: 'Credora Teste',
  cedente_cpf: CPF,
  observacoes: null,
  etapa_atual: 'precificacao',
  preco_proposto: 80_000,
  preco_aceito: null,
};
type S1 = Partial<Formulario['s1']>;
type S2 = Partial<Formulario['s2']>;

function corrigir(op: Partial<OperacaoParaCorrigir>, s1: S1 = {}, s2: S2 = {}) {
  const o = { ...base, ...op };
  const inicial = formularioDaOperacao(o);
  const form = { s1: { ...inicial.s1, ...s1 }, s2: { ...inicial.s2, ...s2 } };
  const { antes, depois } = linhasDaCorrecao(o, form);
  return {
    erros: errosDaCorrecao(inicial, form),
    efeitos: efeitosDaCorrecao(o, antes, depois),
  };
}

describe('errosDaCorrecao', () => {
  const velha = {
    cedente_cpf: CPF_ERRADO,
    indice_correcao: null,
    ente_devedor_id: null,
    valor_principal: null,
    valor_juros: null,
    retencao_honorarios_pct: 12.5,
  };

  it('operação antiga incompleta deixa consertar um campo sem exigir os outros', () => {
    expect(corrigir(velha, { cedente_nome: 'Outra Credora' }).erros).toEqual({});
    expect(corrigir(velha, { loa: '2028' }).erros).toEqual({});
  });

  it('o campo que a pessoa mudou é cobrado', () => {
    expect(Object.keys(corrigir({}, { cedente_nome: 'x', loa: '1999' }).erros)).toEqual([
      'cedente_nome',
      'loa',
    ]);
    expect(corrigir({}, { cedente_cpf: '123.456.789-00' }).erros.cedente_cpf).toMatch(/não batem/);
    expect(corrigir({}, { cedente_cpf: '' }).erros.cedente_cpf).toMatch(/11 dígitos/);
  });

  it('trocar a esfera limpa tribunal e ente, que passam a ser cobrados', () => {
    const r = corrigir({}, { esfera: 'federal', tribunal: '', ente_devedor_id: '' });
    expect(Object.keys(r.erros).sort()).toEqual(['ente_devedor_id', 'tribunal']);
  });

  it('mudou um valor: os três são cobrados, porque o total é a soma', () => {
    expect(Object.keys(corrigir(velha, {}, { valor_principal: '10,00' }).erros)).toEqual([
      'valor_juros',
    ]);
  });

  it('virou pré-precatório: o banco exige os valores', () => {
    expect(Object.keys(corrigir(velha, { tipo: 'pre_precatorio' }).erros).sort()).toEqual([
      'valor_juros',
      'valor_principal',
    ]);
    expect(corrigir({}, { tipo: 'pre_precatorio' }).erros).toEqual({});
  });

  it('ligou a previdência ou o RRA: percentual e meses são cobrados', () => {
    const r = corrigir(
      {},
      {},
      { pss_ativo: true, pss_pct: 'x', rra_ativo: true, rra_meses: '1,5' },
    );
    expect(Object.keys(r.erros).sort()).toEqual(['pss_pct', 'rra_meses']);
  });

  it('percentual ou meses em branco não viram zero sem ninguém notar', () => {
    const vazio = { pss_pct: '', rra_meses: ' ', retencao_honorarios_pct: '' };
    const op = {
      pss_ativo: true,
      pss_pct: 11,
      rra_ativo: true,
      rra_meses: 96,
      retencao_honorarios_pct: 20,
    };
    const campos = ['pss_pct', 'retencao_honorarios_pct', 'rra_meses'];
    expect(Object.keys(corrigir(op, {}, vazio).erros).sort()).toEqual(campos);
    expect(
      Object.keys(corrigir({}, {}, { ...vazio, pss_ativo: true, rra_ativo: true }).erros).sort(),
    ).toEqual(campos);
    // Zero digitado vale, desligado não cobra e o que não mudou também não.
    const zero = { pss_pct: '0', rra_meses: '0', retencao_honorarios_pct: '0' };
    expect(corrigir(op, {}, zero).erros).toEqual({});
    const desligado = { pss_ativo: false, pss_pct: '', rra_ativo: false, rra_meses: '' };
    expect(corrigir(op, {}, desligado).erros).toEqual({});
    expect(corrigir({ ...op, rra_meses: null }, { cedente_nome: 'Outra' }).erros).toEqual({});
  });

  it('a mensagem é em português e segue a ordem da página', () => {
    const r = corrigir(
      {},
      { cedente_nome: 'x', cedente_cpf: CPF_ERRADO, tipo: '', natureza: '', loa: '1999' },
    );
    expect(Object.keys(r.erros)).toEqual([
      'cedente_nome',
      'cedente_cpf',
      'tipo',
      'natureza',
      'loa',
    ]);
    expect(r.erros.tipo).toBe('Escolha uma opção da lista.');
  });
});

describe('efeitosDaCorrecao', () => {
  const nada = {
    apagaPreco: false,
    mantemPreco: false,
    vaiPara: null,
    numeroMudou: false,
    cpfMudou: false,
    certidoesSaem: false,
  };

  it('nome, índice e observação não mexem em nada', () => {
    expect(
      corrigir({}, { cedente_nome: 'Outra', indice_correcao: 'ipca' }, { observacoes: 'oi' })
        .efeitos,
    ).toEqual(nada);
  });

  it('valor errado antes do aceite: o preço cai e a operação volta', () => {
    const v = { valor_juros: '2.000,00' };
    expect(corrigir({}, {}, v).efeitos).toEqual({ ...nada, apagaPreco: true });
    for (const preco_aceito of [null, false])
      expect(corrigir({ etapa_atual: 'aceite', preco_aceito }, {}, v).efeitos).toEqual({
        ...nada,
        apagaPreco: true,
        vaiPara: 'precificacao',
      });
    expect(corrigir({ preco_proposto: null }, {}, v).efeitos).toEqual(nada);
  });

  it('valor errado depois do aceite: o preço combinado fica', () => {
    expect(
      corrigir(
        { etapa_atual: 'due_diligence_fiscal', preco_aceito: true },
        {},
        { valor_juros: '2.000,00' },
      ).efeitos,
    ).toEqual({ ...nada, mantemPreco: true });
  });

  it('número do processo na DD Fiscal volta ao jurídico; na DD Jurídica fica', () => {
    const n = { numero_processo: '0009999-56.2020.8.02.0001' };
    const depois = { preco_aceito: true };
    expect(corrigir({ ...depois, etapa_atual: 'due_diligence_fiscal' }, n).efeitos).toEqual({
      ...nada,
      numeroMudou: true,
      vaiPara: 'due_diligence_juridica',
    });
    expect(corrigir({ ...depois, etapa_atual: 'due_diligence_juridica' }, n).efeitos).toEqual({
      ...nada,
      numeroMudou: true,
    });
  });

  it('CPF: as certidões saem, menos quando o antigo não existia', () => {
    expect(corrigir({}, { cedente_cpf: OUTRO_CPF }).efeitos).toEqual({
      ...nada,
      cpfMudou: true,
      certidoesSaem: true,
    });
    expect(corrigir({ cedente_cpf: CPF_ERRADO }, { cedente_cpf: OUTRO_CPF }).efeitos).toEqual({
      ...nada,
      cpfMudou: true,
    });
  });
});

it('a chave Pix só muda quando é o CPF antigo', () => {
  expect(chavePixMuda({ pix_tipo: 'cpf', pix_chave: '529.982.247-25' }, CPF)).toBe(true);
  expect(chavePixMuda({ pix_tipo: 'cpf', pix_chave: OUTRO_CPF }, CPF)).toBe(false);
  expect(chavePixMuda({ pix_tipo: 'telefone', pix_chave: CPF }, CPF)).toBe(false);
  expect(chavePixMuda({ pix_tipo: 'cpf', pix_chave: null }, CPF)).toBe(false);
  expect(chavePixMuda(null, CPF)).toBe(false);
});
