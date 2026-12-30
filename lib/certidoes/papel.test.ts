import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { lerPapel } from './ler-papel';
import { avisosNoDia, conferirPapel, juntarPapel, NAO_LIDO, TIPOS_QUE_LE } from './papel';

/**
 * As frases são as dos papéis de verdade (24 a 30/12/2026); nomes e CPFs são
 * inventados.
 */

const CPF = '529.982.247-25';
const OUTRO_CPF = '111.444.777-35';
const NOME = 'Conceição Teste d’Ávila';
const MIOLO =
  'Certifico que, pesquisando os registros eletrônicos de distribuição de processos desde a sua ' +
  'implantação até a presente data, verifiquei que nada consta em nome da pessoa acima. ' +
  'A autenticidade deste documento pode ser conferida no endereço do tribunal na internet.';

const doTj = (extra = '', quem = `${NOME}, CPF ${CPF}`) =>
  `Poder Judiciário\nTribunal de Justiça do Estado de Alagoas\nCertidão Cível\nNome: ${quem}\n${MIOLO}\n${extra}`;
const conferir = (texto: string, p: Partial<Parameters<typeof conferirPapel>[0]> = {}) =>
  conferirPapel({ texto, tipo: 'certidao_civel_tj_estadual', cpf: CPF, nome: NOME, ...p });
const avisos = (...p: Parameters<typeof conferir>) => conferir(...p).avisos;

describe('de quem é o papel', () => {
  it('do credor: não aponta nada, com o CPF escrito de qualquer jeito', () => {
    for (const cpf of [CPF, '52998224725', '529 982 247 25', '529.982.247 - 25'])
      expect(avisos(doTj('', `Fulana, CPF ${cpf}`))).toEqual([]);
  });

  it('de outra pessoa', () => {
    expect(avisos(doTj('', `João Inventado, CPF ${OUTRO_CPF}`))).toEqual([
      'Este papel é de outra pessoa: o CPF não é o do credor.',
    ]);
  });

  it('mesmo nome com outro CPF: pode ser homônimo', () => {
    expect(avisos(doTj('', `CONCEICAO TESTE D'AVILA, CPF ${OUTRO_CPF}`))).toEqual([
      'O nome é o do credor, mas o CPF do papel é outro.',
    ]);
  });

  it('sem CPF, ou com ele escondido, basta o nome, com ou sem acento e quebra de linha', () => {
    expect(avisos(doTj('', 'CONCEICAO TESTE\nD’AVILA, CPF ***.982.247-**'))).toEqual([]);
    expect(avisos(doTj('', 'a pessoa pesquisada'))).toEqual([
      'O papel não mostra o CPF nem o nome do credor.',
    ]);
  });

  it('credor sem CPF no cadastro: não acusa o papel de ser de outro', () => {
    expect(avisos(doTj('', `${NOME}, CPF ${OUTRO_CPF}`), { cpf: null })).toEqual([]);
  });

  it('o CNPJ do tribunal e um número qualquer não são CPF de ninguém', () => {
    const quem = `${NOME}, CNPJ 11.222.333/0001-81, código 123.456.789-00`;
    expect(avisos(doTj('', quem))).toEqual([]);
  });

  it('nenhum aviso repete o número do papel', () => {
    const texto = doTj(`Não abrange o CPF ${OUTRO_CPF}.`, `João, CPF ${OUTRO_CPF}`);
    expect(avisos(texto).join(' ')).not.toMatch(/\d{3}\.\d{3}/);
  });
});

describe('se é a certidão desta linha', () => {
  const nao = (tipo: string, texto = doTj()) =>
    avisos(texto, { tipo }).filter((a) => a.startsWith('Este papel não'));

  it('a do Tribunal de Justiça em outra linha', () => {
    expect(nao('certidao_criminal_tj')).toEqual(['Este papel não fala de processo criminal.']);
    expect(nao('certidao_fiscal_tj')).toEqual(['Este papel não fala de execução fiscal.']);
    expect(nao('certidao_civel_federal_1_grau')).toEqual([
      'Este papel não parece ser da Justiça Federal.',
    ]);
    expect(nao('certidao_trabalhista')).toEqual([
      'Este papel não parece ser da Justiça do Trabalho.',
    ]);
  });

  it('imposto federal e do estado falam os dois em Fazenda, e não se confundem', () => {
    const federal = doTj()
      .replace('Tribunal de Justiça do Estado de Alagoas', 'Fazenda Nacional')
      .concat('Débitos relativos à Dívida Ativa da União');
    expect(nao('cnd_tributos_federais', federal)).toEqual([]);
    expect(nao('cnd_tributos_estaduais', federal)).toHaveLength(1);
    // O TJ cita as varas da Fazenda Pública.
    expect(nao('cnd_tributos_estaduais', doTj('Varas da Fazenda Pública'))).toHaveLength(1);
  });

  it('Serasa: só confere de quem é', () => {
    const texto = doTj('Não abrange protestos.').replace('nada consta', 'há anotações');
    expect(conferir(texto, { tipo: 'serasa' })).toEqual({
      lido: true,
      avisos: [],
      validaAte: null,
    });
    expect(TIPOS_QUE_LE.has('serasa')).toBe(true);
    expect(TIPOS_QUE_LE.has('diversos_certidoes')).toBe(false);
    expect(TIPOS_QUE_LE.has('rg')).toBe(false);
  });
});

describe('o que o papel deixa de fora', () => {
  it('mostra a frase do próprio papel, com os acentos', () => {
    expect(avisos(doTj('Esta certidão NÃO abrange os processos do sistema Eproc. Fim.'))).toEqual([
      'O papel avisa: “NÃO abrange os processos do sistema Eproc”.',
    ]);
    expect(avisos(doTj('Excetuados os créditos inscritos em Dívida Ativa.'))).toHaveLength(1);
  });

  it('frase comprida é cortada numa palavra inteira', () => {
    const [a] = avisos(doTj(`Não inclui ${'processo antigo '.repeat(20)}`));
    expect(a).toMatch(/(processo|antigo)…”\.$/);
    expect(a.length).toBeLessThan(140);
  });

  it('frase de praxe não vira aviso', () => {
    for (const praxe of [
      'Fica ressalvado o direito de a Fazenda Pública cobrar dívidas que venham a ser apuradas.',
      'Esta certidão não abrange débitos ainda não processados.',
      'A presente certidão não compreende débitos cuja exigibilidade esteja suspensa.',
      'Dívidas que venham a ser apuradas e não alcançadas pela decadência.',
      'Varas de sucessões (exceto inventário, arrolamento judicial e interdição).',
    ])
      expect(avisos(doTj(praxe))).toEqual([]);
  });

  it('o que já se sabe daquele lugar não é dito duas vezes, mas o dono do papel é conferido', () => {
    const texto = doTj('Não abrange o Eproc.', `João, CPF ${OUTRO_CPF}`);
    expect(avisos(texto, { faltaConhecida: true, tipo: 'cnd_tributos_estaduais' })).toEqual([
      'Este papel é de outra pessoa: o CPF não é o do credor.',
    ]);
  });
});

describe('se diz "nada consta"', () => {
  const DIZ = ['O papel não diz “nada consta”. Abra e leia.'];
  it('lista processo, ou se chama de positiva', () => {
    expect(avisos(doTj().replace('nada consta', 'constam os processos abaixo'))).toEqual(DIZ);
    // "Nada consta" em outro pedaço não salva a positiva.
    expect(avisos(doTj('CERTIDÃO JUDICIAL CÍVEL POSITIVA'))).toEqual(DIZ);
  });
  it('as outras maneiras de dizer', () => {
    for (const jeito of ['não constam processos', 'não foram encontrados', 'em situação regular'])
      expect(avisos(doTj().replace('nada consta', jeito))).toEqual([]);
  });
});

describe('até quando vale', () => {
  const ate = (frase: string) => conferir(doTj(frase)).validaAte;
  it('a data escrita', () => {
    expect(ate('Válida até 22/06/2027.')).toBe('2027-06-22');
    expect(ate('Validade: 22/06/2027 - 180 (cento e oitenta) dias.')).toBe('2027-06-22');
    expect(ate('Validade da certidão: 90 (noventa) dias: 29/03/2027.')).toBe('2027-03-29');
  });
  it('os dias contados da emissão', () => {
    expect(ate('Emitida em 30/12/2026 às 10:00. Válida por 30 (trinta) dias.')).toBe('2027-01-29');
    expect(ate('Validade de 30 dias. Maceió, 30 de dezembro de 2026.')).toBe('2027-01-29');
  });
  it('a data do começo não é a do fim', () => {
    expect(ate('Válida por 60 dias a partir de 29/12/2026.')).toBeNull();
    expect(ate('Lei nº 6.830, de 22 de setembro de 1980. Válida por 30 dias.')).toBeNull();
  });
  it('não diz: não inventa', () => expect(ate('')).toBeNull());

  it('o aviso depende do dia', () => {
    const p = conferir(doTj('Válida até 10/01/2027.'));
    expect(avisosNoDia(p, '2027-01-10', '2027-01-10')).toEqual([]);
    expect(avisosNoDia(p, '2027-01-11', '2027-01-11')).toEqual(['Venceu em 10/01/2027.']);
    expect(avisosNoDia(p, '2027-01-05', '2027-01-15')).toEqual([
      'Vence em 10/01/2027, antes do cartório.',
    ]);
    // Escritura já assinada.
    expect(avisosNoDia(p, '2027-02-01', '0000-01-01')).toEqual([]);
  });
});

describe('juntar com a resposta do fornecedor', () => {
  const LIMPA = { resultado: 'limpa' as const, resumo: 'Nada consta.', validaAte: '2027-06-22' };
  const papel = (p: object) => ({ lido: true, avisos: [], validaAte: null, ...p });

  it('sem nada a apontar, ou sem conseguir ler: fica como veio', () => {
    expect(juntarPapel(LIMPA, papel({}))).toBe(LIMPA);
    expect(juntarPapel(LIMPA, papel({ validaAte: '2027-06-22' }))).toBe(LIMPA);
    expect(juntarPapel(LIMPA, NAO_LIDO)).toBe(LIMPA);
  });
  it('só piora: a limpa vira "conferir", com o motivo', () => {
    expect(juntarPapel(LIMPA, papel({ avisos: ['Um aviso.'] }))).toEqual({
      ...LIMPA,
      resultado: 'conferir',
      resumo: 'Nada consta. Um aviso.',
    });
  });
  it('a pendência não muda', () => {
    const pendencia = { ...LIMPA, resultado: 'pendencia' as const };
    expect(juntarPapel(pendencia, papel({ avisos: ['Um aviso.'] }))).toBe(pendencia);
  });
  it('validades diferentes: vale a que vence antes, e alguém confere', () => {
    expect(juntarPapel(LIMPA, papel({ validaAte: '2027-01-29' }))).toMatchObject({
      resultado: 'conferir',
      validaAte: '2027-01-29',
    });
  });
});

describe('lerPapel: abre o PDF', () => {
  const pdf = async (texto: string) => {
    const doc = await PDFDocument.create();
    const fonte = await doc.embedFont(StandardFonts.Helvetica);
    if (texto)
      doc.addPage().drawText(texto, { x: 40, y: 760, size: 10, font: fonte, maxWidth: 500 });
    else doc.addPage();
    return doc.save();
  };
  const sobre = { tipo: 'certidao_civel_tj_estadual', cpf: CPF, nome: NOME };

  it('lê o texto e confere', async () => {
    expect(await lerPapel(await pdf(doTj('Válida até 22/06/2027.')), sobre)).toEqual({
      lido: true,
      avisos: [],
      validaAte: '2027-06-22',
    });
  });
  it('sem texto, ou quebrado: não leu, e não lança', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await lerPapel(await pdf(''), sobre)).toEqual(NAO_LIDO);
    expect(await lerPapel(new Uint8Array([0x25, 0x50]), sobre)).toEqual(NAO_LIDO);
  });
});
