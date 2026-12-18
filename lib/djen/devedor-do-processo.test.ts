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

  const noTribunal = (tribunal: string, texto: string, nomes?: string[]) => {
    const p = pub(texto, nomes);
    (p as { siglaTribunal: string }).siglaTribunal = tribunal;
    return p;
  };

  it('só o timbre não tira o processo do banco: entra sem devedor (TJAL, TRT, TRF)', () => {
    for (const tribunal of ['TJAL', 'TRT19', 'TRF5']) {
      const t = triarProcesso([
        noTribunal(
          tribunal,
          'ESTADO DE ALAGOAS PODER JUDICIÁRIO. Expeça-se o precatório em favor da parte.',
        ),
      ]);
      expect(t, tribunal).toMatchObject({ entra: true, processo: { ente_devedor_nome: null } });
    }
  });

  it('sem devedor num TJ de fora de Alagoas: é do Estado ou de um município dele, fica de fora', () => {
    const t = triarProcesso([
      noTribunal(
        'TJSP',
        'ESTADO DE SÃO PAULO PODER JUDICIÁRIO. Expeça-se o precatório em favor da parte.',
      ),
    ]);
    expect(t).toEqual({ entra: false, motivo: 'devedor_nao_comprado' });
  });

  it('ação acidentária no TJ: quem paga é o INSS (pelo assunto do Diário)', () => {
    const texto =
      'PROCESSO 0000001-01.2026.8.26.0001/01 - PRECATÓRIO - AUXÍLIO-ACIDENTE (ART. 86) - FULANO DE TESTE - VISTOS. Expeça-se o ofício precatório.';
    expect(devedorDoProcesso([noTribunal('TJSP', texto)])?.classe).toBe('federal');
    expect(triarProcesso([noTribunal('TJSP', texto)])).toMatchObject({
      entra: true,
      processo: { esfera: 'Federal' },
    });
    // Fora do TJ, ou numa lista de verbas no meio do texto, não conta.
    expect(devedorDoProcesso([noTribunal('TRT2', texto)])).toBeNull();
    expect(
      devedorDoProcesso([
        noTribunal(
          'TJXX',
          'O FGTS incide sobre salário-maternidade, auxílio-acidente, 1/3 de férias. Expeça-se o precatório.',
        ),
      ]),
    ).toBeNull();
  });

  // Sétima revisão (lote real de 03/12/2026): ~40 do INSS por dia saíam como "sem devedor".
  const triarNoTJ = (
    texto: string,
    orgao = 'Foro de Teste - 2ª Vara Cível',
    nomes?: string[],
    classe = 'Precatório',
  ) => {
    const p = noTribunal('TJSP', texto, nomes);
    (p as { orgao: { nome: string } }).orgao = { nome: orgao };
    (p as { classe: { nome: string } }).classe = { nome: classe };
    return triarProcesso([p]);
  };
  const federal = { entra: true, processo: { esfera: 'Federal' } };

  it('INSS no TJ por outros assuntos do Diário, e pela transmissão ao TRF', () => {
    for (const assunto of [
      'PRECATÓRIO - BENEFÍCIOS EM ESPÉCIE',
      'PRECATÓRIO - INCAPACIDADE LABORATIVA PERMANENTE',
      'REQUISIÇÃO DE PEQUENO VALOR - INCAPACIDADE LABORATIVA PARCIAL',
      'CUMPRIMENTO DE SENTENÇA CONTRA A FAZENDA PÚBLICA - APOSENTADORIA POR TEMPO DE CONTRIBUIÇÃO (ART. 55/6)',
      'PRECATÓRIO - DIREITO PREVIDENCIÁRIO',
      'PRECATÓRIO - REDUÇÃO DA CAPACIDADE AUDITIVA',
      'PRECATÓRIO - MOVIMENTOS REPETITIVOS/TENOSSINOVITE/LER/DORT',
    ])
      expect(
        triarNoTJ(
          `PROCESSO 0000001-01.2026.8.26.0001/01 - ${assunto} - FULANO DE TESTE - VISTOS. Expeça-se o ofício.`,
        ),
        assunto,
      ).toMatchObject(federal);
    expect(
      triarNoTJ(
        'Fica a parte exequente intimada da expedição de RPV/precatório, com transmissão ao TRF-6.',
      ),
    ).toMatchObject(federal);
    // Aposentadoria de servidor (sem o artigo da Lei 8.213) não é do INSS.
    expect(
      triarNoTJ(
        'PROCESSO 0000001-01.2026.8.26.0001/01 - PRECATÓRIO - APOSENTADORIA POR TEMPO DE CONTRIBUIÇÃO - FULANO DE TESTE - VISTOS. Expeça-se o ofício.',
      ),
    ).toEqual({ entra: false, motivo: 'devedor_nao_comprado' });
  });

  it('Vara de Acidentes do Trabalho do TJ: o devedor é o INSS; a vara que também é Juizado, não', () => {
    const texto =
      'PROCESSO 0000001-01.2026.8.26.0053/01 - PRECATÓRIO - FAZENDA PÚBLICA - FULANO DE TESTE - VISTOS. Expeça-se o precatório.';
    for (const orgao of [
      'Foro Central - Fazenda Pública/Acidentes - 4ª Vara de Acidentes do Trabalho',
      'Núcleo 4.0 Acid. Trabalho Inter. e Lit. - Vara do Núcleo Especializado',
    ])
      expect(triarNoTJ(texto, orgao), orgao).toMatchObject(federal);
    expect(
      triarNoTJ(
        texto,
        'Foro de Teste - 1ª Vara de Acidentes do Trabalho e do Juizado Especial da Fazenda Pública',
      ),
    ).toEqual({ entra: false, motivo: 'devedor_nao_comprado' });
  });

  it('o INSS com o nome trocado entre os intimados: entra como federal', () => {
    expect(
      triarNoTJ('Expeça-se o precatório definitivo.', 'Vara Única', [
        'INSTITUTO NACIONAL DE SEGURIDADE SOCIAL',
      ]),
    ).toMatchObject(federal);
    expect(
      dev('Intime-se o Instituto Nacional de Previdência Social. Expeça-se o precatório.', []),
    ).toMatchObject({ classe: 'federal' });
  });

  it('"acidentária" citada numa ementa não faz o caso de banco virar do INSS', () => {
    expect(
      triarNoTJ(
        'PROCESSO 0000001-01.2026.8.26.0077 - CUMPRIMENTO DE SENTENÇA - DEFEITO, NULIDADE OU ANULAÇÃO - FULANO DE TESTE - BANCO DE TESTE S/A - Vistos. Expeça-se o ofício. Conforme a ementa: "AÇÃO ACIDENTÁRIA EM FASE DE EXECUÇÃO."',
        undefined,
        undefined,
        'Cumprimento de Sentença',
      ),
    ).toEqual({ entra: false, motivo: 'sem_sinal_de_fazenda' });
  });

  it('"e-PrecWeb ou SRP" no despacho padrão não diz que é do INSS; o e-PrecWeb sozinho diz', () => {
    expect(
      dev(
        'Expeça-se a requisição por meio do sistema adequado (e-PrecWeb ou SRP). Fazenda Pública executada.',
        [],
      ),
    ).toBeNull();
    expect(
      devedorDoProcesso([
        noTribunal(
          'TJMT',
          'Certifico que não foi possível o cadastro junto ao sistema e-PrecWeb para a expedição do RPV/precatório.',
          [],
        ),
      ])?.classe,
    ).toBe('federal');
  });

  it('"Parte ré: Município" ganha do timbre "... do Estado do Rio Grande do Norte"', () => {
    expect(
      dev(
        'JUIZADO ESPECIAL DA FAZENDA PÚBLICA DO ESTADO DO RIO GRANDE DO NORTE PARTE AUTORA: FULANO DE TESTE PARTE RÉ: MUNICÍPIO DE TESTE. Expeça-se o precatório.',
        [],
      ),
    ).toMatchObject({ classe: 'municipal', nome: 'MUNICIPIO DE TESTE' });
    expect(
      dev('PARTE RÉ: ESTADO DO RIO GRANDE DO NORTE PROJETO DE SENTENÇA Fulano de Teste', [])?.nome,
    ).toBe('ESTADO DO RIO GRANDE DO NORTE');
  });

  it('polo passivo no texto: a universidade federal, não o sindicato "do Estado da Bahia"', () => {
    const d = devedorDoProcesso([
      noTribunal(
        'TRF1',
        'POLO ATIVO: SINDICATO DOS TRABALHADORES DAS UNIVERSIDADES PÚBLICAS FEDERAIS DO ESTADO DA BAHIA e outros POLO PASSIVO: UNIVERSIDADE FEDERAL DA BAHIA DESTINATÁRIOS: ...',
        [],
      ),
    ]);
    expect(d).toMatchObject({ classe: 'federal', nome: 'UNIVERSIDADE FEDERAL DA BAHIA' });
  });

  it('nome com "e" no meio não é cortado; dois entes com "e" são separados', () => {
    expect(
      dev(
        'EXECUTADO: INSTITUTO BRASILEIRO DO MEIO AMBIENTE E DOS RECURSOS NATURAIS RENOVAVEIS - IBAMA. Intime-se.',
        [],
      )?.nome,
    ).toBe('INSTITUTO BRASILEIRO DO MEIO AMBIENTE E DOS RECURSOS NATURAIS RENOVAVEIS - IBAMA');
    expect(dev('EXECUTADO: MUNICIPIO DE TESTE E ESTADO DE ALAGOAS. Intime-se.', [])?.nome).toBe(
      'ESTADO DE ALAGOAS',
    );
  });

  it('"estado de" só vale com o nome de um estado, e sem palavra sobrando', () => {
    expect(dev('O imóvel em estado de conservação ruim. Expeça-se o precatório.', [])).toBeNull();
    expect(dev('Em estado de calamidade pública. Intime-se.', [])).toBeNull();
    expect(
      dev('Intime-se o Estado do Rio Grande do Norte. Cumprimento de sentença.', [])?.nome,
    ).toBe('ESTADO DO RIO GRANDE DO NORTE');
    expect(dev('Intime-se o Estado de AL para pagar.', [])?.nome).toBe('ESTADO DE AL');
  });

  it('o timbre da Seção Judiciária não é o Estado devedor', () => {
    expect(
      dev('SEÇÃO JUDICIÁRIA DO ESTADO DE MATO GROSSO 1ª Vara Federal. Expeça-se o precatório.', []),
    ).toBeNull();
  });

  it('"em desfavor do Município de X" no texto: dívida municipal', () => {
    expect(
      dev('Cumprimento de sentença em desfavor do Município de Teste. Expeça-se o precatório.', [])
        ?.classe,
    ).toBe('municipal');
  });
});
