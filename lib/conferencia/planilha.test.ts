import { describe, expect, it } from 'vitest';
import {
  extrairNumero,
  lerAba,
  lerAno,
  lerValor,
  melhorAba,
  montarLinhas,
  proximoPedaco,
  tempoEstimado,
} from './planilha';
import { LINHAS_POR_ENVIO, type LinhaPlanilha } from './tipos';

/** Número inventado com dígito verificador certo, já com máscara. */
function numero(seq: number, { ano = 2021, tribunal = '8.02', foro = '9003' } = {}) {
  const s = String(seq).padStart(7, '0');
  const resto = `${ano}${tribunal.replace('.', '')}${foro}`;
  const dv = BigInt(98) - (BigInt(`${s}${resto}00`) % BigInt(97));
  return `${s}-${String(dv).padStart(2, '0')}.${ano}.${tribunal}.${foro}`;
}
const digitos = (n: string) => n.replace(/\D/g, '');
const origem = (seq: number) => numero(seq, { ano: 2015, foro: '0001' });

const TITULOS_TJAL = [
  'Nº precatório',
  'Nº processo de origem',
  'Natureza',
  'Orçamento',
  'Valor atualizado (R$)',
  'Atualizado até',
  'Ativos no mesmo processo',
  'Soma do processo (R$)',
  'Credor (preencher)',
  'Observação',
];

/** O formato da lista do Tribunal de Alagoas. */
function listaTjal(): unknown[][] {
  const dia = new Date(2026, 10, 1);
  const linha = (n: string, o: string, ano: number, valor: number) => [
    n,
    o,
    'Alimentar',
    ano,
    valor,
    dia,
    1,
    valor,
    null,
    null,
  ];
  return [
    ['RGT Capital | Precatórios do Estado de Alagoas (regime geral)', null],
    ['Fonte: relação de precatórios pendentes, orçamentos de 2025 a 2029.', null],
    [null, null],
    TITULOS_TJAL,
    linha(numero(500001), origem(700001), 2026, 209500.1),
    // Dígitos grudados no fim, nos dois números.
    linha(`${numero(500002)}/01`, `${origem(700002)}/02`, 2027, 40000.25),
    // O mesmo precatório parcelado em cinco orçamentos.
    ...[2025, 2026, 2027, 2028, 2029].map((ano) =>
      linha(numero(500003), origem(700003), ano, 86100.33),
    ),
    [null, null, null, 'Total', 680102],
  ];
}

describe('lista do Tribunal de Alagoas', () => {
  const aba = lerAba('Ativos', listaTjal());
  const m = montarLinhas(aba, aba.proposta);

  it('acha os títulos embaixo do texto e cada coluna no lugar', () => {
    expect(aba.inicio).toBe(4);
    expect(aba.titulos).toEqual(TITULOS_TJAL);
    expect(aba.proposta).toEqual({ numero: 0, origem: 1, natureza: 2, orcamento: 3, valor: 4 });
  });

  it('mantém uma linha por ano e conta o parcelado uma vez só', () => {
    expect(m.linhas).toHaveLength(7);
    expect(m.linhasDeAlagoas).toBe(7);
    expect(m.precatorios).toBe(3);
    expect(m.linhas.slice(2).map((l) => l.orcamento)).toEqual([2025, 2026, 2027, 2028, 2029]);
    expect(new Set(m.linhas.slice(2).map((l) => l.numero)).size).toBe(1);
  });

  it('soma em centavos, sem erro de arredondamento', () => {
    expect(m.soma).toBe(680002);
  });

  it('tira os dígitos grudados e não troca precatório por processo de origem', () => {
    expect(m.linhas[1]).toMatchObject({
      numero: digitos(numero(500002)),
      origem: digitos(origem(700002)),
      valor: 40000.25,
      orcamento: 2027,
      natureza: 'Alimentar',
    });
  });

  it('devolve a linha como veio, com a data em texto', () => {
    expect(m.linhas[1].original).toEqual([
      `${numero(500002)}/01`,
      `${origem(700002)}/02`,
      'Alimentar',
      2027,
      40000.25,
      '01/11/2026',
      1,
      40000.25,
      null,
      null,
    ]);
  });

  it('conta o que ficou de fora e diz a linha da planilha', () => {
    expect(m.fora).toEqual({
      qtd: 1,
      cortados: 0,
      exemplos: [{ linha: 12, motivo: 'sem número' }],
    });
  });
});

describe('qual coluna é o número', () => {
  it('sem "precatório" no título, vale a coluna com mais números válidos', () => {
    const aba = lerAba('A', [
      ['Referência', 'CNJ', 'Valor'],
      [numero(1), numero(2), '10,00'],
      ['pasta 7', numero(3), '10,00'],
    ]);
    expect(aba.proposta.numero).toBe(1);
  });

  it('nunca propõe o processo de origem, mesmo sendo o único número', () => {
    const aba = lerAba('A', [
      ['Processo de origem', 'Valor'],
      [origem(1), 10],
    ]);
    expect(aba.proposta).toMatchObject({ numero: null, origem: 0, valor: 1 });
    expect(montarLinhas(aba, aba.proposta).linhas).toEqual([]);
  });

  it('precatório com número cortado pelo Excel não vira o processo ao lado', () => {
    const aba = lerAba('A', [
      ['Precatório', 'Processo'],
      [Number(digitos(numero(500001))), origem(1)],
      ['5,0000127202180E+18', origem(2)],
    ]);
    expect(aba.proposta).toMatchObject({ numero: 0, origem: 1 });
    const m = montarLinhas(aba, aba.proposta);
    expect(m.linhas).toEqual([]);
    expect(m.fora).toMatchObject({ qtd: 2, cortados: 2 });
  });

  it('"Valor do precatório" e "Credor do precatório" não são o número', () => {
    const aba = lerAba('A', [
      ['Credor do precatório', 'Valor do precatório', 'Nº do precatório'],
      ['MARIA EXEMPLO DA SILVA', 'R$ 1.234,56', numero(1)],
    ]);
    expect(aba.proposta).toMatchObject({ numero: 2, valor: 1 });
  });

  it('planilha sem título nenhum', () => {
    const aba = lerAba('A', [
      ['MARIA EXEMPLO DA SILVA', numero(1)],
      ['JOSE EXEMPLO', numero(2)],
    ]);
    expect(aba).toMatchObject({ inicio: 0, titulos: ['Coluna A', 'Coluna B'] });
    expect(aba.proposta.numero).toBe(1);
    expect(montarLinhas(aba, aba.proposta).linhas).toHaveLength(2);
  });

  it('título desconhecido em cima dos números não vira linha', () => {
    const aba = lerAba('A', [['Lista do mês'], [numero(1)], [numero(2)]]);
    expect(aba).toMatchObject({ inicio: 1, titulos: ['Lista do mês'] });
  });

  it('a troca feita pela pessoa vale', () => {
    const aba = lerAba('A', [
      ['Nº precatório', 'Outro número'],
      [numero(1), numero(2)],
    ]);
    const m = montarLinhas(aba, { ...aba.proposta, numero: 1 });
    expect(m.linhas[0].numero).toBe(digitos(numero(2)));
  });
});

describe('abas e tribunais', () => {
  it('escolhe a aba com mais precatórios', () => {
    const abas = [
      lerAba('Resumo', [
        ['Precatórios do Estado', null],
        ['Total', 3],
      ]),
      lerAba('Pequenos', [['Nº precatório'], [numero(1)]]),
      lerAba('Grandes', [['Nº precatório'], [numero(2)], [numero(3)]]),
    ];
    expect(melhorAba(abas)).toBe(2);
    expect(melhorAba([lerAba('Vazia', [])])).toBe(0);
  });

  it('outro tribunal vai junto, mas fora da conta de Alagoas', () => {
    const aba = lerAba('A', [
      ['Nº precatório', 'Valor'],
      [numero(1), 'R$ 100,10'],
      [numero(2, { tribunal: '4.05' }), 'R$ 900,00'],
    ]);
    expect(montarLinhas(aba, aba.proposta)).toMatchObject({
      precatorios: 1,
      linhasDeAlagoas: 1,
      outroTribunal: 1,
      soma: 100.1,
    });
  });

  it('sem "precatório" no título, o começo do número separa do processo de origem', () => {
    const linhas = [1, 2, 3].map((n) => [origem(700000 + n), numero(500000 + n), 1000]);
    // Uma célula vazia na coluna certa não pode virar o jogo.
    linhas[2]![1] = '' as never;
    for (const titulo of ['Requisitório', 'Número', 'EP', 'Nº Precatório/Ano']) {
      const aba = lerAba('A', [['Processo', titulo, 'Valor'], ...linhas]);
      expect(aba.proposta).toMatchObject({ numero: 1, origem: 0, valor: 2, orcamento: null });
      expect(montarLinhas(aba, aba.proposta).pareceOrigem).toBe(false);
      // Trocada à mão pela do processo de origem: avisa.
      expect(montarLinhas(aba, { ...aba.proposta, numero: 0 }).pareceOrigem).toBe(true);
    }
  });

  it('dois títulos falam em precatório: ganha o que traz o número dele', () => {
    const linhas = [1, 2, 3].map((n) => [origem(700000 + n), numero(500000 + n), 1000]);
    const aba = lerAba('A', [['Processo do precatório', 'Nº precatório', 'Valor'], ...linhas]);
    expect(aba.proposta).toMatchObject({ numero: 1, valor: 2 });
  });

  it('guarda no máximo 100 colunas', () => {
    const aba = lerAba('A', [
      ['Nº precatório', ...Array.from({ length: 120 }, (_, i) => `Extra ${i}`)],
      [numero(1), ...Array.from({ length: 120 }, () => 'x')],
    ]);
    expect(aba.titulos).toHaveLength(100);
    expect(montarLinhas(aba, aba.proposta).linhas[0].original).toHaveLength(100);
  });
});

describe('células', () => {
  it('número', () => {
    const n = numero(500001);
    expect(extrairNumero(n)).toBe(digitos(n));
    expect(extrairNumero(digitos(n))).toBe(digitos(n));
    expect(extrairNumero(`${n}123`)).toBe(digitos(n));
    expect(extrairNumero(`2ª parcela: ${n}`)).toBe(digitos(n));
    expect(extrairNumero(n.replace(/^0/, '1'))).toBeNull();
    expect(extrairNumero('0500001-10.2021')).toBeNull();
    expect(extrairNumero(Number(digitos(n)))).toBeNull();
    expect(extrairNumero(null)).toBeNull();
  });

  it.each([
    [1234.567, 1234.57],
    ['R$ 1.234,56', 1234.56],
    ['1.234.567,89', 1234567.89],
    ['1,234,567.89', 1234567.89],
    ['1234.5', 1234.5],
    ['1234,5', 1234.5],
    ['1.234', 1234],
    ['121810.727', 121810.73],
    ['0', 0],
    ['-10,00', null],
    ['a combinar', null],
    ['', null],
    [null, null],
    [5.0000127202180295e18, null],
  ])('valor %s', (entrada, esperado) => {
    expect(lerValor(entrada)).toBe(esperado);
  });

  it.each([
    [2027, 2027],
    ['2027', 2027],
    ['LOA 2027', 2027],
    ['01/07/2026', 2026],
    [new Date(2028, 0, 1), 2028],
    [46022, null],
    ['', null],
    [null, null],
  ])('ano %s', (entrada, esperado) => {
    expect(lerAno(entrada)).toBe(esperado);
  });
});

describe('envio', () => {
  const linha = (tamanho: number): LinhaPlanilha => ({
    numero: digitos(numero(1)),
    origem: null,
    valor: 1,
    orcamento: 2027,
    natureza: null,
    original: ['x'.repeat(tamanho)],
  });

  it('vai em pedaços do tamanho combinado e termina', () => {
    const linhas = Array.from({ length: LINHAS_POR_ENVIO + 5 }, () => linha(10));
    expect(proximoPedaco(linhas, 0)).toHaveLength(LINHAS_POR_ENVIO);
    expect(proximoPedaco(linhas, LINHAS_POR_ENVIO)).toHaveLength(5);
    expect(proximoPedaco(linhas, linhas.length)).toEqual([]);
  });

  it('planilha larga vai em pedaços menores, nunca vazios', () => {
    const linhas = Array.from({ length: 400 }, () => linha(4000));
    const pedaco = proximoPedaco(linhas, 0);
    expect(pedaco.length).toBeGreaterThan(0);
    expect(JSON.stringify(pedaco).length).toBeLessThan(1_000_000);
    expect(proximoPedaco([linha(900_000)], 0)).toHaveLength(1);
  });

  it.each([
    [1, 'cerca de 1 minuto'],
    [100, 'cerca de 6 minutos'],
    [1020, 'perto de 1 hora'],
    [2831, 'perto de 3 horas'],
  ])('tempo de %i', (n, esperado) => {
    expect(tempoEstimado(n)).toBe(esperado);
  });
});
