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
    expect(tiraComProva(l({}), LIDO)).toBe(true);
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
      { motivo: 'municipio' as const, trecho: 'Município de Exemplo' },
    ],
  ])('segue pra leitura completa: %s', (_, mudanca) => {
    expect(tiraComProva(l(mudanca), LIDO)).toBe(false);
  });

  it('tira município quando é ele quem deve', () => {
    const m = l({ motivo: 'municipio', trecho: 'Município de Exemplo', esfera: 'municipal' });
    expect(tiraComProva(m, LIDO)).toBe(true);
    expect(comoResultado(m)).toMatchObject({ decisao: 'DESCARTAR', fase: 'Dívida de município' });
  });
});
