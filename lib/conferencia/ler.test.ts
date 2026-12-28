import { describe, expect, it } from 'vitest';
import { lerPublicacoes, resumoDaVenda } from './ler';

/**
 * Nomes e números inventados. A redação é a padrão do Tribunal de Alagoas.
 */
const CREDORA = 'MARIA EXEMPLO DA SILVA';
const ADVOGADO = 'João Modelo Pereira';
const FUNDO = 'Fundo Alfa Fundo de Investimento em Direitos Creditórios';
const GAMA = 'Fundo de Investimento em Direitos Creditórios Gama Brasil';

type Extra = { cabecalho?: string; advogados?: string };

/** Uma publicação como sai no Diário: cabeçalho, parágrafos numerados e rodapé. */
function pub(dataDisponibilizacao: string, paragrafos: string[], extra: Extra = {}) {
  const cabecalho = extra.cabecalho ?? `Credora: ${CREDORA} - Devedor: Estado de Alagoas`;
  const corpo = paragrafos.map((p, i) => `${String(i + 1).padStart(2, '0')}. ${p}`).join(' ');
  return {
    dataDisponibilizacao,
    texto: `DESPACHO\r\n\r\nNº 1234567-11.2025.8.02.9003 - Precatório - ${cabecalho} - 'DECISÃO ${corpo} Maceió/AL, 1 de março de 2026' - Des. Presidente do Tribunal de Justiça de Alagoas - Advs: ${extra.advogados ?? `${ADVOGADO} (OAB: 99999/AL)`} - Fulana Procuradora (OAB: 88888/AL)`,
  };
}

const trata = `Trata-se de requisição de pagamento de precatório em que figura como parte credora ${CREDORA} e como devedor o Estado de Alagoas.`;
const inclusao = (data = '2025-05-10') =>
  pub(data, [
    `Trata-se de requisição de pagamento de precatório expedida em favor de ${CREDORA} contra o Estado de Alagoas, entidade optante do regime geral de pagamento de precatórios.`,
    `Observe-se que, já fora requisitado pelo Juízo da Execução, o destaque de 20% (vinte por cento) do crédito total, correspondente aos honorários advocatícios contratuais, em favor de ${ADVOGADO}, em conformidade com o contrato acostado na fl. 5 do processo de origem.`,
    'À Diretoria de Precatórios para adoção das providências e anotações necessárias.',
    'Cumpra-se.',
  ]);
const ATO =
  'ATO ORDINATÓRIO (Resolução TJ - AL nº 4/2013) De ordem, a fim de cumprir as formalidades descritas no art. 45 e parágrafos da Resolução CNJ nº 303/2019, acerca do pleito de homologação de cessão de crédito em sede de Precatórios, ficam as partes intimadas do inteiro teor de petição de cessão de crédito protocolada nos autos e documentos anexos, para ciência, em 05 dias.';
const pedido = (data: string, cabecalho?: string) => {
  const p = pub(data, [], { cabecalho });
  return { ...p, texto: p.texto.replace('DECISÃO ', ATO) };
};
const relato = (vendedor: string, comprador: string, pct = '80% (oitenta por cento)') =>
  `Às fls. 25/30, o ${comprador} informou acerca da celebração do Termo de Cessão, correspondente a ${pct} do valor do presente precatório, no qual figura como cedente ${vendedor}.`;
const exame = (vendedor: string, comprador: string) =>
  `Do exame dos autos, verifica-se que o credor ${vendedor} cedeu 100% (cem por cento) de sua parte do crédito ao ${comprador}, mediante celebração de Termo de Cessão acostado às fls. 31/40.`;
const ordem = (vendedor: string, comprador: string) =>
  `Ante o exposto, DEFIRO o pedido de fls. 25/30, determinando à Diretoria de Precatórios que registre a cessão dos créditos de ${vendedor} para o ${comprador}, fazendo constar a informação na lista de ordem cronológica das dívidas do Estado de Alagoas, inscritas em precatório, para, quando chegar a vez do pagamento, ser expedido o alvará.`;
const registro = (data: string, vendedor: string, comprador = FUNDO, pct?: string) =>
  pub(data, [
    trata,
    relato(vendedor, comprador, pct),
    exame(vendedor, comprador),
    ordem(vendedor, comprador),
  ]);

const situacao = (...pubs: Parameters<typeof lerPublicacoes>[0]) => lerPublicacoes(pubs).situacao;

describe('sem venda', () => {
  it('sem publicação não dá para saber', () => {
    expect(lerPublicacoes([])).toMatchObject({
      situacao: 'sem_publicacao',
      credor: null,
      publicacoes: 0,
      ultimaPublicacao: null,
    });
  });

  it('só a inclusão na lista: sem sinal de venda', () => {
    expect(lerPublicacoes([inclusao()])).toMatchObject({
      situacao: 'livre',
      motivo: null,
      credor: CREDORA,
      devedor: 'Estado de Alagoas',
      vendas: [],
      pctCredor: null,
      avisos: [],
      publicacoes: 1,
      ultimaPublicacao: '2025-05-10',
      trecho: null,
    });
  });

  it.each([
    'A cessão de uso do imóvel não se discute neste precatório.',
    'Aguarde-se a sucessão processual na vara de origem.',
    'Não há cessão de crédito registrada nestes autos.',
    'Em caso de cessão de crédito, o pedido deve vir acompanhado de escritura pública.',
    'O beneficiário poderá ceder, total ou parcialmente, seus créditos a terceiros.',
  ])('frase que não é venda: %s', (frase) => {
    expect(situacao(inclusao(), pub('2025-08-01', [frase, 'Cumpra-se.']))).toBe('livre');
  });

  it('saiu sem o texto e de novo, inteira, no mesmo dia', () => {
    const vazia = {
      dataDisponibilizacao: '2025-05-10',
      texto: `DESPACHO Nº 1234567-11.2025.8.02.9003 - Precatório - Credora: ${CREDORA} - Devedor: Estado de Alagoas`,
    };
    expect(situacao(vazia, inclusao('2025-05-10'))).toBe('livre');
    expect(situacao(vazia, inclusao('2025-05-11'))).toBe('conferir');
  });

  it('o Tribunal trocou o credor porque refez a decisão', () => {
    const l = lerPublicacoes([
      inclusao(),
      pub(
        '2025-08-01',
        [
          'Torno sem efeito a decisão de fls. 10/11.',
          'Trata-se de requisição de pagamento de precatório expedida em favor de ANA MODELO DE LIMA contra o Estado de Alagoas.',
        ],
        { cabecalho: 'Credora: ANA MODELO DE LIMA - Devedor: Estado de Alagoas' },
      ),
    ]);
    expect(l).toMatchObject({ situacao: 'livre', credor: 'ANA MODELO DE LIMA' });
  });

  it('acha o credor em "Requerente" e limpa HTML e marcas do sistema', () => {
    const p = pub('2025-05-10', ['Cumpra-se.'], {
      cabecalho: `Requerente: \x01B1\x04${CREDORA}\x01B0\x04 - Requerido: Estado de Alagoas`,
    });
    const html = {
      ...p,
      texto: p.texto.replace('Cumpra-se.', '<br/>Cumpra-se.&nbsp;Publica&ccedil;&atilde;o'),
    };
    expect(lerPublicacoes([html])).toMatchObject({
      situacao: 'livre',
      credor: CREDORA,
      devedor: 'Estado de Alagoas',
    });
  });
});

describe('credor vendeu', () => {
  it('venda registrada, com comprador, porcentagem e data', () => {
    const l = lerPublicacoes([
      inclusao(),
      pedido('2026-02-20'),
      registro('2026-03-12', 'Maria Exemplo da Silva'),
    ]);
    expect(l).toMatchObject({
      situacao: 'credor_vendeu',
      motivo: null,
      pctCredor: 80,
      pctOutros: null,
      trechoEm: '2026-03-12',
      vendas: [
        {
          data: '2026-03-12',
          comprador: FUNDO,
          percentual: 80,
          quem: 'credor',
          vendedor: 'Maria Exemplo da Silva',
        },
      ],
    });
    expect(l.trecho).toMatch(/^Às fls\. 25\/30/);
    expect(l.trecho).toContain('DEFIRO');
    expect(l.trecho!.length).toBeLessThanOrEqual(600);
  });

  it('não depende da ordem em que as publicações chegam', () => {
    const pubs = [registro('2026-03-12', CREDORA), pedido('2026-02-20'), inclusao()];
    expect(lerPublicacoes(pubs)).toMatchObject({
      situacao: 'credor_vendeu',
      ultimaPublicacao: '2026-03-12',
    });
  });

  it('só o cabeçalho mostra a venda, sem pedido em aberto', () => {
    const cabecalho = `Cedente: ${CREDORA} - Cessionári: ${FUNDO} - Devedor: Estado de Alagoas`;
    const l = lerPublicacoes([pub('2026-06-01', ['Habilite-se o advogado.'], { cabecalho })]);
    expect(l).toMatchObject({ situacao: 'credor_vendeu', credor: CREDORA, pctCredor: null });
    expect(l.vendas).toMatchObject([{ comprador: FUNDO, percentual: null, quem: 'credor' }]);
  });

  it('quem recebe já é um fundo', () => {
    const l = lerPublicacoes([
      pub('2026-01-10', ['Cumpra-se.'], {
        cabecalho: `Credor: ${FUNDO} - Devedor: Estado de Alagoas`,
      }),
    ]);
    expect(l.situacao).toBe('credor_vendeu');
    expect(l.motivo).toMatch(/fundo/);
  });

  it('o credor do cabeçalho virou um fundo, sem explicação', () => {
    const cabecalho = `Credor: ${FUNDO} - Devedor: Estado de Alagoas`;
    const l = lerPublicacoes([inclusao(), pub('2026-01-10', ['Cumpra-se.'], { cabecalho })]);
    expect(l).toMatchObject({ situacao: 'credor_vendeu', credor: CREDORA });
  });

  it('nome do devedor no lugar de quem vendeu, com a parte grande: foi o credor', () => {
    const l = lerPublicacoes([
      inclusao(),
      registro('2026-03-12', 'Estado de Alagoas', FUNDO, '100% (cem por cento)'),
    ]);
    expect(l).toMatchObject({ situacao: 'credor_vendeu', pctCredor: 100 });
    expect(l.motivo).toMatch(/devedor/);
  });

  it('venda aceita na vara de origem e chamada de "sucessão"', () => {
    const l = lerPublicacoes([
      inclusao(),
      pub('2026-04-29', [
        `Outrossim, fora requisitado o registro da sucessão de crédito homologada nos autos de origem de ${CREDORA} para Beta Apoio Administrativo, Negócios e Serviços, no percentual de 80% (oitenta por cento), em conformidade com a decisão de fls. 19/20 daqueles autos.`,
      ]),
    ]);
    expect(l).toMatchObject({ situacao: 'credor_vendeu', pctCredor: 80, avisos: [] });
    expect(l.vendas).toMatchObject([
      { comprador: 'Beta Apoio Administrativo, Negócios e Serviços', vendedor: CREDORA },
    ]);
  });

  it('dois compradores com a porcentagem de cada um', () => {
    const l = lerPublicacoes([
      inclusao(),
      registro('2026-03-12', CREDORA, 'Pedro Terceiro de Souza (50%) e Ana Modelo de Lima (30%)'),
    ]);
    expect(l.pctCredor).toBe(80);
    expect(l.vendas).toMatchObject([
      { comprador: 'Pedro Terceiro de Souza', percentual: 50 },
      { comprador: 'Ana Modelo de Lima', percentual: 30 },
    ]);
  });

  it.each([
    [
      'bem como de 30% (trinta por cento) do valor do presente precatório, correspondente ao destaque de honorários contratuais cujo cedente é',
      '',
    ],
    [
      'bem como correspondente a 30% (trinta por cento) do valor do presente precatório, onde figura como cedente',
      ', respectivamente',
    ],
  ])('a parte do advogado na mesma frase: %s', (ligacao, fim) => {
    const l = lerPublicacoes([
      inclusao(),
      pub('2026-03-12', [
        `Às fls. 35/38, o ${FUNDO} informou acerca da celebração do Termo de Cessão, correspondente a 70% (setenta por cento) do valor do presente precatório, no qual figura como cedente ${CREDORA}, ${ligacao} ${ADVOGADO}${fim}.`,
        ordem(`${CREDORA} e ${ADVOGADO}`, FUNDO),
      ]),
    ]);
    expect(l).toMatchObject({ situacao: 'credor_vendeu', pctCredor: 70, pctOutros: 30 });
    expect(l.vendas.map((v) => v.vendedor)).toEqual([CREDORA, ADVOGADO]);
  });

  it('credor e advogado venderam na mesma decisão', () => {
    const l = lerPublicacoes([
      inclusao(),
      pub('2026-03-12', [
        `Às fls. 18/19, o ${FUNDO} informou acerca da celebração de Escritura de Cessão, correspondente a 80% (oitenta por cento) do valor do presente precatório, onde figura como cedente ${CREDORA}, bem como o correspondente a 20% (vinte por cento) do valor do presente precatório, onde figura como cedente ${ADVOGADO}.`,
        ordem(`${CREDORA} e ${ADVOGADO}`, FUNDO),
      ]),
    ]);
    expect(l).toMatchObject({ situacao: 'credor_vendeu', pctCredor: 80, pctOutros: 20 });
    expect(l.vendas.map((v) => v.quem)).toEqual(['credor', 'advogado']);
  });

  it('credor e advogados juntos como um vendedor só', () => {
    const juntos = `${CREDORA}, Modelo Sociedade Individual de Advocacia e ${ADVOGADO}`;
    const l = lerPublicacoes([
      inclusao(),
      registro('2026-04-27', juntos, FUNDO, '100% (cem por cento)'),
    ]);
    expect(l).toMatchObject({ situacao: 'credor_vendeu', pctCredor: 100 });
  });
});

describe('contas', () => {
  it('a mesma venda repetida em várias publicações é uma só', () => {
    const l = lerPublicacoes([
      registro('2026-03-12', CREDORA),
      pub('2026-05-20', [
        trata,
        relato(CREDORA, FUNDO).replace(
          /\.$/,
          ', o que foi deferido consoante decisão de fls. 40/42.',
        ),
        relato(ADVOGADO, 'Beta Securitizadora S.A.', '20% (vinte por cento)'),
        ordem(ADVOGADO, 'Beta Securitizadora S.A.'),
      ]),
    ]);
    expect(l.vendas).toHaveLength(2);
    expect(l).toMatchObject({ pctCredor: 80, pctOutros: 20 });
  });

  it('duas partes diferentes do mesmo credor somam', () => {
    const l = lerPublicacoes([
      registro('2026-01-12', CREDORA, FUNDO, '50% (cinquenta por cento)'),
      registro(
        '2026-03-12',
        CREDORA,
        'Beta Securitizadora S.A.',
        '29,5% (vinte e nove e meio por cento)',
      ),
    ]);
    expect(l.pctCredor).toBe(79.5);
  });

  it('a mesma parte vendida duas vezes não passa de 100', () => {
    const l = lerPublicacoes([
      registro('2026-01-12', CREDORA),
      registro('2026-03-12', CREDORA, 'Beta Securitizadora S.A.'),
    ]);
    expect(l.pctCredor).toBe(80);
  });

  it('quem comprou e vendeu de novo aparece, mas não soma', () => {
    const l = lerPublicacoes([
      inclusao(),
      pub('2026-03-12', [
        `Às fls. 27/29, o ${FUNDO} informou acerca da celebração do Termo de Cessão, correspondente a 80% (oitenta por cento) do valor do presente precatório, no qual figura como cedente ${CREDORA}, primeiramente, para Beta Companhia Securitizadora. E, sucessivamente de Beta Companhia Securitizadora para ${FUNDO}.`,
        `Ante o exposto, DEFIRO o pedido, determinando à Diretoria de Precatórios que registre a cessão dos créditos de ${CREDORA} para Beta Companhia Securitizadora, e sucessivamente de Beta Companhia Securitizadora para ${FUNDO} fazendo constar a informação na lista.`,
      ]),
    ]);
    expect(l).toMatchObject({ situacao: 'credor_vendeu', pctCredor: 80, pctOutros: null });
    expect(l.vendas).toMatchObject([
      { quem: 'credor', comprador: 'Beta Companhia Securitizadora' },
      { quem: 'outro', vendedor: 'Beta Companhia Securitizadora', comprador: FUNDO },
    ]);
  });

  it('decisão que retifica a porcentagem vale mais', () => {
    const l = lerPublicacoes([
      registro('2026-03-12', CREDORA),
      pub('2026-05-02', [
        'Por fim, retifico a decisão de fls. 52/53 no tocante ao percentual do precatório cedido, qual seja, 70% (setenta por cento), conforme termo de cessão.',
      ]),
    ]);
    expect(l).toMatchObject({ situacao: 'credor_vendeu', pctCredor: 70 });
  });
});

describe('só o advogado vendeu', () => {
  it('advogado citado no destaque dos honorários', () => {
    const l = lerPublicacoes([
      inclusao(),
      registro('2026-03-12', ADVOGADO, FUNDO, '20% (vinte por cento)'),
    ]);
    expect(l).toMatchObject({ situacao: 'so_advogado', pctCredor: null, pctOutros: 20 });
    expect(l.vendas).toMatchObject([{ quem: 'advogado', vendedor: ADVOGADO, percentual: 20 }]);
  });

  it('parte dos honorários: vale a porcentagem do precatório inteiro', () => {
    const banca = 'Modelo Sociedade Individual de Advocacia';
    const l = lerPublicacoes([
      inclusao(),
      pub('2026-03-12', [
        `Às fls. 18/22, o ${FUNDO} informou acerca da celebração de Escritura de Cessão, correspondente a 100% (cem por cento) do valor do destaque de honorários do presente precatório de ${banca}, ora cedente, equivalente à 20% (vinte por cento) do total deste precatório.`,
        ordem(banca, FUNDO),
      ]),
    ]);
    expect(l).toMatchObject({ situacao: 'so_advogado', pctOutros: 20 });
    expect(l.vendas).toMatchObject([{ vendedor: banca, quem: 'advogado' }]);
  });

  it('o Tribunal negou o registro da venda do advogado', () => {
    const l = lerPublicacoes([
      inclusao(),
      pub('2026-04-23', [
        relato(ADVOGADO, FUNDO, '20% (vinte por cento)'),
        'Ante o exposto, INDEFIRO o pedido de cessão de fls. 25/30.',
      ]),
    ]);
    expect(l).toMatchObject({ situacao: 'so_advogado', pctOutros: null });
    expect(l.motivo).toMatch(/não registrou/);
  });

  it('dois pedidos e uma decisão só do advogado: o outro pode ser o credor', () => {
    expect(
      situacao(
        inclusao(),
        pedido('2026-02-01'),
        pedido('2026-02-20'),
        registro('2026-03-12', ADVOGADO, FUNDO, '20% (vinte por cento)'),
      ),
    ).toBe('em_analise');
  });

  it('depois do advogado, um pedido sem nome: pode ser o credor', () => {
    expect(
      situacao(
        inclusao(),
        registro('2026-03-12', ADVOGADO, FUNDO, '20% (vinte por cento)'),
        pedido('2026-06-01'),
      ),
    ).toBe('em_analise');
  });
});

describe('em análise', () => {
  it('pediram o registro e ninguém decidiu', () => {
    const l = lerPublicacoes([
      inclusao(),
      pedido(
        '2026-12-10',
        `Credora: ${CREDORA} - Devedor: Estado de Alagoas - Terceiro I: ${FUNDO}`,
      ),
    ]);
    expect(l).toMatchObject({ situacao: 'em_analise', trechoEm: '2026-12-10', pctCredor: null });
    expect(l.vendas).toMatchObject([{ comprador: FUNDO, vendedor: null, quem: 'nao_diz' }]);
  });

  it('cabeçalho com vendedor e comprador ainda é só pedido', () => {
    const cabecalho = `Cedente: ${CREDORA} - Cessionári: ${FUNDO} - Devedor: Estado de Alagoas`;
    expect(situacao(inclusao(), pedido('2026-12-10', cabecalho))).toBe('em_analise');
  });
});

describe('conferir', () => {
  const conferir = (...pubs: Parameters<typeof lerPublicacoes>[0]) => {
    const l = lerPublicacoes(pubs);
    expect(l.situacao).toBe('conferir');
    expect(l.motivo).toBeTruthy();
    return l;
  };

  it('fala de venda fora do padrão', () => {
    const frase = 'Oficie-se ao fundo de investimento sobre os valores deste crédito.';
    expect(conferir(inclusao(), pub('2026-01-05', [frase, 'Cumpra-se.'])).trecho).toBe(frase);
  });

  it('publicação sem texto, ou só com o cabeçalho, não vira "sem sinal"', () => {
    conferir(inclusao(), { dataDisponibilizacao: '2026-01-05', texto: '' });
    conferir({
      dataDisponibilizacao: '2026-01-05',
      texto: `DESPACHO Nº 1234567-11.2025.8.02.9003 - Precatório - Credora: ${CREDORA} - Devedor: Estado de Alagoas`,
    });
  });

  it('um fundo aparece no cabeçalho e o texto não explica', () => {
    const cabecalho = `Credora: ${CREDORA} - Devedor: Estado de Alagoas - Terceiro I: ${FUNDO}`;
    const l = conferir(inclusao(), pub('2026-01-05', ['Cumpra-se.'], { cabecalho }));
    expect(l.motivo).toContain(FUNDO);
  });

  it('o Tribunal negou o registro da venda do credor', () => {
    const l = conferir(
      inclusao(),
      pub('2026-04-23', [
        relato(CREDORA, FUNDO),
        'Ante o exposto, INDEFIRO o pedido de fls. 25/30, considerando que a cessão de crédito de precatórios somente deverá ser realizada através de Escritura Pública.',
      ]),
    );
    expect(l.motivo).toMatch(/negou/);
    expect(l.pctCredor).toBeNull();
  });

  it('registra uma venda e nega outra no mesmo parágrafo: vale a registrada', () => {
    const l = lerPublicacoes([
      inclusao(),
      pub('2026-04-23', [
        relato(CREDORA, GAMA),
        relato(CREDORA, FUNDO),
        `Ante o exposto, DEFIRO o pedido de fls. 25/30, para que se registre a cessão dos créditos de ${CREDORA} para o ${FUNDO}, fazendo constar o percentual de 80%. Ao passo que INDEFIRO o pedido de fls. 21/23.`,
      ]),
    ]);
    expect(l.situacao).toBe('credor_vendeu');
    expect(l.vendas.map((v) => v.comprador)).toContain(FUNDO);
  });

  it('defere outra coisa e nega a venda do credor: não vira vendida', () => {
    const l = conferir(
      inclusao(),
      pub('2026-04-23', [
        relato(CREDORA, FUNDO),
        `DEFIRO a habilitação do advogado. Quanto ao registro da cessão dos créditos de ${CREDORA} para o ${FUNDO}, INDEFIRO, considerando a falta de escritura pública.`,
      ]),
    );
    expect(l.motivo).toMatch(/negou/);
  });

  it.each([
    ', ao passo que INDEFIRO o pedido de fls. 40.',
    '. Ao passo que INDEFIRO o de fls. 40.',
  ])('registra uma e nega outra na mesma decisão ("%s"): o comprador sai limpo', (fim) => {
    const l = lerPublicacoes([
      inclusao(),
      pub('2026-04-23', [
        relato(CREDORA, FUNDO),
        `DEFIRO o registro da cessão dos créditos de ${CREDORA} para o ${FUNDO}${fim}`,
      ]),
    ]);
    expect(l.situacao).toBe('credor_vendeu');
    expect(l.vendas.map((v) => v.comprador)).toEqual([FUNDO]);
  });

  it('negado e depois registrado vale o registro', () => {
    expect(
      situacao(
        pub('2026-04-23', [
          relato(CREDORA, FUNDO),
          'Ante o exposto, INDEFIRO o pedido de cessão de fls. 25/30.',
        ]),
        registro('2026-06-10', CREDORA),
      ),
    ).toBe('credor_vendeu');
  });

  it('registrou a venda do credor e depois voltou atrás', () => {
    const l = conferir(
      inclusao(),
      registro('2026-04-29', CREDORA),
      pub('2026-09-09', [
        'Chamo o feito à ordem para tornar sem efeito a decisão de fls. 50/52.',
        relato(ADVOGADO, FUNDO, '20% (vinte por cento)'),
        ordem(ADVOGADO, FUNDO),
      ]),
    );
    expect(l.motivo).toMatch(/voltou atrás/);
    expect(l).toMatchObject({ pctCredor: null, pctOutros: 20 });
  });

  it('desistiram do registro', () => {
    const l = conferir(
      inclusao(),
      pedido('2026-04-27'),
      pub('2026-08-04', [
        'Do exame dos autos, verifica-se a desistência do pleito de registro de cessão de crédito protocolado nas fls. 40/41.',
      ]),
    );
    expect(l.trecho).toMatch(/desistência/);
  });

  it('quem vendeu não é o credor nem o advogado', () => {
    const l = conferir(inclusao(), registro('2026-03-12', 'Pedro Terceiro de Souza'));
    expect(l.motivo).toContain('Pedro Terceiro de Souza');
    expect(l.vendas).toMatchObject([{ quem: 'outro' }]);
  });

  it('nome do devedor no lugar de quem vendeu', () => {
    const vinte = '20% (vinte por cento)';
    const l = conferir(inclusao(), registro('2026-03-12', 'Estado de Alagoas', FUNDO, vinte));
    expect(l.motivo).toMatch(/devedor/);
    expect(l.pctOutros).toBeNull();
  });

  it('o advogado não vende mais da metade: pode ser a parte do credor', () => {
    const l = conferir(inclusao(), registro('2026-03-12', ADVOGADO));
    expect(l.motivo).toContain('mais da metade');
  });

  it('voltou atrás na venda do credor e registrou a do advogado', () => {
    const l = conferir(
      inclusao(),
      registro('2026-04-29', CREDORA),
      pub('2026-09-09', [
        'Torno sem efeito a decisão de fls. 50/52.',
        relato(ADVOGADO, FUNDO, '20% (vinte por cento)'),
        ordem(ADVOGADO, FUNDO),
      ]),
    );
    expect(l.motivo).toMatch(/registrou a do advogado/);
  });

  it('a lei citada não esconde a venda contada na frase seguinte', () => {
    const p =
      'Em caso de cessão de crédito, o pedido deve vir com escritura pública. A empresa Beta adquiriu este crédito.';
    conferir(inclusao(), pub('2026-01-05', [p]));
  });

  it.each([
    'Defiro a substituição do polo ativo por Pedro Terceiro de Souza.',
    'Anote-se a transferência da titularidade do crédito.',
    'Intime-se o novo titular do crédito.',
    'A empresa Beta ficou sub-rogada nos direitos da parte.',
  ])('venda contada com outras palavras: %s', (frase) => {
    conferir(inclusao(), pub('2026-01-05', [frase]));
  });

  it('o nome do credor numa frase de venda ao lado da venda do advogado', () => {
    const solta = `Oficie-se à empresa Beta, que adquiriu a parte de ${CREDORA}.`;
    const l = conferir(
      inclusao(),
      pub('2026-03-12', [
        relato(ADVOGADO, FUNDO, '20% (vinte por cento)'),
        ordem(ADVOGADO, FUNDO),
        solta,
        'Cumpra-se.',
      ]),
    );
    expect(l.trecho).toBe(solta);
  });

  it('a resposta foi que não há venda', () => {
    const l = conferir(
      inclusao(),
      pub('2026-02-02', ['O advogado esclareceu que não há cessão de crédito neste precatório.']),
    );
    expect(l.motivo).toMatch(/não existe/);
  });

  it('o crédito passou para outra pessoa: herança ou venda', () => {
    const l = conferir(
      inclusao(),
      pub('2026-02-02', ['Por fim, aguarde-se a sucessão de credores do presente precatório.']),
    );
    expect(l.motivo).toMatch(/herança ou venda/);
    expect(l.avisos).toEqual([]);
  });

  it('o credor do cabeçalho mudou sem explicação', () => {
    const cabecalho = 'Credora: ANA MODELO DE LIMA - Devedor: Estado de Alagoas';
    const l = conferir(inclusao(), pub('2026-01-05', ['Cumpra-se.'], { cabecalho }));
    expect(l.credor).toBe('ANA MODELO DE LIMA');
    expect(l.motivo).toContain(CREDORA);
  });

  it('publicação de uma vara, sem o cabeçalho do precatório', () => {
    const l = conferir({
      dataDisponibilizacao: '2026-01-05',
      texto: `ADV: ${ADVOGADO} (OAB 99999/AL) - Processo 1234567-51.2025.8.02.0001 - Cumprimento de sentença - Autora: ${CREDORA} - Intime-se a parte para manifestação em 15 dias.`,
    });
    expect(l.motivo).toMatch(/vara/);
  });

  it.each([
    'Homologo o acordo direto celebrado com o Estado de Alagoas.',
    'Defiro a compensação do crédito com débitos tributários da parte.',
    'Proceda-se ao cancelamento do presente precatório.',
  ])('outro destino para o crédito: %s', (frase) => {
    expect(conferir(inclusao(), pub('2026-02-02', [frase, 'Cumpra-se.'])).trecho).toBe(frase);
  });

  it('80% "preservados os honorários" é a parte do credor, mesmo com outro nome', () => {
    const l = conferir(
      inclusao(),
      pub('2026-04-23', [
        `Às fls. 28/30, o ${FUNDO} informou acerca da celebração do Termo de Cessão, correspondente a 80% (oitenta por cento) do valor do presente precatório, preservados os honorários advocatícios, no qual figura como cedente Pedro Exemplo Herdeiro.`,
        `Ante o exposto, DEFIRO o pedido de fls. 28/30, determinando que registre a cessão dos créditos de Pedro Exemplo Herdeiro para o ${FUNDO}.`,
      ]),
    );
    expect(l.motivo).toMatch(/Pedro Exemplo Herdeiro/);
  });

  it.each([
    `Verifica-se que não há cessão anterior registrada, razão pela qual defiro o registro da cessão em favor do ${FUNDO}.`,
    `Havendo a cessão de crédito sido homologada pelo juízo de origem, registre-se em favor do ${FUNDO}.`,
    `Verifica-se que não há cessão anterior registrada, razão pela qual DEFIRO o pedido, determinando que registre a cessão dos créditos de ${CREDORA} para o ${FUNDO}.`,
    'A credora vendeu o seu crédito à empresa Beta Ativos Ltda.',
    'A credora alienou seu crédito à empresa Beta, conforme escritura de fls. 20.',
    'Junte-se a escritura de alienação do precatório à empresa Beta.',
    'Foi transferido o crédito à empresa Beta.',
    'Não há cessão anterior, motivo pelo qual determino o registro da cessão de fls. 20 em favor de Beta Negócios Ltda.',
    'Vedada a cessão por instrumento particular, Beta juntou a escritura pública da cessão.',
    'Em razão do Termo de Cessão firmado com Beta, fica vedada nova cessão.',
  ])('venda contada de outro jeito nunca sai como "sem sinal": %s', (texto) => {
    expect(['conferir', 'em_analise']).toContain(
      situacao(inclusao(), pub('2026-04-23', [texto, 'Cumpra-se.'])),
    );
  });

  it('a do advogado entendida não esconde a do credor na mesma publicação', () => {
    const doAdvogado = [
      relato(ADVOGADO, FUNDO, '20'),
      `Ante o exposto, DEFIRO o pedido, determinando que registre a cessão dos créditos de ${ADVOGADO} para o ${FUNDO}`,
    ];
    expect(situacao(inclusao(), pub('2026-04-23', [doAdvogado[0]!, `${doAdvogado[1]}.`]))).toBe(
      'so_advogado',
    );
    for (const fim of [
      `. A parte credora também cedeu sua parte ao ${GAMA}.`,
      `; registre a cessão dos créditos da parte credora para o ${GAMA}.`,
    ])
      expect(situacao(inclusao(), pub('2026-04-23', [doAdvogado[0]!, doAdvogado[1] + fim]))).toBe(
        'conferir',
      );
    // Frase de praxe: o credor aparece, e não vendendo.
    const praxe = 'Os credores dos honorários advocatícios mantiveram-se silentes sobre a cessão.';
    expect(
      situacao(inclusao(), pub('2026-04-23', [doAdvogado[0]!, `${doAdvogado[1]}.`, praxe])),
    ).toBe('so_advogado');
  });

  it('o Tribunal repete a venda do advogado: o pedido novo continua em aberto', () => {
    const doAdvogado = (data: string) => registro(data, ADVOGADO, FUNDO, '20% (vinte por cento)');
    const antes = [inclusao(), pedido('2026-03-01'), doAdvogado('2026-04-01')];
    expect(situacao(...antes, doAdvogado('2026-08-05'))).toBe('so_advogado');
    expect(situacao(...antes, pedido('2026-07-21'), doAdvogado('2026-08-05'))).toBe('em_analise');
  });

  it('lê "100 (cem por cento)" sem o sinal de %', () => {
    const l = lerPublicacoes([registro('2026-11-05', CREDORA, FUNDO, '100 (cem por cento)')]);
    expect(l.vendas[0].percentual).toBe(100);
    const decimal = lerPublicacoes([
      registro('2026-11-05', CREDORA, FUNDO, '0,80 (oitenta por cento)'),
    ]);
    expect(decimal.vendas[0].percentual).toBeNull();
  });

  it('a ordem sem o "fazendo" não gruda a frase no comprador', () => {
    const torta = pub('2026-09-14', [
      trata,
      relato(CREDORA, 'Pedro Comprador Exemplo'),
      ordem(CREDORA, 'Pedro Comprador Exemplo').replace(', fazendo constar', ' constar'),
    ]);
    expect(lerPublicacoes([torta]).vendas).toMatchObject([
      { comprador: 'Pedro Comprador Exemplo' },
    ]);
  });

  it('pedido em aberto em que o Tribunal só falou dos honorários avisa', () => {
    const honorarios = pub('2026-07-16', [
      'Intimem-se os credores cedentes e cessionários para fazerem a juntada do contrato de honorários advocatícios, para a realização do devido destaque, a títulos de honorários advocatícios contratuais, medida necessária para ser registrada a cessão do crédito a ser destacado.',
    ]);
    const l = lerPublicacoes([inclusao(), pedido('2026-05-12'), honorarios]);
    expect(l.situacao).toBe('em_analise');
    expect(l.motivo).toMatch(/só falou da parte do advogado/);

    // O mesmo, mas com o credor chamado de cedente em outro despacho.
    const doCredor = pub('2026-06-01', [
      `Intimem-se as partes para, no prazo de 15 (quinze) dias, apresentar o instrumento comprobatório da cessão de crédito formalizado por escritura pública relativo ao cedente ${CREDORA}.`,
    ]);
    const comCredor = lerPublicacoes([inclusao(), pedido('2026-05-12'), doCredor, honorarios]);
    expect(comCredor).toMatchObject({ situacao: 'em_analise', motivo: null });
  });

  describe('dois nomes de credor', () => {
    const com = (noTexto: string, cabecalho = CREDORA) =>
      lerPublicacoes([
        pub(
          '2026-05-08',
          [
            `Trata-se de requisição de pagamento de precatório expedida em favor de ${noTexto} contra o Estado de Alagoas, entidade subordinada ao regime geral.`,
          ],
          { cabecalho: `Credora: ${cabecalho} - Devedor: Estado de Alagoas` },
        ),
      ]);

    it.each([
      ['pessoas diferentes', 'Antônia Outra Pessoa', CREDORA],
      ['só o sobrenome igual', 'José Outro da Silva', CREDORA],
      ['só o primeiro nome diferente', 'Benedito Modelo Exemplo Neto', 'Ciro Modelo Exemplo Neto'],
    ])('%s: avisa', (_, noTexto, cabecalho) => {
      expect(com(noTexto, cabecalho)).toMatchObject({
        situacao: 'livre',
        motivo: expect.stringMatching(/dois nomes de credor/),
      });
    });

    it.each([
      ['igual com outra caixa', 'Maria Exemplo da Silva', CREDORA],
      ['uma letra trocada', 'Maria Exemplu da Silva', CREDORA],
      ['sigla trocada', 'XZW Exemplo de Bens Ltda', 'XWZ EXEMPLO DE BENS LTDA.'],
      ['nome partido', 'Fabiana Vila Modelo', 'FABIAN A VILA MODELO'],
      ['iniciais', 'José Carlos Modelo Lopes', 'JOSE C M LOPES'],
      ['inicial no meio', 'Maria J. S. dos Santos', 'MARIA JOSE SOARES DOS SANTOS'],
      ['s e z trocados', 'Luiz de Souza Melo', 'LUIS DE SOUSA MELO'],
      ['grafia antiga', 'Josefa Batista de Souza', 'JOSEPHA BAPTISTA DE SOUSA'],
      ['várias letras', 'Thiago Vítor Cavalcante', 'TIAGO VICTOR CAVALCANTI'],
      ['asterisco', '*', CREDORA],
      ['data no lugar do nome', '28/02/2025', CREDORA],
    ])('%s: não avisa', (_, noTexto, cabecalho) => {
      expect(com(noTexto, cabecalho)).toMatchObject({ situacao: 'livre', motivo: null });
    });
  });

  describe('conselho do Tribunal: "caso deseje a mudança de titularidade"', () => {
    const conselho = [
      'Ressalvo que, caso deseje a mudança de titularidade, pode fazê-lo por meio de cessão de crédito. Nesta caso, é necessário que esteja em conformidade com o regulamentado pela Resolução CNJ nº 303/2019, bem como nos termos da Resolução nº 21/2023, deste Tribunal de Justiça.',
      'Assim, deverá apresentar o instrumento comprobatório da cessão de crédito formalizado por escritura pública, sob pena de indeferimento.',
      'Ressalto que, nesta hipótese, apenas será liberado ao cessionário o valor líquido dos créditos, observando-se a necessidade de retenção dos eventuais tributos devidos pelo cedente, nos termos do art. 36, parágrafo único da Resolução CNJ nº 303/2019.',
    ];

    it('sozinho não é pedido de venda', () => {
      expect(situacao(inclusao(), pub('2025-10-01', [trata, ...conselho]))).toBe('livre');
    });

    it('com uma desistência ao lado, alguém precisa ler', () => {
      const desistencia = pub('2025-10-01', [
        'Em face do pedido retro de desistência da cessão de crédito, aguarde-se a disponibilidade de recursos.',
      ]);
      expect(situacao(inclusao(), pub('2025-10-01', [trata, ...conselho]), desistencia)).toBe(
        'conferir',
      );
    });

    it('uma frase a mais no parágrafo volta a contar', () => {
      const [ressalvo, assim, ressalto] = conselho;
      const comVenda = `${ressalvo} O credor cedeu o crédito ao ${FUNDO}.`;
      expect(situacao(inclusao(), pub('2025-10-01', [trata, comVenda, assim, ressalto]))).not.toBe(
        'livre',
      );
    });

    it('o "deverá apresentar" sem o conselho antes continua sendo pedido', () => {
      expect(situacao(inclusao(), pub('2025-10-01', [trata, conselho[1]]))).toBe('em_analise');
    });
  });

  it('uma desistência tira um pedido, não todos', () => {
    const desistiu = pub('2026-08-05', [
      'Do exame dos autos, verifica-se a desistência do pleito de registro de cessão de crédito protocolado nas fls. 40/41.',
    ]);
    const antes = [inclusao(), registro('2026-04-01', ADVOGADO, FUNDO, '20% (vinte por cento)')];
    expect(situacao(...antes, pedido('2026-07-01'), desistiu)).toBe('so_advogado');
    expect(situacao(...antes, pedido('2026-07-01'), pedido('2026-07-10'), desistiu)).toBe(
      'em_analise',
    );
  });

  it.each([
    'com exceção dos honorários contratuais',
    'ressalvando-se os honorários contratuais',
    'salvo os honorários contratuais',
    'não incluídos os honorários contratuais',
    'abatidos os honorários contratuais',
    'e dos honorários contratuais',
  ])('80%% "%s", sem dizer quem vendeu, nunca é só do advogado', (ressalva) => {
    const l = situacao(
      inclusao(),
      pub('2026-04-23', [
        `Às fls. 28/30, o ${FUNDO} informou acerca da celebração do Termo de Cessão, correspondente a 80% (oitenta por cento) do valor do presente precatório, ${ressalva}.`,
        'Cumpra-se.',
      ]),
    );
    expect(l).not.toBe('so_advogado');
    expect(l).not.toBe('livre');
  });

  it('lei sobre a correção do valor não é compensação de dívida', () => {
    const lei =
      'O valor será corrigido para fins de remuneração do capital e de compensação da mora, os precatórios seguem a taxa Selic.';
    expect(situacao(inclusao(), pub('2026-02-02', [lei, 'Cumpra-se.']))).toBe('livre');
  });

  it('a lei que cita cessão e penhora juntas não é venda', () => {
    const l = conferir(
      inclusao(),
      pub('2026-02-02', [
        'Defiro a penhora do crédito. Compete ao Presidente: III registrar a cessão e a penhora sobre o crédito do precatório.',
      ]),
    );
    expect(l.motivo).toMatch(/penhora/);
    // Só a lei, sem penhora nenhuma: nada a conferir.
    const lei =
      'Compete ao Presidente do Tribunal: III registrar a cessão e a penhora sobre o crédito do precatório.';
    expect(lerPublicacoes([inclusao(), pub('2026-02-02', [lei, 'Cumpra-se.'])])).toMatchObject({
      situacao: 'livre',
      avisos: [],
    });
  });

  it('penhora no crédito', () => {
    const l = conferir(
      inclusao(),
      pub('2026-02-02', ['Averbe-se a penhora no rosto dos autos determinada pela 2ª Vara.']),
    );
    expect(l.avisos).toEqual(['penhora']);
  });

  it('precatório pago', () => {
    const l = conferir(
      inclusao(),
      pub('2026-02-02', ['Verifica-se que o presente precatório foi integralmente quitado.']),
    );
    expect(l.avisos).toEqual(['pago']);
  });

  it.each([
    'Em caso de disponibilização de recursos, mantenham-se os valores caucionados até nova decisão.',
    'Determino que o valor da requisição seja caucionado até o fim do inventário.',
  ])('valor preso por ordem do Tribunal: %s', (frase) => {
    conferir(inclusao(), pub('2026-02-02', [frase]));
  });
});

describe('avisos', () => {
  it.each([
    'Quando efetuado o pagamento do precatório, expeça-se o alvará.',
    'Não há penhora registrada sobre o crédito.',
    'Aguarde-se a chegada do pagamento e a disponibilização dos recursos.',
  ])('não assusta à toa: %s', (frase) => {
    expect(lerPublicacoes([inclusao(), pub('2026-02-02', [frase])])).toMatchObject({
      situacao: 'livre',
      avisos: [],
    });
  });

  it('credor falecido avisa e não muda a situação', () => {
    const l = lerPublicacoes([
      pub('2026-05-08', [
        `Trata-se de requisição de pagamento de precatório expedida em favor do espólio de ${CREDORA} contra o Estado de Alagoas.`,
      ]),
    ]);
    expect(l).toMatchObject({ situacao: 'livre', avisos: ['falecimento'] });
  });
});

describe('nomes', () => {
  it('limpa artigos e fica com a grafia mais completa do mesmo fundo', () => {
    const curto = GAMA;
    const inteiro = 'Fundo de Investimento em Direitos Creditórios Não Padronizados Gama Brasil';
    const l = lerPublicacoes([
      inclusao(),
      registro('2026-03-12', CREDORA, curto),
      pub('2026-07-01', ['Cumpra-se.'], {
        cabecalho: `Cedente: ${CREDORA} - Cessionári: ${inteiro} - Devedor: Estado de Alagoas`,
      }),
    ]);
    expect(l.vendas).toMatchObject([{ comprador: curto }]);
  });

  it.each([
    ['Fundos de Investimentos em Direitos Creditórios Gama Brasil', GAMA],
    ['Fundo de Investimento Em Direitos Creditórios Não Padronizados NP Gama Brasil', GAMA],
    [
      'Gama Brasil Fundo de Investimento em Direitos Creditórios de Responsabilidade Limitada',
      'Gama Brasil Fundo de Investimento em Direitos Creditórios',
    ],
    [
      'Gama Brasil Fundo de Investimento em Direitos Creditórios - Responsabilidade Ilimitada',
      'Gama Brasil Fundo de Investimento em Direitos Creditórios',
    ],
    ['Gama Securitizadora S/A', 'Gama Securitizadora S.A.'],
    ['GAMA ATIVOS LTDA', 'GAMA ATIVOS LTDA.'],
    ['FUNDO GAMA FIDC', 'FUNDO GAMA FIDC'],
  ])('o mesmo comprador tem um nome só: %s', (escrito, esperado) => {
    const l = lerPublicacoes([inclusao(), registro('2026-03-12', CREDORA, escrito)]);
    expect(l.vendas[0].comprador).toBe(esperado);
  });

  it('nome com traço no meio fica inteiro', () => {
    const banca = 'Modelo Lima - Sociedade Individual de Advocacia';
    const cabecalho = `Credor: ${banca} - Devedor: Estado de Alagoas`;
    expect(lerPublicacoes([pub('2026-01-05', ['Cumpra-se.'], { cabecalho })]).credor).toBe(banca);
  });

  it('tira do nome a posição no processo', () => {
    const cabecalho = `Credora: ${CREDORA} (Litisconsorte Passivo) - Devedor: Estado de Alagoas`;
    expect(lerPublicacoes([pub('2026-01-05', ['Cumpra-se.'], { cabecalho })]).credor).toBe(CREDORA);
  });

  it('cabeçalho com outra palavra antes do nome: vale o nome do texto', () => {
    const cabecalho = `Credora: PLENÁRIO - ${CREDORA} - Devedor: Estado de Alagoas`;
    expect(lerPublicacoes([pub('2026-01-05', [trata], { cabecalho })]).credor).toBe(CREDORA);
  });

  it('nome de outro processo na ordem: vale o credor do relato', () => {
    const l = lerPublicacoes([
      inclusao(),
      pub('2026-03-12', [
        trata,
        relato(CREDORA, FUNDO),
        exame(CREDORA, FUNDO),
        ordem('Pedro Terceiro de Souza', FUNDO),
      ]),
    ]);
    expect(l.situacao).toBe('credor_vendeu');
    expect(l.vendas).toMatchObject([{ vendedor: CREDORA, percentual: 80 }]);
  });

  it('não corta a primeira letra de nome que começa com "A" ou "O"', () => {
    const l = lerPublicacoes([inclusao(), registro('2026-03-12', CREDORA, 'Olavo Exemplo Costa')]);
    expect(l.vendas[0].comprador).toBe('Olavo Exemplo Costa');
  });

  it('erro de digitação no nome da credora ainda é a credora', () => {
    expect(situacao(inclusao(), registro('2026-03-12', 'aria Exemplo da Silva'))).toBe(
      'credor_vendeu',
    );
  });

  it('nome de outro processo no relato: vale o nome da ordem', () => {
    const l = lerPublicacoes([
      inclusao(),
      pub('2026-03-12', [
        trata,
        relato('Pedro Terceiro de Souza', FUNDO),
        exame(CREDORA, FUNDO),
        ordem(CREDORA, FUNDO),
      ]),
    ]);
    expect(l.situacao).toBe('credor_vendeu');
    expect(l.vendas).toMatchObject([{ vendedor: CREDORA, percentual: 80 }]);
  });
});

it.each([
  ['ordem', `registre a cessão dos créditos de ${'A para B e de '.repeat(5000)}`],
  ['porcentagem', `${'correspondente a 80% '.repeat(5000)} informou a cessão`],
])('texto enorme e repetido não trava: %s', (_, texto) => {
  const inicio = performance.now();
  lerPublicacoes([pub('2026-01-05', [texto])]);
  expect(performance.now() - inicio).toBeLessThan(1500);
});

describe('resumoDaVenda', () => {
  it('conta a venda do credor numa frase', () => {
    const l = lerPublicacoes([inclusao(), registro('2026-03-12', CREDORA, 'FUNDO ALFA FIDC')]);
    expect(resumoDaVenda(l)).toBe('Credor vendeu 80% para FUNDO ALFA FIDC em 12/03/2026.');
  });

  it('porcentagem quebrada com vírgula', () => {
    const l = lerPublicacoes([
      registro('2026-03-12', CREDORA, 'FUNDO ALFA FIDC', '79,5% (setenta e nove e meio por cento)'),
    ]);
    expect(resumoDaVenda(l)).toContain('79,5%');
  });

  it('só o advogado', () => {
    const l = lerPublicacoes([
      inclusao(),
      registro('2026-03-12', ADVOGADO, 'FUNDO ALFA FIDC', '20% (vinte por cento)'),
    ]);
    expect(resumoDaVenda(l)).toBe(
      'Advogado vendeu 20% para FUNDO ALFA FIDC em 12/03/2026. Sem sinal de venda do credor.',
    );
  });

  it('em análise, sem venda e sem publicação', () => {
    expect(resumoDaVenda(lerPublicacoes([inclusao(), pedido('2026-12-10')]))).toBe(
      'Pediram ao Tribunal para registrar uma venda em 10/12/2026. Ainda sem decisão.',
    );
    expect(resumoDaVenda(lerPublicacoes([inclusao()]))).toBe(
      'O Diário fala do precatório e não fala de venda.',
    );
    expect(resumoDaVenda(lerPublicacoes([]))).toMatch(/não tem nada com esse número/);
  });
});
