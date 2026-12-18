import { describe, expect, it } from 'vitest';
import { assuntosDoProcesso } from './assunto';

const de = (texto: string, classe = 'CUMPRIMENTO DE SENTENçA') =>
  assuntosDoProcesso([{ classe: { nome: classe }, texto }]);

describe('assuntosDoProcesso', () => {
  it.each([
    ['concessão de aux&iacute;lio-acidente', ['auxilio_acidente']],
    ['benefício de auxílio acidente', ['auxilio_acidente']],
    ['aposentadoria por invalidez', ['incapacidade']],
    ['aposentadoria por tempo de contribuição', ['aposentadoria']],
    ['Benefício de Prestação Continuada (LOAS)', ['bpc']],
    ['salário-maternidade', ['maternidade']],
    ['servidora pública estadual, licença-prêmio', ['servidor']],
    ['auxílio-doença e auxílio-acidente', ['auxilio_acidente', 'incapacidade']],
  ])('%s', (texto, esperado) => {
    expect(de(texto)).toEqual(esperado);
  });
  it('texto que não diz o assunto fica sem assunto, sem chute', () => {
    expect(de('Intime-se o INSS para pagar o precatório.')).toEqual([]);
    expect(assuntosDoProcesso([])).toEqual([]);
  });
});
