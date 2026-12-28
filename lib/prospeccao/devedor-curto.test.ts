import { describe, expect, it } from 'vitest';
import { caixaTitulo, devedorCurto } from './devedor-curto';

describe('devedorCurto', () => {
  it.each([
    ['INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS', 'INSS'],
    ['INSS - INSTITUTO NACIONAL DO SEGURO SOCIAL', 'INSS'],
    ['INSTITUTO NACIONAL DO SEGURO SOCIAL', 'INSS'],
    ['UNIÃO FEDERAL', 'União Federal'],
    ['UNIÃO FEDERAL (AGU) - DF', 'União Federal'],
    ['ADVOCACIA GERAL DA UNIAO', 'União Federal'],
    ['ESTADO DE ALAGOAS', 'Estado de Alagoas'],
    ['ESTADO DE ALAGOAS VALOR', 'Estado de Alagoas'],
    ['ESTADO DE BAHIA VARA', 'Estado da Bahia'],
    ['ESTADO DO PARANá', 'Estado do Paraná'],
    ['ESTADO DE PARA', 'Estado do Pará'],
    ['ESTADO DE PARAIBA NUCLEO', 'Estado da Paraíba'],
    ['ESTADO DO RIO GRANDE DO NORTE', 'Estado do Rio Grande do Norte'],
    ['ESTADO DE MATO GROSSO', 'Estado de Mato Grosso'],
    ['FAZENDA PúBLICA DO ESTADO DE SãO PAULO', 'Estado de São Paulo'],
    ['FAZENDA DO ESTADO DE SÃO PAULO', 'Estado de São Paulo'],
    ['MUNICIPIO DE MACEIO', 'Município de Maceió'],
    ['MUNICIPIO DE CAMPO ALEGRE', 'Município de Campo Alegre'],
    ['EMPRESA BRASILEIRA DE CORREIOS E TELEGRAFOS', 'Correios (ECT)'],
    ['IPESP - INSTITUTO DE PREVIDÊNCIA DO ESTADO DE SÃO PAULO', 'IPESP'],
    ['DER-SP - DEPARTAMENTO DE ESTRADAS DE RODAGEM DO ESTADO DE SÃO PAULO', 'DER-SP'],
    ['UNIVERSIDADE ESTADUAL DE CAMPINAS', 'Universidade Estadual de Campinas'],
  ])('%s → %s', (entrada, esperado) => {
    expect(devedorCurto(entrada)).toBe(esperado);
  });

  it('vazio fica vazio', () => {
    expect(devedorCurto(null)).toBe('');
    expect(devedorCurto('  ')).toBe('');
  });
});

describe('caixaTitulo', () => {
  it('deixa as preposições minúsculas', () => {
    expect(caixaTitulo('JOSEFA AMARAL DE LIMA')).toBe('Josefa Amaral de Lima');
    expect(caixaTitulo('ANTÔNIO DOS SANTOS E SILVA')).toBe('Antônio dos Santos e Silva');
    expect(caixaTitulo('FUNDO ALFA III')).toBe('Fundo Alfa III');
  });
  it('mantém hífen e parênteses', () => {
    expect(caixaTitulo('maria-clara (espólio)')).toBe('Maria-Clara (Espólio)');
  });
});
