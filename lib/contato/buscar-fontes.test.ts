import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/triagem/tribunal', () => ({ consultarTribunal: vi.fn() }));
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

import { consultarTribunal } from '@/lib/triagem/tribunal';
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

const sb = {
  from: (tabela: string) =>
    tabela === 'contato_buscas'
      ? {
          insert: async (l: Record<string, unknown>) => {
            gravado.push(l);
            return { error: null };
          },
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
  vi.stubEnv('CREDILINK_USUARIO', 'u');
  vi.stubEnv('CREDILINK_SENHA', 's');
  vi.stubEnv('CREDILINK_SIGLA', 'x');
  vi.stubGlobal('fetch', async (url: string) => {
    const q = new URL(url).searchParams;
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
