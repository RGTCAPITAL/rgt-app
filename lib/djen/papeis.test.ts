import { describe, expect, it } from 'vitest';

import { listadoComoOutro, papelAntesDoNome, temOutroPapel } from './papeis';

const NOME = 'HELENA PRADO COUTO';

describe('temOutroPapel', () => {
  it.each([
    'REPRESENTANTE: #',
    'REPRESENTANTE(S): #',
    'REPRESENTANTE LEGAL: #',
    'REPRESENTANTE DO(A) AUTOR: #',
    'REPRESENTANTE LEGAL DO REQUERENTE : #',
    'REPRESENTANTE/NOTICIANTE DO(A) AUTOR: #',
    'CURADORA DA PARTE AUTORA: #',
    'REPRESENTADO POR SUA GENITORA #',
    'REPRESENTADO POR SUA MAE, #',
    'NESTE ATO REPRESENTADO(A) POR #',
    'ASSISTIDA POR #',
    'POR SUA GENITORA, SRA. #',
    'A CURADORA #, JA QUALIFICADA',
    'INVENTARIANTE: #',
    'CESSIONARIO: #',
    'PERITO CONTADOR: #',
    'PERITO(A) NOMEADO(A): #',
    'SR. PERITO, DR. #',
    'PERITA JUDICIAL #',
    'ASSISTENTE TECNICO DA PARTE AUTORA: #',
    '# (REPRESENTANTE)',
    '# (CURADORA DO AUTOR)',
    '#, GENITORA DO AUTOR,',
    '#, NA QUALIDADE DE CURADORA DO AUTOR.',
  ])('"%s" fala de quem não é o credor', (t) => {
    expect(temOutroPapel(`J. R. O. S. ${t.replace('#', NOME)}`, NOME)).toBe(true);
  });

  it.each([
    'AUTOR: #',
    'PROCURADOR: RUI SALES MOTA RECORRIDO: #',
    'ADVOGADOS/CURADOR/DEFENSOR DE #',
    'REPRESENTANTES DOS SUCESSORES DE #',
    'O DR. RUI SALES MOTA, PROCURADOR DE #',
    'ADVOGADO DO AUTOR #',
    '# ADVOGADO: RUI SALES MOTA',
    '#, REPRESENTADA POR SUA CURADORA',
    '#, ADVOGADO DO AUTOR: RUI SALES MOTA',
    'CURADORA: ANA # COSTA',
  ])('"%s" não diz isso', (t) => {
    expect(temOutroPapel(t.replace('#', NOME), NOME)).toBe(false);
  });

  it('nome vazio nunca tem papel', () => {
    expect(temOutroPapel('CURADORA: ', '')).toBe(false);
  });
});

it('papelAntesDoNome olha só o fim do trecho', () => {
  expect(papelAntesDoNome('REPRESENTANTE DO(A) AUTOR: ')).toBe(true);
  expect(papelAntesDoNome('REPRESENTANTE: RUI SALES MOTA. AUTORA: ')).toBe(false);
});

it('listadoComoOutro: o papel vem no próprio nome da lista', () => {
  for (const n of [
    '1. RUI SALES MOTA (ADVOGADO)',
    'HELENA - PERITA',
    'HELENA (REPRESENTANTE LEGAL)',
  ])
    expect(listadoComoOutro(n)).toBe(true);
  for (const n of ['1. MARTA DE SOUZA LIMA (AGRAVADO)', 'MARTA DE SOUZA LIMA', 'ANA MARIA JUIZ'])
    expect(listadoComoOutro(n)).toBe(false);
});
