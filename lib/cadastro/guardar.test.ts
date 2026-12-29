import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BancoEmMemoria, type Linha } from '@/lib/__tests__/helpers/banco-em-memoria';
import {
  cadastroLigado,
  lerLinhas,
  pegarParaLer,
  rodarLeituras,
  situacaoDaIA,
  situacaoNaTela,
  type Vez,
} from './guardar';
import { custoMaximo, SEM_RESPOSTA, type LeituraDocumento } from './ler-documento';
import { ERRO_FOTO } from './preparar-arquivo';
import type { LeituraIA } from './schema';
import { LENDO_VALE_MS, NAO_COMECOU, VOLTA_AMANHA, type Documento } from './situacao';

/** Banco simulado e papéis inventados: nada aqui chama a IA. */

vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => sb }));

const LIDO: LeituraIA = {
  tipo: 'rg',
  legivel: true,
  lado: 'frente',
  ano_emissao: '',
  anotacoes: [],
  pessoas: [],
  itens: [],
  enderecos: [],
  contas: [],
};
const leu = (custoUsd = 0.04): LeituraDocumento => ({
  ok: true,
  resultado: LIDO,
  custoUsd,
  tokensEntrada: 1,
  tokensSaida: 1,
  ms: 1,
});
const naoLeu = (custoUsd = 0.03): LeituraDocumento => ({
  ok: false,
  erro: SEM_RESPOSTA,
  custoUsd,
  tokensEntrada: 0,
  tokensSaida: 0,
  ms: 1,
});

const doc = (id: string): Documento => ({
  id,
  tipo: 'rg',
  storage_path: `op/${id}.png`,
  uploaded_at: '2026-12-29T12:00:00Z',
});
const haPouco = (ms: number) => new Date(Date.now() - ms).toISOString();

let foto: Uint8Array;
/** O pior custo de ler `foto`. */
let PIOR = 0;
let banco: BancoEmMemoria;
let sb: ReturnType<BancoEmMemoria['cliente']>;
const ler = vi.fn(async (codigo: string) => (codigo ? leu() : naoLeu()));
const linha = (id = 'a') => banco.tabelas.documento_leituras.find((l) => l.documento_id === id)!;

function montar(linhas: Linha[] = [], docs = ['a']) {
  banco = new BancoEmMemoria({});
  banco.tabelas.documento_leituras = linhas.map((l) => ({
    ...banco.padroes.documento_leituras,
    documento_id: 'a',
    ...l,
  }));
  for (const d of docs) banco.arquivos[`op/${d}.png`] = foto;
  sb = banco.cliente();
}
/** Um clique inteiro: vê, pega e lê. */
async function clicar(ids = ['a']) {
  const docs = ids.map(doc);
  const linhas = await lerLinhas(sb, docs);
  const vezes = await Promise.all(docs.map((d) => pegarParaLer(sb, d, linhas.get(d.id), 'eu')));
  await rodarLeituras(
    sb,
    vezes.filter((v): v is Vez => v !== null),
    ler,
  );
}

beforeAll(async () => {
  foto = await sharp({ create: { width: 280, height: 280, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  PIOR = custoMaximo({ tokens: 100 });
});
beforeEach(() => {
  vi.stubEnv('CADASTRO_LIMITE_USD_DIA', '5');
  vi.stubEnv('ANTHROPIC_API_KEY', 'de-mentira');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  ler.mockReset().mockImplementation(async () => leu());
  montar();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('uma leitura por arquivo', () => {
  it('lê, grava o resultado e quanto custou', async () => {
    await clicar();
    expect(ler).toHaveBeenCalledWith('a', expect.objectContaining({ tokens: 100 }));
    expect(linha()).toMatchObject({
      status: 'pronto',
      resultado: LIDO,
      escaneado: false,
      custo_usd: 0.04,
      tentativas: 1,
      lido_por: 'eu',
    });
  });

  it.each([
    ['nunca lidos', []],
    [
      'que falharam uma vez',
      ['a', 'b'].map((documento_id) => ({
        documento_id,
        status: 'erro',
        tentativas: 1,
        lido_em: haPouco(1_000),
      })),
    ],
    [
      'que pararam no meio',
      ['a', 'b'].map((documento_id) => ({
        documento_id,
        status: 'lendo',
        tentativas: 1,
        lido_em: haPouco(LENDO_VALE_MS + 1_000),
      })),
    ],
  ])('cinco cliques juntos em dois arquivos %s: uma chamada por arquivo', async (_, linhas) => {
    montar(linhas, ['a', 'b']);
    await Promise.all(Array.from({ length: 5 }, () => clicar(['a', 'b'])));
    expect(ler.mock.calls.map(([id]) => id).sort()).toEqual(['a', 'b']);
  });

  it('o que está pronto nunca é lido de novo', async () => {
    await clicar();
    const antes = { ...linha() };
    await clicar();
    expect(ler).toHaveBeenCalledTimes(1);
    expect(linha()).toEqual(antes);
  });

  it('"lendo" há menos de 3 minutos espera; há mais, recomeça e soma o que já custou', async () => {
    montar([{ status: 'lendo', tentativas: 1, lido_em: haPouco(LENDO_VALE_MS - 5_000) }]);
    await clicar();
    expect(ler).not.toHaveBeenCalled();
    montar([
      { status: 'lendo', tentativas: 1, custo_usd: 0.15, lido_em: haPouco(LENDO_VALE_MS + 1) },
    ]);
    await clicar();
    expect(linha()).toMatchObject({ status: 'pronto', tentativas: 2 });
    expect(linha().custo_usd).toBeCloseTo(0.19);
  });

  it('a leitura velha que volta depois não grava por cima da nova', async () => {
    let soltar = () => {};
    ler.mockImplementationOnce(async () => {
      await new Promise<void>((ok) => (soltar = ok));
      return naoLeu(9);
    });
    const velha = clicar();
    await vi.waitFor(() => expect(ler).toHaveBeenCalledTimes(1));
    linha().lido_em = haPouco(LENDO_VALE_MS + 1_000);
    await clicar();
    const nova = { ...linha() };
    soltar();
    await velha;
    expect(nova.status).toBe('pronto');
    expect(linha()).toEqual(nova);
  });

  it('apagaram o arquivo no meio: não chama a IA', async () => {
    banco.noMeio = ({ acao, campos }) => {
      if (acao === 'update' && 'escaneado' in campos) banco.tabelas.documento_leituras = [];
    };
    await clicar();
    expect(ler).not.toHaveBeenCalled();
  });
});

describe('falhas', () => {
  it('soma o custo das duas tentativas e para na segunda', async () => {
    ler.mockImplementation(async () => naoLeu(0.03));
    await clicar();
    expect(linha()).toMatchObject({ status: 'erro', erro: SEM_RESPOSTA, tentativas: 1 });
    expect(linha().custo_usd).toBeCloseTo(0.03);
    await clicar();
    await clicar();
    expect(ler).toHaveBeenCalledTimes(2);
    expect(linha()).toMatchObject({ status: 'erro', tentativas: 2 });
    expect(linha().custo_usd).toBeCloseTo(0.06);
  });

  it('IA fora do ar, sem cobrar: não gasta tentativa, e o arquivo bom é lido quando ela volta', async () => {
    ler.mockImplementation(async () => naoLeu(0));
    for (let i = 0; i < 3; i++) await clicar();
    expect(ler).toHaveBeenCalledTimes(3);
    expect(linha()).toMatchObject({
      status: 'erro',
      erro: SEM_RESPOSTA,
      tentativas: 0,
      custo_usd: 0,
    });
    ler.mockImplementation(async () => leu());
    await clicar();
    expect(linha()).toMatchObject({ status: 'pronto', tentativas: 1, custo_usd: 0.04 });
  });

  it('a IA recusou o arquivo de graça: aí conta, porque a culpa é dele', async () => {
    ler.mockImplementation(async () => ({ ...naoLeu(0), ok: false, erro: ERRO_FOTO }));
    for (let i = 0; i < 3; i++) await clicar();
    expect(ler).toHaveBeenCalledTimes(2);
    expect(linha()).toMatchObject({ erro: ERRO_FOTO, tentativas: 2 });
  });

  it('o Storage ou a rede caiu ao baixar: tenta de novo, sem pedir outro arquivo', async () => {
    montar([], []);
    for (const queda of [{ statusCode: '500' }, {}]) {
      banco.quedaDoStorage = queda;
      await clicar();
      expect(linha()).toMatchObject({ status: 'erro', erro: NAO_COMECOU, tentativas: 0 });
    }
    banco.arquivos['op/a.png'] = foto;
    await clicar();
    expect(linha().status).toBe('pronto');
  });

  it('servidor que caiu duas vezes também para', async () => {
    montar([{ status: 'lendo', tentativas: 2, lido_em: haPouco(LENDO_VALE_MS + 1_000) }]);
    await clicar();
    expect(ler).not.toHaveBeenCalled();
  });

  it('arquivo que não abre ou não chegou: diz o motivo, sem chamar a IA', async () => {
    banco.arquivos['op/a.png'] = new TextEncoder().encode('isto não é uma foto');
    await clicar(['a', 'b']);
    expect(ler).not.toHaveBeenCalled();
    expect(linha('a')).toMatchObject({ status: 'erro', erro: ERRO_FOTO, custo_usd: 0 });
    expect(linha('b')).toMatchObject({
      status: 'erro',
      erro: expect.stringContaining('não chegou inteiro'),
    });
  });

  it('um arquivo ruim não derruba o outro', async () => {
    montar([], ['b']);
    await clicar(['a', 'b']);
    expect(linha('a').status).toBe('erro');
    expect(linha('b').status).toBe('pronto');
  });

  it('o banco recusou a leitura: vira erro com o custo, e não fica "lendo"', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    banco.noMeio = ({ campos }) =>
      campos.status === 'pronto'
        ? { code: '22P05', message: 'Ana Teste 529.982.247-25' }
        : undefined;
    const clique = clicar();
    await vi.waitFor(() => expect(ler).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(10_000);
    await clique;
    expect(linha()).toMatchObject({ status: 'erro', custo_usd: 0.04, tentativas: 1 });
    const registro = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(registro).toContain('22P05');
    expect(registro).not.toMatch(/Ana|529/);
  });
});

describe('limite do dia', () => {
  it('sem a variável, em zero ou sem a chave da IA: desligado', () => {
    expect(cadastroLigado()).toBe(true);
    for (const v of ['', '0', 'abc', '-1']) {
      vi.stubEnv('CADASTRO_LIMITE_USD_DIA', v);
      expect(cadastroLigado()).toBe(false);
    }
    vi.stubEnv('CADASTRO_LIMITE_USD_DIA', '5');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect(cadastroLigado()).toBe(false);
  });

  it('o pior custo está reservado antes de a IA ser chamada', async () => {
    let reservado: unknown;
    ler.mockImplementation(async () => {
      reservado = linha().custo_usd;
      return leu();
    });
    await clicar();
    expect(reservado).toBeCloseTo(PIOR);
  });

  it('dois cliques juntos em operações diferentes não passam do limite', async () => {
    vi.stubEnv('CADASTRO_LIMITE_USD_DIA', String(PIOR * 1.5));
    montar([], ['a', 'b']);
    let juntos = 0;
    let maximo = 0;
    ler.mockImplementation(async () => {
      maximo = Math.max(maximo, ++juntos);
      await new Promise((ok) => setTimeout(ok, 20));
      juntos--;
      return leu(PIOR);
    });
    await Promise.all([clicar(['a']), clicar(['b'])]);
    expect(maximo).toBeLessThanOrEqual(1);
    expect(
      banco.tabelas.documento_leituras.reduce((s, l) => s + Number(l.custo_usd), 0),
    ).toBeLessThan(PIOR * 1.5);
  });

  it('num clique só, lê o que cabe e deixa o resto para amanhã', async () => {
    vi.stubEnv('CADASTRO_LIMITE_USD_DIA', String(PIOR * 1.5));
    montar([], ['a', 'b']);
    ler.mockImplementation(async () => leu(PIOR));
    await clicar(['a', 'b']);
    expect(ler).toHaveBeenCalledTimes(1);
    // Não conta como tentativa e não fica com a reserva.
    expect(linha('b')).toMatchObject({
      status: 'erro',
      erro: VOLTA_AMANHA,
      tentativas: 0,
      custo_usd: 0,
    });
  });

  it('só soma o gasto de hoje', async () => {
    vi.stubEnv('CADASTRO_LIMITE_USD_DIA', String(PIOR * 1.5));
    const ontem = { documento_id: 'z', status: 'pronto', custo_usd: 100, tentativas: 1 };
    montar([{ ...ontem, lido_em: haPouco(25 * 3_600_000) }]);
    await clicar();
    expect(ler).toHaveBeenCalledTimes(1);
  });

  it('sem saber o gasto, não lê e não conta como tentativa', async () => {
    banco.noMeio = ({ acao, colunas }) =>
      acao === 'select' && colunas === 'documento_id, custo_usd'
        ? { code: '57014', message: 'demorou' }
        : undefined;
    await clicar();
    expect(ler).not.toHaveBeenCalled();
    expect(linha()).toMatchObject({
      status: 'erro',
      erro: NAO_COMECOU,
      tentativas: 0,
      custo_usd: 0,
    });
  });

  it('a página: desligada é null; banco que falhou não pode parecer desligada', async () => {
    expect(await situacaoNaTela([doc('a')])).toMatchObject({ temArquivo: true, novos: 1 });
    banco.noMeio = () => ({ code: '57014', message: 'demorou' });
    expect(await situacaoNaTela([doc('a')])).toEqual({
      temArquivo: false,
      novos: 0,
      lendo: 0,
      prontos: 0,
      limite: null,
    });
    vi.stubEnv('CADASTRO_LIMITE_USD_DIA', '0');
    expect(await situacaoNaTela([doc('a')])).toBeNull();
  });

  it('a faixa só fala do limite quando há o que ler', async () => {
    vi.stubEnv('CADASTRO_LIMITE_USD_DIA', '0.01');
    const docs = [doc('a')];
    expect(await situacaoDaIA(sb, docs, new Map())).toEqual({
      temArquivo: true,
      novos: 1,
      lendo: 0,
      prontos: 0,
      limite: VOLTA_AMANHA,
    });
    montar([{ status: 'pronto', tentativas: 1, lido_em: haPouco(0) }]);
    expect(await situacaoDaIA(sb, docs, await lerLinhas(sb, docs))).toMatchObject({
      novos: 0,
      prontos: 1,
      limite: null,
    });
  });
});
