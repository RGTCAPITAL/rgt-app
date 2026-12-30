import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  avisarCertidoesProntas,
  avisarConferenciaPronta,
  avisarOperacaoNova,
  avisarPastaNova,
} from './gravar';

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

describe('avisarCertidoesProntas', () => {
  const clique = {
    operacaoId: 'op-1',
    lote: '1a2b3c4d-1111-4111-8111-111111111111',
    credor: 'Joana Pereira Lima',
    destinatarios: ['estagiario', 'renato'],
    limpas: 4,
    incompletas: 0,
    pendencias: 1,
    conferir: 0,
    aMao: 0,
    falhas: 0,
  };

  it('o mesmo aviso para cada pessoa, com link para as certidões', async () => {
    const { sb, inseridos } = clienteFalso({});
    expect(await avisarCertidoesProntas(clique, sb)).toBe(true);
    const aviso = {
      tipo: 'certidoes_prontas',
      titulo: 'Joana Pereira Lima: certidões prontas, 1 com pendência',
      descricao: '4 limpas',
      link: '/operacoes/op-1/documentos?bloco=certidoes&aviso=1a2b3c4d',
    };
    expect(inseridos).toEqual([
      { destinatario: 'estagiario', ...aviso },
      { destinatario: 'renato', ...aviso },
    ]);
  });

  it('outro clique na mesma operação: o link muda, para o "Abrir" funcionar de novo', async () => {
    const { sb, inseridos } = clienteFalso({});
    await avisarCertidoesProntas(clique, sb);
    await avisarCertidoesProntas({ ...clique, lote: '5e6f7a8b-1111-4111-8111-111111111111' }, sb);
    expect(new Set(inseridos.map((l) => l.link)).size).toBe(2);
  });

  it('ninguém para avisar: não grava nada, e não há o que tentar de novo', async () => {
    const { sb, inseridos } = clienteFalso({});
    expect(await avisarCertidoesProntas({ ...clique, destinatarios: [] }, sb)).toBe(true);
    expect(inseridos).toEqual([]);
  });

  // Quem chama desfaz o "avisado" e tenta de novo (lib/certidoes/puxar.ts).
  it.each<[string, () => SupabaseClient]>([
    ['o banco recusou', () => clienteFalso({}, { message: 'rede caiu' }).sb],
    [
      'a conexão caiu',
      () =>
        ({
          from: () => {
            throw new Error('rede caiu');
          },
        }) as unknown as SupabaseClient,
    ],
  ])('%s: não lança, põe no log e diz que não gravou', async (_nome, cliente) => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await avisarCertidoesProntas(clique, cliente())).toBe(false);
    expect(aviso).toHaveBeenCalledWith('[avisos] certidoes_prontas não gravado:', 'rede caiu');
  });
});

describe('avisarConferenciaPronta', () => {
  const pronta = {
    id: 'conf-1',
    nome: 'lista de Alagoas',
    destinatario: 'gestora',
    contagem: { livre: 3, credor_vendeu: 1 },
  };

  it('um aviso para quem subiu, com link para o resultado', async () => {
    const { sb, inseridos } = clienteFalso({});
    await avisarConferenciaPronta(pronta, sb);
    expect(inseridos).toEqual([
      {
        destinatario: 'gestora',
        tipo: 'conferencia_pronta',
        titulo: 'Planilha conferida: lista de Alagoas',
        descricao: '3 sem sinal de venda · 1 que o credor já vendeu',
        link: '/admin/prospeccao/conferir/conf-1',
      },
    ]);
  });

  it('o banco recusou: não lança, só avisa no log', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sb } = clienteFalso({}, { message: 'rede caiu' });
    await expect(avisarConferenciaPronta(pronta, sb)).resolves.toBeUndefined();
    expect(aviso).toHaveBeenCalledWith('[avisos] conferencia_pronta não gravado:', 'rede caiu');
  });
});
