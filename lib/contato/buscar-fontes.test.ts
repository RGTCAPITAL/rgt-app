import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/triagem/tribunal', () => ({
  consultarTribunal: vi.fn(),
  juditSemSaldo: vi.fn(async () => false),
}));
vi.mock('./credilink', () => ({
  lerCredilink: (json: { nome: string; cpf: string }) => ({
    fonte: 'credilink',
    encontrado: true,
    motivo: null,
    nome: json.nome,
    cpf: json.cpf,
  }),
}));
vi.mock('./consolidar', () => ({ consolidar: () => ({ telefones: [] }) }));

import { consultarTribunal, juditSemSaldo } from '@/lib/triagem/tribunal';
import { buscarContato } from './buscar';

// CPFs inventados com dígito verificador válido.
const DO_ADVOGADO = '52998224725';
const DO_CREDOR = '11144477735';
const DONO: Record<string, string> = {
  [DO_ADVOGADO]: 'PAULO REIS NETO',
  [DO_CREDOR]: 'ANA SOUZA LIMA',
};

let gravado: Record<string, unknown>[];
let consultas: string[];
let partes: { name: string; main_document: string }[];
/** Buscas pagas hoje; null = o banco não respondeu. */
let pagasHoje: number | null;
/** Resposta da Direct Data que não é "Sucesso". */
let recusaDD: string | null;

const sb = {
  from: (tabela: string) =>
    tabela === 'contato_buscas'
      ? {
          insert: async (l: Record<string, unknown>) => {
            gravado.push(l);
            return { error: null };
          },
          select: () => ({
            gte: () => ({ gt: async () => ({ count: pagasHoje, error: null }) }),
          }),
        }
      : {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: async () => ({ data: [{ payload_bruto: { parties: partes } }] }),
              }),
            }),
          }),
        },
} as never;

const pedido = {
  prospeccaoId: 'p1',
  nome: 'Ana Souza Lima',
  numeroProcesso: '1',
  criadoPor: null,
  pagarJudit: true,
};

beforeEach(() => {
  gravado = [];
  consultas = [];
  partes = [];
  pagasHoje = 0;
  recusaDD = null;
  vi.stubEnv('CONTATO_FONTE', '');
  vi.stubEnv('CONTATO_LIMITE_DIA', '');
  vi.stubEnv('DIRECTD_TOKEN', 't');
  vi.stubEnv('CREDILINK_USUARIO', 'u');
  vi.stubEnv('CREDILINK_SENHA', 's');
  vi.stubEnv('CREDILINK_SIGLA', 'x');
  vi.stubGlobal('fetch', async (url: string) => {
    const q = new URL(url).searchParams;
    if (url.includes('directd.com.br')) {
      const c = q.get('CPF') ?? '';
      consultas.push(`dd:${c}`);
      if (recusaDD) return Response.json({ metaDados: { resultado: recusaDD }, retorno: null });
      return Response.json({
        metaDados: { resultado: 'Sucesso' },
        retorno: { cpf: c, nome: DONO[c], telefones: [] },
      });
    }
    const cpf = q.get('cpfcnpj') ?? '';
    consultas.push(cpf || `nome:${q.get('nome')}`);
    return Response.json({ nome: DONO[cpf] ?? q.get('nome'), cpf: cpf || DO_CREDOR });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('buscarContato: o telefone tem que ser do credor', () => {
  it('CPF do Diário é de outra pessoa: descarta e segue pro tribunal', async () => {
    partes = [{ name: 'ANA SOUZA LIMA', main_document: DO_CREDOR }];
    const r = await buscarContato(sb, {
      ...pedido,
      textoDiario: `ANA SOUZA LIMA, CPF ${DO_ADVOGADO}`,
    });
    expect(consultas).toEqual([DO_ADVOGADO, DO_CREDOR]);
    expect(r).toMatchObject({ ok: true, cpfOrigem: 'judit', aConfirmar: false });
    expect(gravado).toHaveLength(1);
    expect(gravado[0]).toMatchObject({ busca_por: 'cpf', cpf_origem: 'judit', custo_brl: 1.5 });
  });

  it('a Judit só tem outra parte com o mesmo primeiro nome: não usa, vai pelo nome', async () => {
    partes = [{ name: 'ANA CORSINI', main_document: DO_ADVOGADO }];
    const r = await buscarContato(sb, pedido);
    expect(consultarTribunal).toHaveBeenCalled();
    expect(consultas).toEqual(['nome:ANA SOUZA LIMA']);
    expect(r).toMatchObject({ ok: true, buscaPor: 'nome', aConfirmar: true });
  });

  it('CPF do cadastro com outro nome: mostra, mas pede pra confirmar', async () => {
    const r = await buscarContato(sb, { ...pedido, cpf: DO_ADVOGADO });
    expect(consultas).toEqual([DO_ADVOGADO]);
    expect(r).toMatchObject({ ok: true, cpfOrigem: 'cadastro', aConfirmar: true });
  });
});

describe('buscarContato: a chave CONTATO_FONTE', () => {
  const comDD = () => vi.stubEnv('CONTATO_FONTE', 'directdata');

  it('sem a chave, usa só a Credilink', async () => {
    const r = await buscarContato(sb, { ...pedido, cpf: DO_CREDOR });
    expect(consultas).toEqual([DO_CREDOR]);
    expect(r).toMatchObject({ ok: true, fonte: 'credilink' });
  });

  it('com directdata, usa só a Direct Data e grava o preço dela', async () => {
    comDD();
    const r = await buscarContato(sb, { ...pedido, cpf: DO_CREDOR });
    expect(consultas).toEqual([`dd:${DO_CREDOR}`]);
    expect(r).toMatchObject({ ok: true, fonte: 'directdata', encontrado: true });
    expect(gravado[0]).toMatchObject({ fonte: 'directdata', custo_brl: 0.36 });
  });

  it('CPF do Diário é de outra pessoa: descarta e segue pro tribunal', async () => {
    comDD();
    partes = [{ name: 'ANA SOUZA LIMA', main_document: DO_CREDOR }];
    const r = await buscarContato(sb, {
      ...pedido,
      textoDiario: `ANA SOUZA LIMA, CPF ${DO_ADVOGADO}`,
    });
    expect(consultas).toEqual([`dd:${DO_ADVOGADO}`, `dd:${DO_CREDOR}`]);
    expect(r).toMatchObject({ ok: true, cpfOrigem: 'judit', aConfirmar: false });
    expect(gravado[0]).toMatchObject({ custo_brl: 0.72 });
  });

  it('sem CPF: não chama ninguém, não cobra e avisa', async () => {
    comDD();
    const r = await buscarContato(sb, pedido);
    expect(consultas).toEqual([]);
    expect(r).toMatchObject({ ok: true, encontrado: false, contato: null });
    expect(gravado[0]).toMatchObject({ erro: 'sem_cpf', custo_brl: 0, cpf_origem: null });
  });

  it('sem CPF porque a Judit está sem saldo: é falha, e dá pra tentar de novo', async () => {
    comDD();
    vi.mocked(juditSemSaldo).mockResolvedValueOnce(true);
    const r = await buscarContato(sb, pedido);
    expect(r).toMatchObject({ ok: false, semSaldo: true });
    expect(gravado[0]).toMatchObject({ erro: 'judit_sem_saldo', custo_brl: 0 });
  });

  it('sem saldo ou token recusado é falha, não "não achou"', async () => {
    comDD();
    recusaDD = 'Saldo insuficiente';
    const r = await buscarContato(sb, { ...pedido, cpf: DO_CREDOR });
    expect(r.ok).toBe(false);
    expect(gravado[0]).toMatchObject({ encontrado: false, custo_brl: 0 });
    expect(gravado[0].erro).toBeTruthy();
  });

  it('CPF não encontrado é resposta, e é cobrada', async () => {
    comDD();
    recusaDD = 'CPF não encontrado';
    const r = await buscarContato(sb, { ...pedido, cpf: DO_CREDOR });
    expect(r).toMatchObject({ ok: true, encontrado: false });
    expect(gravado[0]).toMatchObject({ erro: null, custo_brl: 0.36 });
  });

  it('chave escrita errada não gasta em nenhuma', async () => {
    vi.stubEnv('CONTATO_FONTE', 'direct');
    expect((await buscarContato(sb, { ...pedido, cpf: DO_CREDOR })).ok).toBe(false);
    expect(consultas).toEqual([]);
  });

  it.each([2, null])('teto do dia batido ou sem conseguir contar (%s): não gasta', async (n) => {
    vi.stubEnv('CONTATO_LIMITE_DIA', '2');
    pagasHoje = n;
    expect((await buscarContato(sb, { ...pedido, cpf: DO_CREDOR })).ok).toBe(false);
    expect(consultas).toEqual([]);
    expect(gravado).toEqual([]);
  });
});
