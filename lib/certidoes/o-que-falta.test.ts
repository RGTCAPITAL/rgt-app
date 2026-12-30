import { describe, expect, it } from 'vitest';
import { oQueFalta } from './o-que-falta';
import { situacaoDasCertidoes } from './situacao';
import {
  DOCUMENTOS_DA_CONSULTA,
  SEM_CADASTRO,
  SO_NO_SITE,
  type ConsultaFeita,
  type Uf,
} from './tipos';

const TJ_E_SERASA = [
  'certidao_civel_tj_estadual',
  'certidao_fiscal_tj',
  'certidao_criminal_tj',
  'serasa',
];

/** As certidões puxadas, cada uma com o seu PDF. */
const puxadas = (uf: Uf, linhas: Partial<ConsultaFeita>[]) => {
  const consultas = linhas.map((l, i) => ({
    id: `c-${i}`,
    consulta: 'trabalhista' as const,
    uf,
    status: 'pronta' as const,
    resultado: 'limpa' as const,
    resumo: 'Nada consta.',
    detalhes: [],
    emitida_em: null,
    valida_ate: '2027-06-22',
    erro: null,
    documento_ids: [`p1-${i}`, `p2-${i}`],
    created_at: '2026-12-29T10:00:00Z',
    concluida_em: '2026-12-29T10:01:00Z',
    criado_por: 'u-1',
    ...l,
  }));
  const tipos = ['certidao_civel_federal_1_grau', 'certidao_civel_federal_2_grau'];
  return situacaoDasCertidoes({
    consultas,
    arquivos: consultas.flatMap((c, i) =>
      c.status !== 'pronta'
        ? []
        : c.consulta === 'federal_civel'
          ? tipos.map((tipo, n) => ({ id: `p${n + 1}-${i}`, tipo, uploaded_at: c.concluida_em! }))
          : [
              {
                id: `p1-${i}`,
                tipo: DOCUMENTOS_DA_CONSULTA[c.consulta][0],
                uploaded_at: c.concluida_em!,
              },
            ],
    ),
    hojeIso: '2026-12-29',
    diaIso: '2026-12-29',
    uf,
  });
};
const FALHOU: Partial<ConsultaFeita> = {
  status: 'falhou',
  resultado: null,
  resumo: null,
  documento_ids: [],
};

describe('o que falta e por quê', () => {
  it('Minas: junta as duas federais, com o endereço, e separa a Receita', () => {
    const lista = puxadas('MG', [
      { consulta: 'federal_civel' },
      { consulta: 'federal_criminal' },
      {},
      { ...FALHOU, consulta: 'tributos_estaduais', erro: SO_NO_SITE },
      { ...FALHOU, consulta: 'tributos_federais', erro: 'O órgão não respondeu. Tente de novo.' },
    ]);
    expect(oQueFalta(lista, TJ_E_SERASA)).toEqual({
      conferir: [],
      aMao: [
        {
          nome: 'Cível federal (TRF6) e Criminal federal (TRF6)',
          porque:
            'A que veio não olha o sistema novo do tribunal. Falta a do sistema novo (eproc).',
          site: 'https://certidao.trf6.jus.br',
        },
        {
          nome: 'Impostos do estado (MG)',
          porque: 'O órgão só entrega no site dele.',
          site: 'https://cdt.fazenda.mg.gov.br',
        },
        {
          nome: 'Cível, Execução fiscal e Criminal do Tribunal de Justiça',
          porque: 'O tribunal só entrega no site dele.',
        },
        { nome: 'Serasa', porque: 'Ainda não sai sozinho.' },
      ],
      deNovo: [{ nome: 'Impostos federais', porque: 'O órgão não respondeu. Tente de novo.' }],
    });
  });

  it.each<[Uf, string]>([
    [
      'PI',
      'A que veio é do Tribunal de Contas, e não fala de imposto. Falta a de impostos, da Secretaria da Fazenda.',
    ],
    [
      'AC',
      'A que veio não olha a dívida ativa do estado. Falta a de dívida ativa, da Procuradoria do Estado.',
    ],
  ])('%s: o papel dos impostos que veio não basta', (uf, porque) => {
    const lista = puxadas(uf, [{ consulta: 'tributos_estaduais' }]);
    expect(oQueFalta(lista, [])).toEqual({
      conferir: [],
      aMao: [
        { nome: `Impostos do estado (${uf})`, porque, site: expect.stringMatching(/^https:/) },
      ],
      deNovo: [],
    });
  });

  it('Rio Grande do Norte: sem cadastro lá, é à mão, e não erro no CPF', () => {
    const lista = puxadas('RN', [
      { ...FALHOU, consulta: 'tributos_estaduais', erro: SEM_CADASTRO },
    ]);
    expect(oQueFalta(lista, [])).toEqual({
      conferir: [],
      aMao: [
        {
          nome: 'Impostos do estado (RN)',
          porque: 'O estado não tem cadastro deste CPF.',
          site: 'https://uvt.sefaz.rn.gov.br',
        },
      ],
      deNovo: [],
    });
  });

  it('Alagoas: a federal veio inteira, só sobram as à mão', () => {
    const lista = puxadas('AL', [{ consulta: 'federal_civel' }]);
    expect(oQueFalta(lista, ['serasa'])).toEqual({
      conferir: [],
      aMao: [{ nome: 'Serasa', porque: 'Ainda não sai sozinho.' }],
      deNovo: [],
    });
  });

  it('do Tribunal de Justiça, só as linhas ainda sem arquivo', () => {
    expect(oQueFalta([], ['certidao_criminal_tj']).aMao.map((f) => f.nome)).toEqual([
      'Criminal do Tribunal de Justiça',
    ]);
  });

  it('o papel anexado à mão que tem algo estranho entra com o motivo; o que está bom, não', () => {
    const anexada = { chave: 'serasa', nome: 'Serasa', arquivos: ['s1'], chegou: '' };
    const lista = [
      { ...anexada, avisos: [] },
      { ...anexada, nome: 'Cível do TJ', avisos: ['É de outra pessoa.', 'Venceu.'] },
    ];
    expect(oQueFalta([], [], lista)).toEqual({
      conferir: [{ nome: 'Cível do TJ', porque: 'É de outra pessoa. Venceu.' }],
      aMao: [],
      deNovo: [],
    });
  });

  it('tudo no lugar: nada falta', () => {
    expect(oQueFalta(puxadas('AL', [{}]), [])).toEqual({ conferir: [], aMao: [], deNovo: [] });
  });

  it('veio, e a tentativa seguinte falhou: a que vale já está aí', () => {
    const lista = puxadas('AL', [
      {},
      { ...FALHOU, erro: 'O órgão não respondeu.', created_at: '2026-12-29T11:00:00Z' },
    ]);
    expect(oQueFalta(lista, [])).toEqual({ conferir: [], aMao: [], deNovo: [] });
  });
});
