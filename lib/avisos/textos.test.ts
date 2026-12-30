import { describe, expect, it } from 'vitest';
import { TAREFA } from '@/lib/fluxo/passagens';
import {
  avisoCertidoes,
  avisoConferencia,
  avisoOperacaoNova,
  avisoPastaNova,
  contarPorDono,
  nomeCurto,
  qualPasta,
} from './textos';

// Terça-feira, 22/12/2026 (dia do teste). Quarta 23; sexta 25; segunda 28.
const HOJE = '2026-12-22';

describe('qualPasta', () => {
  it('hoje (ou dia que já passou) é "de hoje"', () => {
    expect(qualPasta(HOJE, HOJE)).toBe('de hoje');
    expect(qualPasta('2026-12-21', HOJE)).toBe('de hoje');
  });

  it('o dia seguinte é "de amanhã" com a data', () => {
    expect(qualPasta('2026-12-23', HOJE)).toBe('de amanhã (23/12)');
  });

  it('na sexta, a pasta de segunda leva o nome do dia', () => {
    expect(qualPasta('2026-12-28', '2026-12-25')).toBe('de segunda (28/12)');
  });

  it('amanhã vira o mês e o ano', () => {
    expect(qualPasta('2027-01-01', '2026-12-31')).toBe('de amanhã (01/01)');
  });
});

describe('avisoPastaNova', () => {
  it('um credor, hoje: singular', () => {
    expect(avisoPastaNova(1, HOJE, HOJE, 'Carla Mendes')).toEqual({
      titulo: 'Chegou 1 credor na sua pasta de hoje',
      descricao: 'Mandado por Carla Mendes. Já está na tela Hoje.',
    });
  });

  it('vários credores, hoje: plural', () => {
    expect(avisoPastaNova(3, HOJE, HOJE, 'Carla Mendes')).toEqual({
      titulo: 'Chegaram 3 credores na sua pasta de hoje',
      descricao: 'Mandados por Carla Mendes. Já estão na tela Hoje.',
    });
  });

  it('amanhã: diz quando aparece', () => {
    expect(avisoPastaNova(16, '2026-12-23', HOJE, 'Carla Mendes')).toEqual({
      titulo: 'Chegaram 16 credores na sua pasta de amanhã (23/12)',
      descricao: 'Mandados por Carla Mendes. Aparecem na tela Hoje em 23/12.',
    });
    expect(avisoPastaNova(1, '2026-12-23', HOJE, 'Carla Mendes').descricao).toBe(
      'Mandado por Carla Mendes. Aparece na tela Hoje em 23/12.',
    );
  });

  it('na sexta, para segunda', () => {
    expect(avisoPastaNova(2, '2026-12-28', '2026-12-25', 'Carla Mendes').titulo).toBe(
      'Chegaram 2 credores na sua pasta de segunda (28/12)',
    );
  });

  it('tira o cargo do nome de quem mandou', () => {
    expect(avisoPastaNova(2, HOJE, HOJE, 'Carla (Diretora Operacional)').descricao).toBe(
      'Mandados por Carla. Já estão na tela Hoje.',
    );
  });

  it('sem nome de quem mandou: "pela gestão"', () => {
    for (const autor of [null, undefined, '', '   ']) {
      expect(avisoPastaNova(2, HOJE, HOJE, autor).descricao).toBe(
        'Mandados pela gestão. Já estão na tela Hoje.',
      );
    }
  });
});

describe('contarPorDono', () => {
  it('conta quantos credores cada pessoa recebeu', () => {
    const m = contarPorDono(['ana', 'bia', 'ana', 'ana', 'bia'], 'gestora');
    expect([...m]).toEqual([
      ['ana', 3],
      ['bia', 2],
    ]);
  });

  it('quem distribuiu para si mesmo não recebe aviso', () => {
    const m = contarPorDono(['ana', 'gestora', 'gestora'], 'gestora');
    expect([...m]).toEqual([['ana', 1]]);
    expect(contarPorDono(['gestora'], 'gestora').size).toBe(0);
  });

  it('lista vazia: ninguém para avisar', () => {
    expect(contarPorDono([], 'gestora').size).toBe(0);
  });
});

describe('avisoOperacaoNova', () => {
  it('nome do credor e valor com centavos', () => {
    const t = avisoOperacaoNova('Joana Pereira Lima', 427000, 'Teste Estagiário');
    // O Intl põe um espaço que não quebra linha depois do "R$".
    expect(t.titulo).toMatch(/^Operação nova: Joana Pereira Lima · R\$\s427\.000,00$/);
    expect(t.descricao).toBe('Criada por Teste Estagiário');
  });

  it('centavos de verdade não somem', () => {
    expect(avisoOperacaoNova('Joana', 1234.5, 'Ana').titulo).toMatch(/R\$\s1\.234,50$/);
  });

  it('sem nome de quem criou', () => {
    expect(avisoOperacaoNova('Joana', 100000, null).descricao).toBe('Criada por alguém da equipe');
    expect(avisoOperacaoNova('Joana', 100000, '  ').descricao).toBe('Criada por alguém da equipe');
  });

  it('tira o cargo do nome de quem criou', () => {
    expect(avisoOperacaoNova('Joana', 100000, 'Bruno (Estagiário)').descricao).toBe(
      'Criada por Bruno',
    );
  });

  it('sem nome do credor ou sem valor, mostra só o que tem', () => {
    expect(avisoOperacaoNova('', 100000, 'Ana').titulo).toMatch(
      /^Operação nova: R\$\s100\.000,00$/,
    );
    expect(avisoOperacaoNova('Joana', 0, 'Ana').titulo).toBe('Operação nova: Joana');
    expect(avisoOperacaoNova('Joana', Number.NaN, 'Ana').titulo).toBe('Operação nova: Joana');
    expect(avisoOperacaoNova(null, null, 'Ana').titulo).toBe('Operação nova');
  });
});

describe('avisoCertidoes', () => {
  const nada = { limpas: 0, incompletas: 0, pendencias: 0, conferir: 0, aMao: 0, falhas: 0 };

  it.each([
    [{ limpas: 5 }, 'Joana: certidões prontas', '5 limpas'],
    [
      { limpas: 1, pendencias: 2, conferir: 1, falhas: 1 },
      'Joana: certidões prontas, 2 com pendência',
      '1 limpa · 1 para conferir · 1 não veio: tente de novo',
    ],
    [
      { pendencias: 1 },
      'Joana: certidões prontas, 1 com pendência',
      'Abra os documentos para ver.',
    ],
    [{ falhas: 2 }, 'Joana: as certidões não vieram', '2 não vieram: tente de novo'],
    [
      { limpas: 1, incompletas: 2, aMao: 1, falhas: 1 },
      'Joana: certidões prontas',
      '1 limpa · 2 incompletas · 1 para tirar à mão · 1 não veio: tente de novo',
    ],
    [{ aMao: 1 }, 'Joana: as certidões não vieram', '1 para tirar à mão'],
  ])('%j', (n, titulo, descricao) => {
    expect(avisoCertidoes('Joana', { ...nada, ...n })).toEqual({ titulo, descricao });
  });
});

describe('avisoConferencia', () => {
  it('o que dá para comprar vem primeiro, com milhar e sem as situações zeradas', () => {
    expect(
      avisoConferencia('lista de Alagoas', { livre: 1432, so_advogado: 120, credor_vendeu: 300 }),
    ).toEqual({
      titulo: 'Planilha conferida: lista de Alagoas',
      descricao:
        '1.432 sem sinal de venda · 120 em que só o advogado vendeu · 300 que o credor já vendeu',
    });
  });

  it('os mesmos grupos da tela; erro pede para tentar de novo', () => {
    expect(
      avisoConferencia('x', { conferir: 2, em_analise: 3, sem_publicacao: 4, erro: 1 }).descricao,
    ).toBe(
      '3 com venda em análise · 2 para conferir · 4 sem publicação · 1 que não deu para consultar: tente de novo',
    );
  });

  it('lista só de outro tribunal: não inventa número', () => {
    expect(avisoConferencia('  ', { outro_tribunal: 9 })).toEqual({
      titulo: 'Planilha conferida: sua lista',
      descricao: 'Abra para ver o resultado.',
    });
  });
});

describe('nomeCurto', () => {
  it('limpa espaços e tira o cargo', () => {
    expect(nomeCurto('  Ana Souza  ')).toBe('Ana Souza');
    expect(nomeCurto('Ana (Gestão)')).toBe('Ana');
    expect(nomeCurto(null)).toBe('');
  });
});

describe('títulos das tarefas que a migration 071 reconhece', () => {
  // A função notif_tarefa_nova (migration 071) troca o aviso destas quatro
  // tarefas por um texto próprio, procurando o começo do título. Se um destes
  // nomes mudar em lib/fluxo/passagens.ts, mudar também o SQL da 071
  // (supabase/migrations/20261223180740_071_avisos.sql), senão o aviso volta
  // a sair como "Nova tarefa: ...".
  it('Parecer jurídico, Pedido do jurídico, Estagiário respondeu e Certidões e Serasa', () => {
    expect(TAREFA.parecerJuridico).toBe('Parecer jurídico');
    expect(TAREFA.pedidoDoJuridico).toBe('Pedido do jurídico');
    expect(TAREFA.respostaAoJuridico).toBe('Estagiário respondeu');
    expect(TAREFA.certidoes).toBe('Certidões e Serasa');
  });
});
