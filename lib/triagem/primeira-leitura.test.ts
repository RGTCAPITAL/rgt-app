import { describe, expect, it } from 'vitest';
import { comoResultado, tiraComProva, type PrimeiraLeitura } from './primeira-leitura';

const LIDO =
  'O valor do precatório foi transferido para a conta da credora em 02/12/2026. Executado: Município de Exemplo. Expeça-se precatório.';
const l = (o: Partial<PrimeiraLeitura>): PrimeiraLeitura => ({
  historia: '',
  motivo: 'pago',
  vale_para_o_credito_inteiro: true,
  varios_credores: false,
  trecho: 'foi transferido para a conta da credora',
  data: '2026-12-02',
  credor: 'Pessoa de Teste',
  devedor: 'Estado de Teste',
  esfera: 'estadual',
  frase: 'O dinheiro já foi pago.',
  ...o,
});

describe('tiraComProva: a IA barata só tira com prova', () => {
  it('tira com trecho que existe e fala do motivo', () => {
    expect(tiraComProva(l({ esfera: 'municipal' }), LIDO)).toBe(true);
  });

  it.each([
    ['INSS', 'federal'],
    ['Estado de Alagoas', 'estadual'],
    ['não identificado', 'indefinida'],
  ] as const)('"já pago" de quem a RGT compra vai pra IA forte: %s', (devedor, esfera) => {
    expect(tiraComProva(l({ devedor, esfera }), LIDO)).toBe(false);
  });

  it('"já pago" de outro estado sai aqui mesmo', () => {
    expect(tiraComProva(l({ devedor: 'Estado da Bahia', esfera: 'estadual' }), LIDO)).toBe(true);
  });

  it.each([
    ['sem motivo', { motivo: 'nenhum' as const }],
    ['só uma parte do crédito', { vale_para_o_credito_inteiro: false }],
    ['um de vários credores recebeu', { varios_credores: true }],
    ['trecho inventado', { trecho: 'foi transferido para o credor ontem' }],
    ['trecho de outro assunto', { trecho: 'Expeça-se precatório' }],
    ['sem trecho', { trecho: '' }],
    [
      'município citado, mas quem deve é o estado',
      {
        motivo: 'municipio' as const,
        trecho: 'Município de Exemplo',
        esfera: 'estadual' as const,
      },
    ],
  ])('segue pra leitura completa: %s', (_, mudanca) => {
    expect(tiraComProva(l({ esfera: 'municipal', ...mudanca }), LIDO)).toBe(false);
  });

  it('tira município quando é ele quem deve', () => {
    const m = l({ motivo: 'municipio', trecho: 'Município de Exemplo', esfera: 'municipal' });
    expect(tiraComProva(m, LIDO)).toBe(true);
    expect(comoResultado(m)).toMatchObject({ decisao: 'DESCARTAR', fase: 'Dívida de município' });
  });
});

describe('outro estado: dívida estadual só de Alagoas serve (Renato, 17/12/2026)', () => {
  // Nomes fictícios: o repo é público.
  const TEXTO =
    'TRIBUNAL DE JUSTIÇA DO ESTADO DA BAHIA. Executado: Estado da Bahia. Exequente: Pessoa de Teste. Expeça-se precatório. ' +
    'TRIBUNAL DE JUSTIÇA DO ESTADO DE SÃO PAULO. Réu: INSS. Executado: Estado de Alagoas.';
  const estado = (o: Partial<PrimeiraLeitura>) =>
    l({
      motivo: 'outro_estado',
      trecho: 'Executado: Estado da Bahia',
      devedor: 'Estado da Bahia',
      esfera: 'estadual',
      frase: 'Quem deve é o Estado da Bahia; a RGT só compra dívida estadual de Alagoas.',
      ...o,
    });

  it('tira quando o devedor escrito é outro estado', () => {
    expect(tiraComProva(estado({}), TEXTO)).toBe(true);
    expect(comoResultado(estado({}))).toMatchObject({
      decisao: 'DESCARTAR',
      fase: 'Dívida de outro estado (só Alagoas serve)',
    });
  });

  it('vale mesmo com vários credores: quem deve é o mesmo', () => {
    expect(tiraComProva(estado({ varios_credores: true }), TEXTO)).toBe(true);
  });

  it.each([
    [
      'o devedor é Alagoas',
      { devedor: 'Estado de Alagoas', trecho: 'Executado: Estado de Alagoas' },
    ],
    ['a IA diz que não é estadual', { esfera: 'federal' as const }],
    [
      'o trecho fala do tribunal, não de quem deve',
      { trecho: 'TRIBUNAL DE JUSTIÇA DO ESTADO DE SÃO PAULO', devedor: 'Estado de São Paulo' },
    ],
    ['o devedor é o INSS', { trecho: 'Réu: INSS', devedor: 'INSS' }],
    ['o trecho não diz o estado', { trecho: 'Expeça-se precatório' }],
    ['trecho inventado', { trecho: 'Executado: Estado do Ceará', devedor: 'Estado do Ceará' }],
  ])('segue pra leitura completa: %s', (_, mudanca) => {
    expect(tiraComProva(estado(mudanca), TEXTO)).toBe(false);
  });
});
