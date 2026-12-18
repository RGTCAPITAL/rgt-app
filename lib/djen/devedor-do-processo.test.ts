import { describe, expect, it } from 'vitest';
import { devedorDoProcesso, triarProcesso } from './coleta-diaria';
import type { Publicacao } from './types';

// Textos inventados no formato dos tribunais; nomes fictícios (repo público).
const pub = (texto: string, nomes: string[] = ['Fulano de Teste'], classe = 'Cumprimento') =>
  ({
    texto,
    siglaTribunal: 'TJXX',
    dataDisponibilizacao: '2026-12-03',
    processo: { cnj: '00000010120268000001' },
    orgao: { nome: 'Vara' },
    classe: { nome: classe },
    destinatarios: nomes.map((nome) => ({ nome, polo: 'A', mascarado: false })),
    advogados: [],
  }) as unknown as Publicacao;
const dev = (texto: string, nomes?: string[]) => devedorDoProcesso([pub(texto, nomes)]);
/** Intimados com polo (os do DJEN vêm em ordem alfabética, com P/A/T). */
const comPolo = (texto: string, partes: [string, 'A' | 'P' | 'T'][], tribunal = 'TJXX') => {
  const p = pub(texto, []);
  (p as { siglaTribunal: string }).siglaTribunal = tribunal;
  (p as { destinatarios: unknown }).destinatarios = partes.map(([nome, polo]) => ({
    nome,
    polo,
    mascarado: false,
  }));
  return devedorDoProcesso([p]);
};

describe('devedorDoProcesso', () => {
  it('o timbre do tribunal não é o devedor', () => {
    expect(dev('ESTADO DO MARANHÃO PODER JUDICIÁRIO Vara Única. Expeça-se precatório.')).toBeNull();
    expect(dev('TRIBUNAL DE JUSTIÇA DO ESTADO DO CEARÁ Comarca de Teste. Intime-se.')).toBeNull();
  });

  it('prefeitura com rótulo é municipal, mesmo com o timbre do Estado antes', () => {
    const d = dev('ESTADO DO CEARÁ PODER JUDICIÁRIO REU: MUNICIPIO DE TESTE SENTENÇA Vistos');
    expect(d).toMatchObject({ classe: 'municipal', comprado: false });
  });

  it('com mais de um devedor, vale o que a RGT compra', () => {
    const d = dev('REU: MUNICIPIO DE TESTE, ESTADO DE SÃO PAULO ADVOGADO do(a) REU: X');
    expect(d).toMatchObject({ classe: 'estadual', nome: 'ESTADO DE SAO PAULO' });
  });

  it('reconhece "Estado da"', () => {
    expect(dev('Intime-se.', ['ESTADO DA BAHIA'])?.classe).toBe('estadual');
    expect(dev('EXECUTADO: ESTADO DA PARAIBA CERTIDÃO Certifico')?.nome).toBe('ESTADO DA PARAIBA');
  });

  it('citação do Estado no meio do texto continua valendo', () => {
    expect(dev('condenou o ESTADO DE ALAGOAS ao pagamento do valor')?.classe).toBe('estadual');
  });

  it('MP de outro estado intimado antes do INSS: o devedor é o INSS', () => {
    const d = dev('Vista ao Ministério Público.', [
      'MINISTERIO PUBLICO DO ESTADO DE SAO PAULO',
      'INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS',
    ]);
    expect(d).toMatchObject({ classe: 'federal' });
  });

  it('o réu vem antes: sindicato ou União chamados no processo não passam na frente', () => {
    expect(
      comPolo('Intime-se.', [
        ['MUNICIPIO DE TESTE', 'P'],
        ['SINDICATO DOS TRABALHADORES EM EDUCACAO DO ESTADO DE ALAGOAS - SINTEAL', 'A'],
      ])?.classe,
    ).toBe('municipal');
    expect(
      comPolo('Intime-se.', [
        ['FULANO DE TESTE', 'A'],
        ['MUNICIPIO DE TESTE', 'P'],
        ['UNIAO FEDERAL (PGF)', 'T'],
      ])?.classe,
    ).toBe('municipal');
  });

  it('no recurso, o município que recorre vira autor e ainda vence a União terceira', () => {
    expect(
      comPolo('Intime-se.', [
        ['MUNICIPIO DE TESTE', 'A'],
        ['FULANO DE TESTE', 'P'],
        ['UNIAO FEDERAL (PGF)', 'T'],
      ])?.classe,
    ).toBe('municipal');
  });

  it('o sindicato do credor no polo do réu não passa na frente do município que recorre', () => {
    expect(
      comPolo('Intime-se.', [
        ['MUNICIPIO DE TESTE', 'A'],
        ['SINTEAL - SINDICATO DOS TRABALHADORES EM EDUCACAO DO ESTADO DE ALAGOAS', 'P'],
      ])?.classe,
    ).toBe('municipal');
  });

  it('na Justiça do Trabalho a União pela PGF cobra: vem por último em qualquer polo', () => {
    const partes: [string, 'A' | 'P' | 'T'][] = [
      ['MUNICIPIO DE TESTE', 'A'],
      ['FULANO DE TESTE', 'P'],
      ['UNIAO FEDERAL (PGF)', 'P'],
    ];
    expect(comPolo('Intime-se.', partes, 'TRT19')?.classe).toBe('municipal');
    expect(
      comPolo(
        'Intime-se.',
        [
          ['ESTADO DE TESTE', 'A'],
          ['UNIAO FEDERAL (PGFN)', 'A'],
        ],
        'TRT1',
      )?.nome,
    ).toBe('ESTADO DE TESTE');
    // Sozinha, continua sendo a única pista.
    expect(comPolo('Intime-se.', [['UNIAO FEDERAL (PGF)', 'P']], 'TRT19')?.classe).toBe('federal');
  });

  it('CBTU e EBSERH pagam por precatório: são federais, e a executada vence o Estado intimado', () => {
    expect(
      comPolo(
        'EXECUTADO: COMPANHIA BRASILEIRA DE TRENS URBANOS. Ciência da expedição do ofício precatório.',
        [
          ['COMPANHIA BRASILEIRA DE TRENS URBANOS', 'P'],
          ['ESTADO DE TESTE', 'A'],
          ['UNIAO FEDERAL (PGF)', 'A'],
        ],
        'TRT1',
      )?.nome,
    ).toBe('COMPANHIA BRASILEIRA DE TRENS URBANOS');
    expect(
      comPolo(
        'Intime-se.',
        [['EMPRESA BRASILEIRA DE SERVICOS HOSPITALARES - EBSERH', 'P']],
        'TRT21',
      )?.classe,
    ).toBe('federal');
  });

  it('no TRF a União pela PGFN é a devedora (repetição de indébito)', () => {
    expect(
      comPolo(
        'Intime-se.',
        [
          ['UNIAO FEDERAL (PGFN)', 'P'],
          ['MUNICIPIO DE TESTE', 'A'],
        ],
        'TRF5',
      )?.classe,
    ).toBe('federal');
  });

  it('no mesmo polo, vale o federal', () => {
    expect(
      comPolo('Intime-se.', [
        ['ESTADO DE SAO PAULO', 'P'],
        ['INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS', 'P'],
      ])?.classe,
    ).toBe('federal');
  });

  it('o Ministério Público do Estado citado no texto não vira o Estado devedor', () => {
    expect(
      dev('Expeça-se o precatório. Ciência ao Ministério Público do Estado de Alagoas.'),
    ).toBeNull();
    expect(dev('Vista à Defensoria Pública do Estado de São Paulo.')).toBeNull();
    // A Defensoria representa o credor contra o Estado: aí o Estado é o devedor.
    expect(dev('Ação proposta pela Defensoria Pública em face do Estado de Alagoas.')?.nome).toBe(
      'ESTADO DE ALAGOAS',
    );
    expect(dev('Intimem-se a Defensoria Pública e o Estado de Alagoas.')?.nome).toBe(
      'ESTADO DE ALAGOAS',
    );
  });

  it('a Defensoria sozinha não vira devedor', () => {
    expect(dev('Intime-se.', ['DEFENSORIA PUBLICA DO ESTADO DE SAO PAULO'])).toBeNull();
  });

  it('só o timbre não tira o processo do banco: entra sem devedor', () => {
    const t = triarProcesso([
      pub('ESTADO DO PIAUÍ PODER JUDICIÁRIO. Expeça-se o precatório em favor da parte.'),
    ]);
    expect(t).toMatchObject({ entra: true, processo: { ente_devedor_nome: null } });
  });
});
