import { describe, expect, it } from 'vitest';
import { acimaDaMeta, avisoDaMeta, dividirIgual, META_DIARIA, previa } from './distribuir';

describe('dividirIgual', () => {
  it('rodízio: cada pessoa recebe um por vez, na ordem dos processos', () => {
    expect(dividirIgual(['p1', 'p2', 'p3', 'p4', 'p5'], ['a', 'b'])).toEqual([
      'a',
      'b',
      'a',
      'b',
      'a',
    ]);
  });

  it('uma pessoa só recebe tudo; ninguém escolhido devolve vazio', () => {
    expect(dividirIgual(['p1', 'p2'], ['a'])).toEqual(['a', 'a']);
    expect(dividirIgual(['p1'], [])).toEqual([]);
  });
});

describe('previa', () => {
  it('conta quanto cada um recebe, inclusive quem fica com zero', () => {
    const donos = dividirIgual(['p1', 'p2', 'p3'], ['a', 'b', 'c', 'd']);
    expect(previa(donos, ['a', 'b', 'c', 'd'])).toEqual([
      { dono: 'a', recebe: 1 },
      { dono: 'b', recebe: 1 },
      { dono: 'c', recebe: 1 },
      { dono: 'd', recebe: 0 },
    ]);
  });
});

describe('acimaDaMeta', () => {
  it('soma o que a pessoa já tem no dia e avisa quem passa da meta', () => {
    expect(META_DIARIA).toBe(16);
    expect(
      acimaDaMeta(
        [
          { dono: 'a', recebe: 10 },
          { dono: 'b', recebe: 10 },
        ],
        { a: 7, b: 6 },
      ),
    ).toEqual([{ dono: 'a', total: 17 }]);
  });
});

describe('avisoDaMeta', () => {
  it('diz quanto falta pra primeira pasta, ou quantas enchem', () => {
    expect(avisoDaMeta(0)).toMatchObject({ falta: true });
    expect(avisoDaMeta(3).texto).toBe('Faltam 13 para encher a pasta de uma pessoa (16 por dia).');
    expect(avisoDaMeta(15).texto).toMatch(/^Falta 1 para/);
    expect(avisoDaMeta(16)).toEqual({ falta: false, texto: 'Dá para uma pessoa com 16 cada.' });
    expect(avisoDaMeta(40).texto).toBe('Dá para 2 pessoas com 16 cada, e sobram 8.');
  });
});
