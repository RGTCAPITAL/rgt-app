import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { avisarOperacaoNova, avisarPastaNova } from './gravar';

/**
 * Cliente falso: cada tabela devolve uma resposta fixa, e o insert em
 * `notificacoes` é guardado para conferir. Nada sai da máquina.
 */
type Resposta = { data?: unknown; error?: { message: string; code?: string } | null };

function clienteFalso(tabelas: Record<string, Resposta>, erroInsert: Resposta['error'] = null) {
  const inseridos: Record<string, unknown>[] = [];
  const sb = {
    from(tabela: string) {
      const r = { data: null, error: null, ...tabelas[tabela] };
      const consulta = {
        select: () => consulta,
        eq: () => consulta,
        in: () => consulta,
        maybeSingle: () => Promise.resolve(r),
        then: (ok: (v: typeof r) => unknown, falha?: (e: unknown) => unknown) =>
          Promise.resolve(r).then(ok, falha),
        insert: (linhas: Record<string, unknown>[]) => {
          inseridos.push(...linhas);
          return Promise.resolve({ error: erroInsert });
        },
      };
      return consulta;
    },
  };
  return { sb: sb as unknown as SupabaseClient, inseridos };
}

const CHECK_RECUSOU = {
  message:
    'new row for relation "notificacoes" violates check constraint "notificacoes_tipo_check"',
  code: '23514',
};

afterEach(() => vi.restoreAllMocks());

describe('avisarPastaNova', () => {
  it('um aviso por pessoa, com a quantidade dela, abrindo a tela Hoje', async () => {
    const { sb, inseridos } = clienteFalso({ usuarios: { data: { nome: 'Carla Mendes' } } });
    await avisarPastaNova(
      { donos: ['ana', 'bia', 'ana', 'gestora'], dia: '2999-01-01', autorId: 'gestora' },
      sb,
    );
    expect(inseridos).toHaveLength(2);
    expect(inseridos[0]).toMatchObject({
      destinatario: 'ana',
      tipo: 'pasta_nova',
      link: '/hoje',
      descricao: expect.stringContaining('Mandados por Carla Mendes'),
    });
    expect(inseridos[0].titulo).toMatch(/^Chegaram 2 credores na sua pasta de /);
    expect(inseridos[1]).toMatchObject({ destinatario: 'bia', tipo: 'pasta_nova' });
    expect(inseridos[1].titulo).toMatch(/^Chegou 1 credor na sua pasta de /);
  });

  it('quem distribuiu só para si mesmo não grava nada', async () => {
    const { sb, inseridos } = clienteFalso({});
    await avisarPastaNova({ donos: ['gestora'], dia: '2999-01-01', autorId: 'gestora' }, sb);
    expect(inseridos).toHaveLength(0);
  });

  it('banco ainda sem a migration 071: não lança, só avisa no log', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sb } = clienteFalso({ usuarios: { data: { nome: 'Carla' } } }, CHECK_RECUSOU);
    await expect(
      avisarPastaNova({ donos: ['ana'], dia: '2999-01-01', autorId: 'gestora' }, sb),
    ).resolves.toBeUndefined();
    expect(aviso).toHaveBeenCalledWith(
      '[avisos] pasta_nova não gravado:',
      expect.stringContaining('falta a migration 071'),
    );
  });

  it('sem a chave do servidor (como no npm test): não lança', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(
      avisarPastaNova({ donos: ['ana'], dia: '2999-01-01', autorId: 'gestora' }),
    ).resolves.toBeUndefined();
    expect(aviso).toHaveBeenCalledOnce();
  });
});

describe('avisarOperacaoNova', () => {
  const op = {
    operacaoId: 'op-1',
    credor: 'Joana Pereira Lima',
    valor: 427000,
    criadorId: 'estagiario',
    criadorNome: 'Bruno (Estagiário)',
  };

  it('avisa admin e gestão ativos, menos quem criou', async () => {
    const { sb, inseridos } = clienteFalso({
      perfis: { data: [{ id: 'p-admin' }, { id: 'p-gestao' }] },
      usuarios: { data: [{ id: 'renato' }, { id: 'gestora' }, { id: 'estagiario' }] },
    });
    await avisarOperacaoNova(op, sb);
    expect(inseridos.map((l) => l.destinatario)).toEqual(['renato', 'gestora']);
    expect(inseridos[0]).toMatchObject({
      tipo: 'operacao_nova',
      link: '/operacoes/op-1',
      descricao: 'Criada por Bruno',
    });
    expect(inseridos[0].titulo).toMatch(/^Operação nova: Joana Pereira Lima · R\$\s427\.000,00$/);
  });

  it('banco ainda sem a migration 071: não lança, só avisa no log', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sb } = clienteFalso(
      { perfis: { data: [{ id: 'p-admin' }] }, usuarios: { data: [{ id: 'renato' }] } },
      CHECK_RECUSOU,
    );
    await expect(avisarOperacaoNova(op, sb)).resolves.toBeUndefined();
    expect(aviso).toHaveBeenCalledWith(
      '[avisos] operacao_nova não gravado:',
      expect.stringContaining('falta a migration 071'),
    );
  });

  it('falha ao ler a equipe: não lança e não grava', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sb, inseridos } = clienteFalso({ perfis: { error: { message: 'rede caiu' } } });
    await expect(avisarOperacaoNova(op, sb)).resolves.toBeUndefined();
    expect(inseridos).toHaveLength(0);
    expect(aviso).toHaveBeenCalledWith('[avisos] operacao_nova não gravado:', 'rede caiu');
  });

  it('sem a chave do servidor (como no npm test): não lança', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(avisarOperacaoNova(op)).resolves.toBeUndefined();
    expect(aviso).toHaveBeenCalledOnce();
  });
});
