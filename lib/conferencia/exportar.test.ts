import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { montarExcel, nomeDoExcel, type ItemExportado } from './exportar';
import type { ResumoConferencia, Venda } from './tipos';

const RESUMO: ResumoConferencia = {
  id: 'c1',
  nome: 'Lista de teste',
  status: 'pronta',
  criadaEm: '2026-12-28T12:00:00Z',
  // 23h em Maceió: o dia é 28, não 29.
  concluidaEm: '2026-12-29T02:00:00Z',
  criadaPor: null,
  total: { qtd: 3, soma: 350000.5 },
  porSituacao: {
    livre: { qtd: 2, soma: 250000.5 },
    credor_vendeu: { qtd: 1, soma: 100000 },
    erro: { qtd: 0, soma: 0 },
  },
};

const venda = (v: Partial<Venda> = {}): Venda => ({
  data: '2026-03-12',
  comprador: 'FUNDO ALFA FIDC',
  percentual: 80,
  quem: 'credor',
  vendedor: 'MARIA EXEMPLO DA SILVA',
  ...v,
});

const item = (i: Partial<ItemExportado> = {}): ItemExportado => ({
  id: 'i1',
  ordem: 0,
  numero: '99999990120258020001',
  origem: null,
  valor: 100000,
  orcamento: 2027,
  natureza: null,
  status: 'feito',
  situacao: 'credor_vendeu',
  motivo: null,
  credor: 'MARIA EXEMPLO DA SILVA',
  devedor: null,
  vendas: [venda()],
  pctCredor: 80,
  pctOutros: null,
  avisos: [],
  publicacoes: 3,
  ultimaPublicacao: '2026-03-12',
  trecho: null,
  trechoEm: null,
  consultadoEm: null,
  prospeccaoId: null,
  original: [],
  ...i,
});

/** Grava e abre de novo, como o Excel faria. */
function abrir(itens: ItemExportado[], colunas: string[] = []) {
  const livro = XLSX.read(montarExcel({ resumo: RESUMO, colunas, itens }), { cellNF: true });
  return { itens: livro.Sheets['Precatórios']!, resumo: livro.Sheets['Resumo']!, livro };
}
const linha = (aba: XLSX.WorkSheet, r: number) =>
  XLSX.utils.sheet_to_json<unknown[]>(aba, { header: 1, raw: false, defval: null })[r];

describe('o Excel preenchido', () => {
  it('a resposta vem primeiro e a planilha inteira depois, na ordem', () => {
    const { itens } = abrir([item({ original: ['12', 'texto da pessoa'] })], ['Ordem', 'Obs']);
    expect(linha(itens, 0)).toEqual([
      'Situação',
      'Credor',
      'Quem vendeu',
      'Quanto vendeu (%)',
      'Comprador',
      'Data da publicação',
      'O que conferir',
      'Avisos',
      'Precatório',
      'Ordem',
      'Obs',
    ]);
    expect(linha(itens, 1)).toEqual([
      'Credor já vendeu',
      'MARIA EXEMPLO DA SILVA',
      'Credor (MARIA EXEMPLO DA SILVA)',
      '80',
      'FUNDO ALFA FIDC',
      '12/03/2026',
      null,
      null,
      '9999999-01.2025.8.02.0001',
      '12',
      'texto da pessoa',
    ]);
    expect(itens['!autofilter']).toEqual({ ref: 'A1:K2' });
  });

  it('percentual e data são número e data de verdade, para filtrar e somar', () => {
    const { itens } = abrir([item()]);
    expect(itens.D2).toMatchObject({ t: 'n', v: 80 });
    expect(itens.F2).toMatchObject({ t: 'n', v: 46093, z: 'dd/mm/yyyy' });
  });

  it('várias vendas na mesma célula, separadas por ponto e vírgula', () => {
    const { itens } = abrir([
      item({
        vendas: [
          venda({ percentual: 33.33 }),
          venda({
            quem: 'advogado',
            vendedor: null,
            comprador: 'FUNDO BETA',
            percentual: null,
            data: '2026-04-05',
          }),
        ],
      }),
    ]);
    expect(linha(itens, 1)!.slice(2, 6)).toEqual([
      'Credor (MARIA EXEMPLO DA SILVA); Advogado',
      '33,33; -',
      'FUNDO ALFA FIDC; FUNDO BETA',
      '12/03/2026; 05/04/2026',
    ]);
  });

  it.each([
    ['Honorários (%)', false],
    ['Honorários (20%)', true],
    ['Total de parcelas', false],
    ['Total de parcelas pagas', false],
    ['Valor das parcelas', true],
    ['Valor total dos precatórios', true],
    ['Total dos processos (R$)', true],
  ])('"%s" é dinheiro? %s', (titulo, dinheiro) => {
    const { itens } = abrir([item({ original: [1000] })], [titulo]);
    expect(/R\$/.test(String(itens.J2?.z))).toBe(dinheiro);
  });

  it('sem venda: as colunas da venda ficam vazias; avisos e motivo aparecem', () => {
    const { itens } = abrir([
      item({
        situacao: 'conferir',
        vendas: [],
        motivo: 'Fala em pagamento.',
        avisos: ['pago', 'penhora'],
        trechoEm: '2026-05-01',
      }),
    ]);
    expect(linha(itens, 1)!.slice(0, 8)).toEqual([
      'Conferir',
      'MARIA EXEMPLO DA SILVA',
      null,
      null,
      null,
      '01/05/2026',
      'Fala em pagamento.',
      'Fala em pagamento; Tem penhora',
    ]);
  });

  it('quem ainda não tem resposta diz isso, em vez de sair em branco', () => {
    const vazio = { situacao: null, vendas: [], credor: null };
    const { itens } = abrir([
      item({ ...vazio, status: 'pendente' }),
      item({ ...vazio, status: 'erro' }),
    ]);
    expect([linha(itens, 1)![0], linha(itens, 2)![0]]).toEqual([
      'Ainda não consultado',
      'Não deu para consultar',
    ]);
  });

  it('dinheiro com centavos, também quando veio escrito; ano continua ano', () => {
    const { itens } = abrir(
      [
        item({ valor: 1234.5, original: [1234.5, 2027, '10/01/2025', 1000] }),
        item({ valor: 99.9, original: ['R$ 99,90', 2028, '31/02/2025', 7] }),
      ],
      ['Total devido', 'Ano', 'Expedido em', 'Valor original'],
    );
    expect(itens.J2).toMatchObject({ t: 'n', v: 1234.5, w: 'R$ 1,234.50' });
    expect(itens.J3).toMatchObject({ t: 'n', v: 99.9, w: 'R$ 99.90' });
    expect(itens.K2).toMatchObject({ t: 'n', v: 2027, w: '2027' });
    expect(itens.L2).toMatchObject({ t: 'n', w: '10/01/2025' });
    // 31 de fevereiro não existe: fica como a pessoa escreveu.
    expect(itens.L3).toMatchObject({ t: 's', v: '31/02/2025' });
    expect(itens.M3).toMatchObject({ v: 7, w: 'R$ 7.00' });
  });

  it.each(['=1+1', '+55', '-2', '@SOMA(A1)', '=HYPERLINK("http://x")'])(
    'texto %s nunca vira fórmula',
    (perigo) => {
      const { itens } = abrir([item({ credor: perigo, original: [perigo] })], ['Obs']);
      for (const c of [itens.B2, itens.J2]) {
        expect(c).toMatchObject({ t: 's', v: perigo });
        expect(c.f).toBeUndefined();
      }
    },
  );

  it('texto enorme é cortado no limite do Excel em vez de derrubar o arquivo', () => {
    const { itens } = abrir([item({ original: ['x'.repeat(40_000)] })], ['Obs']);
    expect(String(itens.J2.v)).toHaveLength(32_767);
  });

  it('a aba Resumo tem quantidade, soma e o aviso dos limites', () => {
    const { resumo, livro } = abrir([item()]);
    expect(livro.SheetNames).toEqual(['Precatórios', 'Resumo']);
    const linhas = XLSX.utils.sheet_to_json<unknown[]>(resumo, { header: 1, raw: false });
    expect(linhas).toEqual(
      expect.arrayContaining([
        ['Lista', 'Lista de teste'],
        ['Conferida em', '28/12/2026'],
        ['Situação', 'Linhas', 'Valor'],
        ['Sem sinal de venda', '2', 'R$ 250,000.50'],
        ['Credor já vendeu', '1', 'R$ 100,000.00'],
        ['Total', '3', 'R$ 350,000.50'],
        ['A venda feita só no papel, sem avisar o Tribunal, não aparece aqui.'],
      ]),
    );
    expect(linhas.flat()).not.toContain('Não deu para consultar');
  });
});

describe('nomeDoExcel', () => {
  it.each([
    ['Lista TJAL (nova).xlsx', 'lista-tjal-nova-conferida-2026-12-28.xlsx'],
    ['Precatórios "à venda"\r\nX: y', 'precatorios-a-venda-x-y-conferida-2026-12-28.xlsx'],
    ['../../etc/passwd', 'etc-passwd-conferida-2026-12-28.xlsx'],
    ['***', 'lista-conferida-2026-12-28.xlsx'],
  ])('%j', (nome, arquivo) => {
    expect(nomeDoExcel(nome, '2026-12-28')).toBe(arquivo);
  });
});
