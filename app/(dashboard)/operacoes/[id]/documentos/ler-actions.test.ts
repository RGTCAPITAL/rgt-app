import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BancoEmMemoria as Banco, Linha } from '@/lib/__tests__/helpers/banco-em-memoria';
import type { LeituraIA } from '@/lib/cadastro/schema';

/** "Preencher com IA" com o banco simulado e a IA de mentira. Dados inventados. */

const mundo = vi.hoisted(() => ({
  banco: null as unknown as Banco,
  depois: [] as (() => Promise<void>)[],
  chaveDoServidor: 0,
  ler: vi.fn(),
}));
vi.mock('next/server', () => ({ after: (f: () => Promise<void>) => mundo.depois.push(f) }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () =>
    // A RLS: só as operações que a pessoa enxerga, e nada das leituras.
    mundo.banco.cliente('eu', (tabela, l) =>
      tabela === 'usuarios'
        ? true
        : tabela !== 'documento_leituras' && (l.id === 'op' || l.operacao_id === 'op'),
    ),
}));
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => (mundo.chaveDoServidor++, mundo.banco.cliente()),
}));
vi.mock('@/lib/cadastro/ler-documento', async (original) => ({
  ...(await original<typeof import('@/lib/cadastro/ler-documento')>()),
  lerDocumento: mundo.ler,
}));
vi.mock('@/lib/cadastro/preparar-arquivo', async (original) => ({
  ...(await original<typeof import('@/lib/cadastro/preparar-arquivo')>()),
  prepararArquivo: async (b: unknown) => {
    if (!(b instanceof Uint8Array)) throw new Error('o Storage devolve Blob');
    return { bloco: {}, escaneado: false, tokens: 1_000 };
  },
}));

import { BancoEmMemoria } from '@/lib/__tests__/helpers/banco-em-memoria';
import { lerDocumentos, verLeitura } from './ler-actions';

const CPF = '52998224725';
const OUTRO_CPF = '111.444.777-35';

const vazio: LeituraIA = {
  tipo: 'outro',
  legivel: true,
  lado: 'os_dois',
  ano_emissao: '',
  anotacoes: [],
  pessoas: [],
  itens: [],
  enderecos: [],
  contas: [],
};
const RG: LeituraIA = {
  ...vazio,
  tipo: 'rg',
  pessoas: [
    {
      id: 'p1',
      nomes: ['ANA TESTE EXEMPLO'],
      trecho: 'CPF 529.982.247-25',
      cpf: '529.982.247-25',
      papel: 'titular',
    },
  ],
  itens: [
    {
      pessoa: 'p1',
      campo: 'rg',
      valor: '12.345.678-9',
      trecho: 'REGISTRO GERAL 12.345.678-9',
      confianca: 'alta',
    },
  ],
};
/** Uma transferência: quem recebeu é outra pessoa. */
const BANCO_DE_OUTRO: LeituraIA = {
  ...vazio,
  tipo: 'comprovante_bancario',
  contas: [
    {
      titular: 'BRUNO TESTE MODELO',
      titular_cpf: OUTRO_CPF,
      banco: 'Banco Secreto',
      agencia: '9876',
      conta: '55443-2',
      tipo_conta: 'corrente',
      pix_tipo: 'cpf',
      pix_chave: OUTRO_CPF,
      trecho: `Bruno Teste Modelo ${OUTRO_CPF} Ag 9876 Conta 55443-2`,
      confianca: 'alta',
    },
  ],
};

const documento = (id: string, tipo: string, resto: Linha = {}): Linha => ({
  id,
  operacao_id: 'op',
  tipo,
  storage_path: `op/${tipo}_${id}.jpg`,
  uploaded_at: `2026-12-29T10:0${id.length}:00Z`,
  ...resto,
});

function montar(perfil: string, documentos: Linha[], cedente: Linha[] = []) {
  mundo.banco = new BancoEmMemoria({
    usuarios: [{ id: 'eu', ativo: true, perfil: { slug: perfil } }],
    operacoes: [
      { id: 'op', cedente_nome: 'Ana Teste Exemplo', cedente_cpf: CPF },
      { id: 'alheia', cedente_nome: 'Bruno Teste Modelo', cedente_cpf: '11144477735' },
    ],
    documentos,
    operacao_cedente: cedente,
    documento_leituras: [],
  });
  for (const d of documentos)
    mundo.banco.arquivos[String(d.storage_path)] = new Uint8Array([1, 2, 3]);
}
const leituras = () => mundo.banco.tabelas.documento_leituras;
const rodarDepois = () => Promise.all(mundo.depois.splice(0).map((f) => f()));

beforeEach(() => {
  vi.stubEnv('CADASTRO_LIMITE_USD_DIA', '5');
  vi.stubEnv('ANTHROPIC_API_KEY', 'de-mentira');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mundo.depois = [];
  mundo.chaveDoServidor = 0;
  mundo.ler.mockReset().mockImplementation(async (id: string) => ({
    ok: true,
    resultado: id.startsWith('b') ? BANCO_DE_OUTRO : RG,
    custoUsd: 0.04,
  }));
  montar('comercial', [documento('a', 'rg'), documento('bb', 'comprovante_bancario')]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('quem pode', () => {
  it.each(['admin', 'gestao', 'comercial'])('%s lê', async (perfil) => {
    montar(perfil, [documento('a', 'rg')]);
    expect(await lerDocumentos('op')).toEqual({ ok: true, lendo: 1, limite: null });
    expect(mundo.depois).toHaveLength(1);
  });

  it.each(['broker', 'juridico'])('%s é recusado antes de qualquer gasto', async (perfil) => {
    montar(perfil, [documento('a', 'rg')]);
    const recusa = { ok: false, error: 'Sem permissão para esta ação.' };
    expect(await lerDocumentos('op')).toEqual(recusa);
    expect(await verLeitura('op', {}, {})).toEqual(recusa);
    expect(mundo.chaveDoServidor).toBe(0);
    expect(mundo.depois).toEqual([]);
    expect(leituras()).toEqual([]);
  });

  it('operação que a pessoa não enxerga não existe para ela', async () => {
    mundo.banco.tabelas.documentos.push({
      ...documento('x', 'rg', { storage_path: 'alheia/rg_1.jpg' }),
      operacao_id: 'alheia',
    });
    const nada = { ok: false, error: 'Operação não encontrada.' };
    expect(await lerDocumentos('alheia')).toEqual(nada);
    expect(await verLeitura('alheia', {}, {})).toEqual(nada);
    expect(mundo.chaveDoServidor).toBe(0);
  });

  it('documento que aponta para o arquivo de outra operação não é lido', async () => {
    montar('comercial', [documento('a', 'rg', { storage_path: 'alheia/rg_1.jpg' })]);
    expect(await lerDocumentos('op')).toEqual({ ok: true, lendo: 0, limite: null });
    expect(mundo.depois).toEqual([]);
  });

  it('desligada, no limite ou com pessoa jurídica: não lê nada', async () => {
    vi.stubEnv('CADASTRO_LIMITE_USD_DIA', '0');
    expect(await lerDocumentos('op')).toMatchObject({ ok: false });
    expect(await verLeitura('op', {}, {})).toMatchObject({ ok: false });
    vi.stubEnv('CADASTRO_LIMITE_USD_DIA', '0.01');
    expect(await lerDocumentos('op')).toEqual({
      ok: true,
      lendo: 0,
      limite: 'A IA volta amanhã. Hoje, preencha à mão.',
    });
    vi.stubEnv('CADASTRO_LIMITE_USD_DIA', '5');
    mundo.banco.tabelas.operacao_cedente = [{ operacao_id: 'op', tipo_pessoa: 'juridica' }];
    expect(await lerDocumentos('op')).toMatchObject({ ok: false });
    expect(mundo.depois).toEqual([]);
    expect(leituras()).toEqual([]);
  });
});

describe('o clique', () => {
  it('dois cliques juntos leem cada arquivo uma vez, e o terceiro não acha nada novo', async () => {
    const [x, y] = await Promise.all([lerDocumentos('op'), lerDocumentos('op')]);
    expect(x).toEqual({ ok: true, lendo: 2, limite: null });
    expect(y).toEqual(x);
    await rodarDepois();
    expect(mundo.ler.mock.calls.map(([id]) => id).sort()).toEqual(['a', 'bb']);
    expect(await lerDocumentos('op')).toEqual({ ok: true, lendo: 0, limite: null });
    expect(mundo.depois).toEqual([]);
  });

  it('até 8 por vez, os últimos enviados primeiro; o resto fica para o próximo', async () => {
    montar(
      'comercial',
      Array.from({ length: 10 }, (_, i) => documento(`a${i}`, 'rg')),
    );
    expect(await lerDocumentos('op')).toMatchObject({ lendo: 8 });
    expect(leituras().map((l) => l.documento_id)).toEqual(
      Array.from({ length: 8 }, (_, i) => `a${i + 2}`),
    );
    await rodarDepois();
    expect(await lerDocumentos('op')).toMatchObject({ lendo: 2 });
  });

  it('se marcar um deles der erro, os outros são lidos', async () => {
    mundo.banco.noMeio = ({ acao, campos }) =>
      acao === 'upsert' && campos.documento_id === 'a'
        ? { code: '57014', message: 'demorou' }
        : undefined;
    expect(await lerDocumentos('op')).toEqual({ ok: true, lendo: 1, limite: null });
    await rodarDepois();
    expect(mundo.ler).toHaveBeenCalledTimes(1);
  });

  it('sem a tabela no banco: diz que não começou', async () => {
    mundo.banco.noMeio = ({ tabela }) =>
      tabela === 'documento_leituras' ? { code: 'PGRST205', message: 'não existe' } : undefined;
    expect(await lerDocumentos('op')).toEqual({
      ok: false,
      error: 'Não deu para começar a leitura. Tente de novo.',
    });
    expect(mundo.depois).toEqual([]);
  });
});

describe('verLeitura', () => {
  const ler = async () => {
    await lerDocumentos('op');
    await rodarDepois();
  };

  it('enquanto lê, só diz quantos faltam', async () => {
    await lerDocumentos('op');
    expect(await verLeitura('op', {}, {})).toEqual({
      ok: true,
      situacao: { temArquivo: true, novos: 0, lendo: 2, prontos: 0, limite: null },
      proposta: null,
      falhas: [],
    });
  });

  it('o navegador recebe a proposta e mais nada: nem CPF nem conta de outra pessoa', async () => {
    await ler();
    const r = await verLeitura('op', {}, {});
    expect(Object.keys(r).sort()).toEqual(['falhas', 'ok', 'proposta', 'situacao']);
    expect(r).toMatchObject({
      situacao: { prontos: 2, novos: 0 },
      proposta: {
        campos: { rg: '12.345.678-9' },
        contas: [],
        avisos: [{ texto: expect.stringContaining('está no nome de BRUNO TESTE MODELO') }],
      },
    });
    const enviado = JSON.stringify(r);
    for (const segredo of ['111.444', '11144477735', '55443', '9876', 'Banco Secreto', 'trecho'])
      expect(enviado).not.toContain(segredo);
  });

  it('corrigiram o CPF depois da leitura: a comparação é com o de agora', async () => {
    await ler();
    mundo.banco.tabelas.operacoes[0].cedente_cpf = '12345678909';
    const r = await verLeitura('op', {}, {});
    expect(r).toMatchObject({ proposta: { campos: {} } });
    expect(JSON.stringify(r)).toContain('O RG tem outro CPF');
  });

  it('o que outra pessoa gravou e o que já está na tela mandam', async () => {
    await ler();
    mundo.banco.tabelas.operacao_cedente = [{ operacao_id: 'op', rg: '777' }];
    expect(await verLeitura('op', { rg: '' }, {})).toMatchObject({
      proposta: { campos: { rg: '777' } },
    });
    expect(await verLeitura('op', { rg: '888' }, {})).toMatchObject({ proposta: { campos: {} } });
  });

  it('o que a pessoa apagou na tela não volta do banco', async () => {
    await ler();
    const aoAbrir = { nome_pai: 'Pai Errado', banco: 'Banco Velho', conta: '11111-1' };
    mundo.banco.tabelas.operacao_cedente = [{ operacao_id: 'op', ...aoAbrir }];
    expect(await verLeitura('op', {}, aoAbrir)).toMatchObject({
      proposta: { campos: { rg: '12.345.678-9' } },
    });
    const r = await verLeitura('op', {}, aoAbrir);
    expect(JSON.stringify(r)).not.toMatch(/Pai Errado|Banco Velho|11111/);
  });

  it('o lote bateu no limite, mas a conta fechou menor: não fala em amanhã com o botão ligado', async () => {
    await ler();
    Object.assign(leituras()[0], {
      status: 'erro',
      erro: 'A IA volta amanhã. Hoje, preencha à mão.',
      tentativas: 0,
    });
    expect(await verLeitura('op', {}, {})).toMatchObject({
      situacao: { novos: 1, limite: null },
      falhas: [],
    });
  });

  it('formulário estragado não derruba', async () => {
    await ler();
    for (const f of [null, 'x', { rg: 5, conta: { a: 1 } }])
      expect(await verLeitura('op', f as never, f as never)).toMatchObject({ ok: true });
  });
});
