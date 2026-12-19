import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/djen/client', () => ({ buscarPorCnj: vi.fn() }));

import { prontosPrimeiro } from './fila-leitura';
import { esperaConta, faseDoTexto, jaPago, maiorValor, olhar, type Olhada } from './olhada';

const pub = (classe: string, texto: string) => ({ classe: { nome: classe }, texto });
const CUMPRIMENTO = 'CUMPRIMENTO DE SENTENçA CONTRA A FAZENDA PúBLICA';
const JUIZADO = 'PROCEDIMENTO DO JUIZADO ESPECIAL CíVEL';

describe('olhar: em que ordem vale gastar com a IA', () => {
  it('valor acima do mínimo no texto: pronto', () => {
    expect(
      olhar([pub('PRECATÓRIO', 'Requisite-se o valor de R$ 191.475,60 ao credor.')], false).nivel,
    ).toBe(1);
  });
  it('sentença com o "após, expeça-se precatório ou RPV" padrão: cru', () => {
    const t = 'JULGO PROCEDENTE o pedido. Após o trânsito, expeça-se precatório ou RPV.';
    expect(olhar([pub('PROCEDIMENTO COMUM CíVEL', t)], false).nivel).toBe(3);
  });
  it('Juizado Especial sem valor: cru, mesmo com cálculo aprovado', () => {
    expect(olhar([pub(JUIZADO, 'Homologo os cálculos. Expeça-se RPV.')], false).nivel).toBe(3);
  });
  it('Juizado com valor alto: não vai pro fim, mas não fura a fila', () => {
    expect(olhar([pub(JUIZADO, 'Precatório de R$ 150.000,00.')], false).nivel).toBe(2);
  });
  it('fase de cobrança sem valor: maduro', () => {
    expect(olhar([pub(CUMPRIMENTO, 'Intime-se o executado.')], false).nivel).toBe(2);
  });
  it('cálculo aprovado em ação comum: maduro', () => {
    expect(
      olhar([pub('PROCEDIMENTO COMUM CíVEL', 'HOMOLOGO os c&aacute;lculos do autor')], false).nivel,
    ).toBe(2);
  });
  it('só valor abaixo do mínimo: cru, sem descartar', () => {
    const o = olhar([pub(CUMPRIMENTO, 'RPV de R$ 16.358,53')], false);
    expect(o).toEqual({ nivel: 3, motivo: 'maior valor citado é R$ 16.359' });
  });
  it('Alagoas tem mínimo de R$ 70 mil e o Juizado não derruba', () => {
    const p = [pub('CUMPRIMENTO DE SENTENçA', 'crédito de R$ 80.000,00')];
    expect(olhar(p, true).nivel).toBe(1);
    expect(olhar(p, false).nivel).toBe(3);
    expect(olhar([pub('RECURSO INOMINADO CíVEL', ''), pub(CUMPRIMENTO, '')], true).nivel).toBe(2);
  });
  it('Alagoas entre R$ 30 e 70 mil ainda interessa; federal nessa faixa é RPV', () => {
    const p = [pub('CUMPRIMENTO DE SENTENçA', 'crédito de R$ 50.000,00')];
    expect(olhar(p, true).nivel).toBe(2);
    expect(olhar(p, false).nivel).toBe(3);
  });
  it('sem publicação: cru', () => {
    expect(olhar([], false).nivel).toBe(3);
  });
});

describe('já pago: sai da frente da IA só com prova', () => {
  const DEPOSITO =
    'ATO ORDINATÓRIO (DEPÓSITO DE RPV/PRECATÓRIO) INTIME-SE a parte interessada para ciência quanto ao depósito da requisição de pagamento expedida nos presentes autos.';
  const pago = (...p: Parameters<typeof olhar>[0]) => jaPago(olhar(p, false));

  it('aviso de depósito da Justiça Federal', () => {
    expect(pago(pub(CUMPRIMENTO, DEPOSITO))).toBe(true);
  });
  it('o depósito pode ser só o do advogado: com precatório ou valor alto, a IA lê', () => {
    const t = 'Aguarde-se o pagamento do precatório expedido em favor do autor.';
    expect(pago(pub(CUMPRIMENTO, DEPOSITO), pub(CUMPRIMENTO, t))).toBe(false);
    expect(pago(pub(CUMPRIMENTO, DEPOSITO), pub(CUMPRIMENTO, 'crédito de R$ 200.000,00'))).toBe(
      false,
    );
    expect(pago(pub(CUMPRIMENTO, 'Ciência do depósito da RPV de honorários.'))).toBe(false);
  });
  it('execução encerrada porque pagou, mesmo com valor alto no texto', () => {
    const t = 'R$ 300.000,00. Ante o exposto, JULGO EXTINTA a presente execução, nos termos do ';
    expect(pago(pub(CUMPRIMENTO, `${t}art. 924, inciso II, do CPC.`))).toBe(true);
    expect(
      pago(
        pub(
          CUMPRIMENTO,
          'Com fundamento no inciso II do art. 924 do CPC, julgo extinto o presente cumprimento de sentença.',
        ),
      ),
    ).toBe(true);
  });
  it('encerramento que ainda vai acontecer, ou só de uma parte, não conta', () => {
    for (const t of [
      'Efetuado o pagamento, julgo extinta a execução, nos termos do art. 924, II, do CPC.',
      'Julgo extinta a execução em relação aos honorários, nos termos do art. 924, II, do CPC.',
      'Julgo extinta a execução da obrigação de fazer, nos termos do art. 924, II, do CPC.',
    ])
      expect(pago(pub(CUMPRIMENTO, t)), t).toBe(false);
  });
  it('encerrado e depois reaberto: vale a última notícia', () => {
    const velha = {
      ...pub(CUMPRIMENTO, 'Julgo extinta a execução, nos termos do art. 924, II, do CPC.'),
      dataDisponibilizacao: '2026-01-10',
    };
    const nova = {
      ...pub(CUMPRIMENTO, 'Expeça-se precatório complementar.'),
      dataDisponibilizacao: '2026-11-10',
    };
    expect(pago(velha, nova)).toBe(false);
  });
});

describe('espera a conta: só quando o último texto mostra que ela falta', () => {
  const espera = (...p: Parameters<typeof olhar>[0]) => esperaConta(olhar(p, false));

  it.each([
    'Intime-se o INSS para apresentar, no prazo de 45 dias, o cálculo das diferenças.',
    'HOMOLOGO o acordo celebrado. Pagamento por meio de precatório/RPV, conforme o caso, a ser expedido por este juízo.',
    'Intime-se o INSS para impugnar, nos termos do art. 535 do CPC. Não havendo impugnação, homologo os cálculos apresentados.',
    'JULGO PROCEDENTE o pedido. O precatório a ser expedido deverá observar o art. 100 da CF.',
  ])('%s', (t) => {
    expect(espera(pub(CUMPRIMENTO, t))).toBe(true);
    expect(faseDoTexto([pub(CUMPRIMENTO, t)])).toBe('cobranca');
  });
  it.each([
    ['conta aprovada', 'Ante a ausência de impugnação, HOMOLOGO os cálculos do exequente.'],
    [
      'ofício expedido',
      'Ficam as partes intimadas do teor do(s) ofício(s) requisitório(s) expedido(s).',
    ],
    ['ofício da Justiça do Trabalho', 'Para ciência da expedição do Ofício Precatório de ID. abc.'],
  ])('%s em qualquer publicação: a IA lê', (_, t) => {
    const nova = {
      ...pub(CUMPRIMENTO, 'Intime-se o INSS para apresentar os cálculos da diferença.'),
      dataDisponibilizacao: '2026-12-03',
    };
    expect(espera(nova)).toBe(true);
    expect(espera(nova, { ...pub(CUMPRIMENTO, t), dataDisponibilizacao: '2026-05-01' })).toBe(
      false,
    );
  });
  it('valor acima do mínimo no texto: a IA lê', () => {
    const t = 'Intime-se o INSS para impugnar (art. 535 do CPC) a conta de R$ 180.000,00.';
    expect(olhar([pub(CUMPRIMENTO, t)], false).nivel).toBe(1);
  });
  it('sem prova de que falta a conta: segue maduro', () => {
    expect(olhar([pub(CUMPRIMENTO, 'Intime-se o executado.')], false).nivel).toBe(2);
  });
});

describe('maiorValor', () => {
  it('lê milhar, centavo e valor sem ponto', () => {
    expect(maiorValor('R$ 1.234.567,89 E R$ 200000,00')).toBe(1234567.89);
  });
  it('valor da causa, multa e teto não são o crédito', () => {
    expect(maiorValor('VALOR DA CAUSA: R$ 500.000,00. MULTA DE R$ 300.000,00')).toBe(0);
    expect(maiorValor('VALOR DA CAUSA R$ 500.000,00; DEVIDO AO AUTOR R$ 120.000,00')).toBe(120000);
    expect(maiorValor('VALOR ATRIBUIDO A CAUSA PELO AUTOR: R$ 500.000,00')).toBe(0);
  });
});

describe('prontosPrimeiro: a ordem da passada 2', () => {
  let seq = 0;
  const itens = (niveis: (1 | 2 | 3 | null)[]) =>
    niveis.map((nivel) => ({ id: `olhada-${++seq}`, nivel }));
  async function* vindo<T>(l: T[]) {
    yield* l;
  }
  const ver = vi.fn(async (p: { nivel: 1 | 2 | 3 | null }): Promise<Olhada | null> =>
    p.nivel ? { nivel: p.nivel, motivo: 'x' } : null,
  );
  type Item = ReturnType<typeof itens>[number];
  const novaEspera = () => ({
    maduros: [] as [Item, Olhada][],
    crus: [] as [Item, Olhada][],
    completa: false,
  });
  const rodar = async (l: Item[], parar = () => false, espera = novaEspera(), agora = 0) => {
    const saiu: string[] = [];
    for await (const [p] of prontosPrimeiro(vindo(l), ver, parar, espera, agora)) saiu.push(p.id);
    return { saiu, espera };
  };

  it('solta só os prontos e guarda maduros e crus separados', async () => {
    const l = itens([3, 1, 2, 1]);
    const { saiu, espera } = await rodar(l);
    expect(saiu).toEqual([l[1].id, l[3].id]);
    expect(espera.maduros.map(([p]) => p.id)).toEqual([l[2].id]);
    expect(espera.crus.map(([p]) => p.id)).toEqual([l[0].id]);
    expect(espera.completa).toBe(true);
  });

  it('acabou o tempo: não diz que olhou tudo, e a volta seguinte não repete consulta', async () => {
    const l = itens([2, 3, 1]);
    ver.mockClear();
    const meio = await rodar(l, () => ver.mock.calls.length >= 2);
    expect(meio.espera.completa).toBe(false);
    expect(meio.saiu).toEqual([]);
    const fim = await rodar(l);
    expect(ver).toHaveBeenCalledTimes(3);
    expect(fim.saiu).toEqual([l[2].id]);
    expect(fim.espera.completa).toBe(true);
  });

  it('depois de 3 dias olha de novo: pode ter saído o cálculo', async () => {
    const l = itens([3]);
    await rodar(l);
    ver.mockClear();
    await rodar(l, undefined, undefined, 4 * 24 * 3600_000);
    expect(ver).toHaveBeenCalledTimes(1);
  });

  it('um sem resposta não trava a fila; três seguidos param a volta', async () => {
    const { espera } = await rodar(itens([null, 1, null]));
    expect(espera.maduros).toHaveLength(2);
    await expect(rodar(itens([null, null, null]))).rejects.toThrow('Diário não responde');
  });
});
