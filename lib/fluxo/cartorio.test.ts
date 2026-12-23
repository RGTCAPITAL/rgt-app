import { describe, expect, it } from 'vitest';
import { cartorioNoPassado, erroDataCartorio, instanteCartorio, minimoDoCampo } from './cartorio';

// "Agora" fixo: 23/12/2026 às 14:00 em Brasília (17:00 UTC).
const AGORA = Date.parse('2026-12-23T17:00:00Z');

describe('instanteCartorio', () => {
  it('lê o campo no horário de Brasília', () => {
    expect(instanteCartorio('2026-12-23T10:00')?.toISOString()).toBe('2026-12-23T13:00:00.000Z');
  });

  it('23:30 em Brasília é 02:30 UTC do dia seguinte', () => {
    expect(instanteCartorio('2026-12-23T23:30')?.toISOString()).toBe('2026-12-24T02:30:00.000Z');
  });

  it('formato errado não vira data', () => {
    expect(instanteCartorio('')).toBeNull();
    expect(instanteCartorio('23/12/2026 10:00')).toBeNull();
    expect(instanteCartorio('2026-12-23')).toBeNull();
    expect(instanteCartorio('2026-12-23T10:00:00')).toBeNull();
  });

  it('dia ou hora que não existem não viram data', () => {
    expect(instanteCartorio('2026-02-30T10:00')).toBeNull();
    expect(instanteCartorio('2026-12-23T24:00')).toBeNull();
    expect(instanteCartorio('2026-13-01T10:00')).toBeNull();
  });
});

describe('cartorioNoPassado', () => {
  it('hora de hoje que já passou', () => {
    expect(cartorioNoPassado('2026-12-23T10:00', AGORA)).toBe(true);
  });

  it('hoje, mais tarde', () => {
    expect(cartorioNoPassado('2026-12-23T16:00', AGORA)).toBe(false);
  });

  it('amanhã', () => {
    expect(cartorioNoPassado('2026-12-24T09:00', AGORA)).toBe(false);
  });

  it('ontem (o caso do teste: 21/12 marcado no dia 22)', () => {
    expect(cartorioNoPassado('2026-12-22T10:00', AGORA)).toBe(true);
    expect(cartorioNoPassado('2026-12-21T10:00', Date.parse('2026-12-22T21:00:00Z'))).toBe(true);
  });

  it('usa o fuso de Brasília, não o UTC', () => {
    // 23:30 de hoje em Brasília já é amanhã em UTC: às 23:00 de Brasília
    // (02:00 UTC do dia 24) ainda não passou.
    const as23h = Date.parse('2026-12-24T02:00:00Z');
    expect(cartorioNoPassado('2026-12-23T23:30', as23h)).toBe(false);
    expect(cartorioNoPassado('2026-12-23T22:30', as23h)).toBe(true);
  });

  it('texto inválido não é "no passado" (o servidor recusa por outro motivo)', () => {
    expect(cartorioNoPassado('', AGORA)).toBe(false);
    expect(cartorioNoPassado('ontem', AGORA)).toBe(false);
  });
});

describe('erroDataCartorio', () => {
  const HORA = 'Essa hora já passou. Escolha uma hora mais tarde.';
  const DIA = 'Escolha uma data a partir de hoje.';

  it('dia que passou fala da data; hora que passou hoje fala da hora', () => {
    expect(erroDataCartorio('2026-12-20T10:00', AGORA)).toBe(DIA);
    expect(erroDataCartorio('2026-12-23T09:00', AGORA)).toBe(HORA);
  });

  it('data e hora que ainda vêm, ou texto inválido: sem erro daqui', () => {
    expect(erroDataCartorio('2026-12-23T16:00', AGORA)).toBeNull();
    expect(erroDataCartorio('2026-12-28T10:00', AGORA)).toBeNull();
    expect(erroDataCartorio('', AGORA)).toBeNull();
  });

  it('"hoje" é o dia de Brasília, mesmo quando em UTC já é amanhã', () => {
    const as23h = Date.parse('2026-12-24T02:00:00Z'); // 23h do dia 23 em Brasília
    expect(erroDataCartorio('2026-12-23T22:00', as23h)).toBe(HORA);
    expect(erroDataCartorio('2026-12-22T22:00', as23h)).toBe(DIA);
  });
});

describe('minimoDoCampo', () => {
  it('meia-noite do dia', () => {
    expect(minimoDoCampo('2026-12-23')).toBe('2026-12-23T00:00');
  });
});
