import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Salvar "Informações do cedente". O estado (UF) decide de qual órgão saem as
 * certidões: só entra o que está na lista, e em branco não apaga o que o
 * "Puxar certidões" gravou. Banco simulado, dados inventados.
 */

const mundo = vi.hoisted(() => ({
  podeSalvar: true,
  gravados: [] as { tabela: string; campos: Record<string, unknown> }[],
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/auth/roles', () => ({
  exigirPerfil: async () =>
    mundo.podeSalvar ? { ok: true, userId: 'eu' } : { ok: false, error: 'Sem permissão.' },
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (tabela: string) => {
      const gravar = (campos: Record<string, unknown>) => {
        mundo.gravados.push({ tabela, campos });
        return { error: null };
      };
      return {
        update: (campos: Record<string, unknown>) => ({ eq: async () => gravar(campos) }),
        upsert: async (campos: Record<string, unknown>) => gravar(campos),
      };
    },
  }),
}));

import { salvarCedente, type DadosCedente } from './actions';

const FORM: DadosCedente = {
  tipo_pessoa: 'fisica',
  rg: '',
  rg_orgao: '',
  data_nascimento: '1950-01-31',
  naturalidade: '',
  naturalidade_uf: '',
  profissao: '',
  nome_pai: '',
  nome_mae: '',
  telefone: '',
  email: '',
  estado_civil: 'solteiro',
  e_notariado: false,
  cep: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade: 'Maceió',
  uf: 'AL',
  banco: '',
  agencia: '',
  conta: '',
  tipo_conta: '',
  pix_tipo: '',
  pix_chave: '',
};
const salvar = (campos: Partial<DadosCedente> = {}) =>
  salvarCedente('op-1', { ...FORM, ...campos });
const cadastro = () => mundo.gravados.find((g) => g.tabela === 'operacao_cedente')?.campos;

beforeEach(() => {
  mundo.podeSalvar = true;
  mundo.gravados = [];
});

describe('salvarCedente: o estado do credor', () => {
  it.each(['AL', 'al', ' Al '])('%j: grava AL', async (uf) => {
    expect(await salvar({ uf })).toEqual({ ok: true });
    expect(cadastro()).toMatchObject({ operacao_id: 'op-1', uf: 'AL', atualizado_por: 'eu' });
  });

  it.each(['Alagoas', 'XX', 'A', 'toString'])(
    '%j não está na lista: não grava nada',
    async (uf) => {
      expect(await salvar({ uf })).toEqual({ ok: false, error: 'Escolha a UF na lista.' });
      expect(mundo.gravados).toEqual([]);
    },
  );

  it.each(['', '  '])('em branco (%j): salva o resto e não mexe na UF', async (uf) => {
    expect(await salvar({ uf })).toEqual({ ok: true });
    expect(cadastro()).toMatchObject({ cidade: 'Maceió' });
    expect(cadastro()).not.toHaveProperty('uf');
  });

  it('os outros campos em branco são apagados', async () => {
    await salvar({ cidade: ' ' });
    expect(cadastro()).toMatchObject({ cidade: null, uf: 'AL' });
  });

  it('sem permissão: não grava nada', async () => {
    mundo.podeSalvar = false;
    expect(await salvar()).toEqual({ ok: false, error: 'Sem permissão.' });
    expect(mundo.gravados).toEqual([]);
  });
});
