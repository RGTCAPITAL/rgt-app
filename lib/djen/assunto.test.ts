import { describe, expect, it } from 'vitest';
import { assuntosDoProcesso } from './assunto';

const de = (texto: string, classe = 'CUMPRIMENTO DE SENTENçA') =>
  assuntosDoProcesso([{ classe: { nome: classe }, texto }]);

describe('assuntosDoProcesso', () => {
  it.each([
    ['conceder aposentadoria por idade', ['aposentadoria_idade']],
    ['conceder aposentadoria por idade rural', ['aposentadoria_rural']],
    ['direito à isenção do imposto de renda por doença grave', ['imposto_doenca']],
    ['Objetiva a concessão de aux&iacute;lio-acidente', ['auxilio_acidente']],
    ['condeno o INSS a implantar o benefício de auxílio acidente', ['auxilio_acidente']],
    ['pedido de aposentadoria por invalidez', ['invalidez']],
    ['conceder aposentadoria por tempo de contribuição', ['aposentadoria_tempo']],
    ['concessão do Benefício de Prestação Continuada (LOAS)', ['bpc']],
    ['A autora pleiteia salário-maternidade', ['maternidade']],
    ['pagamento de licença-prêmio a servidora pública estadual', ['servidor', 'licenca_ferias']],
    [
      'restabelecer o auxílio-doença e conceder auxílio-acidente',
      ['auxilio_acidente', 'auxilio_doenca'],
    ],
  ])('%s', (texto, esperado) => {
    expect(de(texto)).toEqual(esperado);
  });
  it.each([
    ['Assunto: [Aposentadoria Rural (Art. 48/51)]', ['aposentadoria_rural']],
    ['Assunto: [Pessoa com Deficiência]', ['bpc']],
    ['Assunto: [Auxílio-Reclusão (Art. 80), Concessão]', ['reclusao']],
    ['Cumprimento (12078) / [Abono de Permanência]', ['abono_permanencia']],
    ['PROCEDIMENTO COMUM (7)/ [Pensão por Morte]', ['pensao']],
    [
      'Processo 0000000-00.2023.8.26.0000/01 - Precatório - Auxílio-Acidente (Art. 86) - Fulano - INSS',
      ['auxilio_acidente'],
    ],
  ])('assunto declarado: %s', (texto, esperado) => {
    expect(de(texto)).toEqual(esperado);
  });
  it.each([
    'Justifique: quesitos específicos: auxílio-acidente. Quesitos para as hipóteses de pedido',
    'Em caso de pedido de auxílio-acidente: caso tenha sido detectada doença',
    'Em se tratando de benefício assistencial, deve-se observar o INPC',
    'Requer a solicitação de prorrogação de prazo',
    'O pagamento terá o desconto do seguro-desemprego recebido',
    'Implantação/revisão do benefício no prazo de 10 dias',
    'Não receber outro benefício, exceto auxílio-acidente e pensão por morte',
  ])('citado de passagem não é o assunto: %s', (texto) => {
    expect(de(texto)).toEqual([]);
  });
  it('lista de perguntas ao perito não conta, o pedido antes dela conta', () => {
    expect(
      de(
        'Pretende a concessão de auxílio por incapacidade temporária. Quesito 1. Pedido de auxílio-acidente. Quesito 2. Quesito 3. Concessão de LOAS',
      ),
    ).toEqual(['auxilio_doenca']);
  });
  it('fica o mais pedido, não o citado uma vez', () => {
    expect(
      de(
        'Objetiva a concessão de pensão por morte. Julgo procedente para conceder pensão por morte. Pagamento da pensão por morte. O direito ao salário-maternidade tem outra regra',
      ),
    ).toEqual(['pensao']);
  });
  it('texto que não diz o assunto fica sem assunto, sem chute', () => {
    expect(de('Intime-se o INSS para pagar o precatório.')).toEqual([]);
    expect(assuntosDoProcesso([])).toEqual([]);
  });
});
