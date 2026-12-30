import { describe, expect, it } from 'vitest';
import {
  devedorQueNaoCompra,
  classeDominante,
  classificarDevedor,
  devedoresProvaveis,
  estadoPeloNome,
  normalizarNome,
  soFiscalizaOuRepresenta,
} from './devedor-publico';

/**
 * Os casos abaixo não são inventados: são nomes de parte colhidos na varredura
 * real da RGT-95 (TRT19, TJAL e TRF5, em 2026-10-22), quando o Renato mandou
 * três nomes por WhatsApp pedindo pra achar os processos. É o conjunto que
 * mostra por que a triagem por devedor existe — dos 9 processos de uma das
 * pessoas, nenhum podia virar precatório.
 */

describe('classificarDevedor — partes reais do levantamento', () => {
  it('reconhece o Estado de Alagoas, que é o único prospect real do lote', () => {
    const r = classificarDevedor('ESTADO DE ALAGOAS');
    expect(r.classe).toBe('estadual');
    expect(r.comprado).toBe(true);
  });

  it('reconhece a União como o TRT19 escreve', () => {
    // No DJEN vem assim, com o órgão entre parênteses.
    const r = classificarDevedor('UNIÃO FEDERAL (AGU)');
    expect(r.classe).toBe('federal');
    expect(r.comprado).toBe(true);
  });

  it.each([
    'RESTAURANTE CASA DA PRAIA LTDA',
    'BITTENCOURT & CIA LTDA',
    'FEIJOADA DA GALEGA LTDA',
    'CLINICA DRA CARINA LISA LTDA',
    'CHAMA  -  COMPLEXO HOSPITALAR MANOEL ANDRE LTDA',
  ])('trata empresa privada como privado: %s', (nome) => {
    const r = classificarDevedor(nome);
    expect(r.classe).toBe('privado');
    expect(r.comprado).toBe(false);
  });

  it.each(['ARNALDO ALVES PINA FERREIRA', 'MARIA APARECIDA ALMEIDA SANTOS', 'CARINA ISABEL LISA'])(
    'trata pessoa física como privado: %s',
    (nome) => {
      expect(classificarDevedor(nome).classe).toBe('privado');
    },
  );

  it.each(['BANCO BRADESCO FINANCIAMENTOS SA', 'BANCO PAN SA', 'BANCO BMG S/A', 'BRASKEM S.A'])(
    'banco e empresa de capital aberto não viram prospect: %s',
    (nome) => {
      expect(classificarDevedor(nome).comprado).toBe(false);
    },
  );
});

describe('classificarDevedor — as armadilhas', () => {
  it('"União dos Palmares" é município de Alagoas, não a União', () => {
    // Apareceu no levantamento como "Vara do Trabalho de União dos Palmares".
    // Sem o lookahead, cairia em federal e viraria prospect falso.
    expect(classificarDevedor('MUNICIPIO DE UNIÃO DOS PALMARES').classe).toBe('municipal');
    expect(classificarDevedor('UNIÃO DOS PALMARES').classe).not.toBe('federal');
  });

  it('"Município de União" (PI) é municipal, apesar da palavra União', () => {
    // Marcador municipal roda antes das regras federais justamente por isto.
    expect(classificarDevedor('MUNICIPIO DE UNIÃO').classe).toBe('municipal');
  });

  it('municipal é detectado mas NÃO é comprado hoje', () => {
    // A esfera municipal está bloqueada no banco (trigger check_esfera_municipal).
    // Detectar e marcar como não-comprável é diferente de não detectar.
    const r = classificarDevedor('MUNICIPIO DE MACEIÓ');
    expect(r.classe).toBe('municipal');
    expect(r.comprado).toBe(false);
  });

  it('estatal não gera precatório — Banco do Brasil não é fazenda pública', () => {
    const r = classificarDevedor('BANCO DO BRASIL S.A');
    expect(r.classe).toBe('estatal');
    expect(r.comprado).toBe(false);
  });

  it('Correios é a exceção: estatal equiparada a fazenda pública', () => {
    // RE 220.906. Sem esta regra, um precatório real da ECT seria descartado.
    const r = classificarDevedor('EMPRESA BRASILEIRA DE CORREIOS E TELEGRAFOS');
    expect(r.classe).toBe('federal');
    expect(r.comprado).toBe(true);
  });

  it('acento e caixa não mudam a classificação', () => {
    // Os autos divergem entre si: o mesmo processo da Waldiria traz
    // "SIRQUEIRA" na 1ª instância e "SIQUEIRA" na 2ª.
    expect(classificarDevedor('estado de alagoas').classe).toBe('estadual');
    expect(classificarDevedor('Município de Maceió').classe).toBe('municipal');
    expect(normalizarNome('  José   da Silva ')).toBe('JOSE DA SILVA');
  });

  it('autarquia federal pelo conselho profissional', () => {
    expect(classificarDevedor('CONSELHO REGIONAL DE ENFERMAGEM DE ALAGOAS').classe).toBe('federal');
  });

  it('entes do master entes_devedores também casam pela heurística', () => {
    // Os dois exemplos que existem na tabela hoje.
    expect(classificarDevedor('Defensoria Pública do Estado de Alagoas (DPE-AL)').classe).toBe(
      'estadual',
    );
    expect(classificarDevedor('Agência Nacional de Energia Elétrica (ANEEL)').classe).toBe(
      'federal',
    );
  });
});

describe('devedoresProvaveis', () => {
  const P = (nome: string, polo: 'A' | 'P' | 'T') => ({ nome, polo });

  it('exclui a pessoa buscada e classifica o resto', () => {
    const r = devedoresProvaveis(
      [P('WALDIRIA MARIA SIQUEIRA AYRES', 'A'), P('ESTADO DE ALAGOAS', 'P')],
      'Waldiria Maria Siqueira Ayres',
    );
    expect(r).toHaveLength(1);
    expect(r[0].classe).toBe('estadual');
  });

  it('casa a pessoa buscada por prefixo, porque o nome dos autos é mais longo', () => {
    // Renato buscou "Maria Sofia de Oliveira"; nos autos é "...OLIVEIRA SANTOS".
    const r = devedoresProvaveis(
      [P('MARIA SOFIA DE OLIVEIRA SANTOS', 'A'), P('UNIÃO FEDERAL (AGU)', 'P')],
      'Maria Sofia de Oliveira',
    );
    expect(r.map((d) => d.classe)).toEqual(['federal']);
  });

  it('quando todo mundo vem no polo A, relaxa em vez de devolver vazio', () => {
    // Comum em 1ª instância: o DJEN lista intimados, não partes formais, e às
    // vezes marca todo mundo como ativo. Devolver vazio esconderia o devedor.
    const r = devedoresProvaveis(
      [P('MARIA ANTONIA DOS SANTOS', 'A'), P('RESTAURANTE CASA DA PRAIA LTDA', 'A')],
      'Maria Antonia dos Santos',
    );
    expect(r).toHaveLength(1);
    expect(r[0].nome).toBe('RESTAURANTE CASA DA PRAIA LTDA');
  });

  it('não duplica a mesma parte repetida em publicações diferentes', () => {
    const r = devedoresProvaveis(
      [P('ESTADO DE ALAGOAS', 'P'), P('Estado de Alagoas', 'P'), P('ESTADO DE ALAGOAS', 'T')],
      'Fulano',
    );
    expect(r).toHaveLength(1);
  });

  it('sem contraparte identificável devolve lista vazia', () => {
    // Acontece muito: publicação de 1ª instância só intima o advogado do autor.
    const r = devedoresProvaveis([P('WALDIRIA MARIA SIRQUEIRA AYRES', 'A')], 'Waldiria');
    expect(r).toEqual([]);
  });
});

describe('classeDominante', () => {
  it('o ente público manda num processo com devedor misto', () => {
    // Litisconsórcio passivo com Estado e empresa é prospect pelo Estado.
    const devedores = [
      classificarDevedor('CONSTRUTORA XYZ LTDA'),
      classificarDevedor('ESTADO DE ALAGOAS'),
    ];
    expect(classeDominante(devedores)).toBe('estadual');
  });

  it('federal ganha de estadual', () => {
    expect(
      classeDominante([classificarDevedor('ESTADO DE ALAGOAS'), classificarDevedor('UNIÃO')]),
    ).toBe('federal');
  });

  it('sem devedor identificado, assume privado em vez de inventar prospect', () => {
    expect(classeDominante([])).toBe('privado');
  });
});

describe('estadoPeloNome — dívida estadual só do Estado de Alagoas (Renato, 17/12/2026)', () => {
  it.each([
    'ESTADO DE ALAGOAS',
    'Estado de Alagoas',
    'ESTADO DE ALAGOAS PARA', // lixo da extração no fim: não é o Pará
    'Alagoas Previdência',
    'DETRAN/AL',
    'PGE - AL',
    'UNCISAL',
    'Universidade Estadual de Alagoas (UNEAL)',
    'Polícia Militar de Alagoas',
  ])('Alagoas: %s', (nome) => {
    expect(estadoPeloNome(nome)).toBe('alagoas');
  });

  it.each([
    'ESTADO DE BAHIA',
    'FAZENDA PúBLICA DO ESTADO DE SãO PAULO',
    'ESTADO DE RIO GRANDE',
    'ESTADO DE PARA VARA',
    'ESTADO DO PARANá',
    'DER-SP - DEPARTAMENTO DE ESTRADAS DE RODAGEM',
    'CONTROLADORIA-GERAL DO ESTADO (CGE/SC)',
  ])('outro estado: %s', (nome) => {
    expect(estadoPeloNome(nome)).toBe('outro');
  });

  it.each(['Estado', 'DETRAN', 'FAZENDA PUBLICA ESTADUAL', 'FUNDACAO PARA O VESTIBULAR', '', null])(
    'o nome não diz o estado: %s',
    (nome) => {
      expect(estadoPeloNome(nome)).toBeNull();
    },
  );
});

describe('autarquias de Alagoas e quem não é devedor (lista do TJAL, 17/12/2026)', () => {
  it.each([
    'ALAGOAS PREVIDÊNCIA',
    'AL PREVIDENCIA',
    'DEPARTAMENTO ESTADUAL DE TRÂNSITO DE ALAGOAS',
    'DEPARTAMENTO DE ESTRADAS DE RODAGEM DE ALAGOAS',
    'DER/AL',
    'UNCISAL',
    'UNEAL',
    'INSTITUTO DE TERRAS E REFORMA AGRÁRIA DE ALAGOAS - ITERAL',
    'AGÊNCIA DE DEFESA E INSPEÇÃO AGROPECUÁRIA DE ALAGOAS - ADEAL',
  ])('%s é estadual de Alagoas', (nome) => {
    expect(classificarDevedor(nome)).toMatchObject({ classe: 'estadual', comprado: true });
    expect(estadoPeloNome(nome)).toBe('alagoas');
  });

  it('a federal de Alagoas continua federal', () => {
    expect(classificarDevedor('UNIVERSIDADE FEDERAL DE ALAGOAS').classe).toBe('federal');
  });

  it('MP e Defensoria fiscalizam ou representam: nunca são quem paga', () => {
    expect(soFiscalizaOuRepresenta('MINISTÉRIO PÚBLICO DO ESTADO DE SÃO PAULO')).toBe(true);
    expect(soFiscalizaOuRepresenta('Defensoria Pública do Estado de São Paulo')).toBe(true);
    expect(soFiscalizaOuRepresenta('ESTADO DE SAO PAULO')).toBe(false);
    expect(soFiscalizaOuRepresenta(null)).toBe(false);
    expect(soFiscalizaOuRepresenta('PROCURADORIA-GERAL DE JUSTIÇA DO ESTADO DE SÃO PAULO')).toBe(
      true,
    );
    expect(soFiscalizaOuRepresenta('PROCURADORIA GERAL DO ESTADO DE ALAGOAS')).toBe(false);
  });
});

describe('nomes que pareciam órgão público (revisão de 17/12/2026)', () => {
  it.each([
    'DERCI MARIA DA SILVA',
    'DEREK SOUZA',
    'MARIA DER DA SILVA',
    'DERSA DESENVOLVIMENTO RODOVIARIO S/A',
  ])('%s não é o DER', (nome) => {
    expect(classificarDevedor(nome).classe).not.toBe('estadual');
  });

  it('sindicato, associação e federação são privados em qualquer posição do nome', () => {
    for (const nome of [
      'SINTEAL - SINDICATO DOS TRABALHADORES EM EDUCACAO DO ESTADO DE ALAGOAS',
      '1. ASSOCIACAO DOS MILITARES DO ESTADO DE ALAGOAS (AGRAVADO)',
      'FEDERACAO DOS TRABALHADORES NA AGRICULTURA DO ESTADO DE ALAGOAS - FETAG/AL',
      'APLB SINDICATO DOS TRAB EM EDUCACAO DO ESTADO DA BAHIA',
    ])
      expect(classificarDevedor(nome).classe, nome).toBe('privado');
  });

  it('entidade privada "do Estado de X" não é o Estado; saneamento é estatal', () => {
    for (const nome of [
      'CRUZ VERMELHA BRASILEIRA FILIAL DO ESTADO DO RIO GRANDE DO SUL',
      'SERVICO SOCIAL DO COMERCIO DO ESTADO DE ALAGOAS',
      'SESC',
      'SIND DOS SERV DO PODER JUDICIARIO DO ESTADO DA PARAIBA',
      'OBRA DE PROMOCAO DOS JOVENS DO ESTADO DO RIO DE JANEIRO',
    ])
      expect(classificarDevedor(nome).classe, nome).toBe('privado');
    expect(classificarDevedor('CIA DE SANEAMENTO BASICO DO ESTADO DE SAO PAULO').classe).toBe(
      'estatal',
    );
    expect(classificarDevedor('MUNICIPIO DA BARRA DE SAO MIGUEL').classe).toBe('municipal');
  });

  it('a numeração da lista do tribunal não atrapalha', () => {
    expect(classificarDevedor('1. ESTADO DO PIAUÍ (AGRAVANTE)').classe).toBe('estadual');
    expect(classificarDevedor('2. MUNICIPIO DE TESTE (AGRAVADO)').classe).toBe('municipal');
    expect(classificarDevedor('2) UNIÃO FEDERAL').classe).toBe('federal');
  });

  it('DER com a sigla do estado continua estadual, e diz o estado', () => {
    for (const nome of [
      'DER-AL',
      'DER/AL',
      'DER AL',
      'DER - SP',
      'DER (AL)',
      'DER(AL)',
      'DER DE ALAGOAS',
    ])
      expect(classificarDevedor(nome).classe).toBe('estadual');
    expect(estadoPeloNome('DER AL')).toBe('alagoas');
    expect(estadoPeloNome('DETRAN SP')).toBe('outro');
  });

  it('o INSS com o nome trocado continua federal', () => {
    for (const nome of [
      'INSTITUTO NACIONAL DE SEGURIDADE SOCIAL',
      'INSTITUTO NACIONAL DE SEGURO SOCIAL',
      'Instituto Nacional de Previdência Social',
    ])
      expect(classificarDevedor(nome), nome).toMatchObject({ classe: 'federal', motivo: 'INSS' });
  });

  it('empresa e sindicato não viram a União ou o Estado', () => {
    expect(classificarDevedor('VIACAO UNIAO LTDA').classe).toBe('privado');
    expect(
      classificarDevedor('SINDICATO DOS TRABALHADORES EM EDUCACAO DO ESTADO DE ALAGOAS - SINTEAL')
        .classe,
    ).toBe('privado');
  });
});

describe('devedorQueNaoCompra: Correios e CASAL (Renato, 30/12/2026)', () => {
  it.each([
    ['EMPRESA BRASILEIRA DE CORREIOS E TELEGRAFOS', 'correios'],
    ['Empresa Brasileira de Correios e Telégrafos (ECT), empresa pública federal', 'correios'],
    ['ECT', 'correios'],
    ['CASAL', 'casal'],
    ['Companhia de Saneamento do Estado de Alagoas - CASAL', 'casal'],
    // Outro devedor junto: quem lê decide.
    ['CORREIOS e UNIÃO FEDERAL', null],
    ['Estado de Alagoas e CASAL', null],
    // Parecidos que a RGT compra, e nomes vazios.
    ['ESTADO DE ALAGOAS', null],
    ['INSS', null],
    ['DEPARTAMENTO NACIONAL DE OBRAS CONTRA AS SECAS', null],
    ['INSPECTORIA FEDERAL', null],
    ['', null],
    [null, null],
  ])('%s: %s', (nome, esperado) => {
    expect(devedorQueNaoCompra(nome)).toBe(esperado);
  });
});
