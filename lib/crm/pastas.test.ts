import { describe, expect, it } from 'vitest';
import { contar, credores, fraseResumoDia, montarPastas, type LinhaPasta } from './pastas';

const L = (dono_id: string | null, status: string): LinhaPasta => ({ dono_id, status });

describe('contar', () => {
  it('separa novos, em conversa e ganhos; perdido não conta como ativo', () => {
    expect(
      contar([
        L('a', 'novo'),
        L('a', 'novo'),
        L('a', 'em_contato'),
        L('a', 'qualificado'),
        L('a', 'proposta_enviada'),
        L('a', 'ganho'),
        L('a', 'perdido'),
      ]),
    ).toEqual({ novos: 2, agendados: 0, emConversa: 3, ganhos: 1, ativos: 6 });
  });

  it('credor distribuído pra um dia que não chegou fica em agendados', () => {
    const linhas: LinhaPasta[] = [
      { dono_id: 'a', status: 'novo', distribuido_para: '2026-12-08' },
      { dono_id: 'a', status: 'novo', distribuido_para: '2026-12-07' },
      { dono_id: 'a', status: 'novo', distribuido_para: '2026-12-01' },
      { dono_id: 'a', status: 'novo', distribuido_para: null },
    ];
    expect(contar(linhas, '2026-12-07')).toMatchObject({ novos: 3, agendados: 1, ativos: 4 });
    // Sem a data de hoje, todo Novo conta como novo.
    expect(contar(linhas)).toMatchObject({ novos: 4, agendados: 0 });
  });
});

describe('montarPastas', () => {
  const funcionarios = [
    { id: 'b', nome: 'Roberta' },
    { id: 'a', nome: 'Beatriz' },
    { id: 'c', nome: 'Cecília' },
  ];

  it('"Todos" primeiro, pessoas em ordem alfabética, inclusive quem ainda não tem credor', () => {
    const pastas = montarPastas([L('a', 'novo'), L('b', 'ganho')], funcionarios);
    expect(pastas.map((p) => p.nome)).toEqual(['Todos', 'Beatriz', 'Cecília', 'Roberta']);
    expect(pastas[0]).toMatchObject({ chave: 'todos', ativos: 2, novos: 1, ganhos: 1 });
    expect(pastas[2]).toMatchObject({ chave: 'c', ativos: 0 });
  });

  it('"Sem dono" só aparece quando existe credor sem dono, e vai por último', () => {
    expect(montarPastas([L('a', 'novo')], funcionarios).some((p) => p.chave === 'sem-dono')).toBe(
      false,
    );
    const pastas = montarPastas([L(null, 'novo'), L('a', 'novo')], funcionarios);
    expect(pastas.at(-1)).toMatchObject({ chave: 'sem-dono', novos: 1 });
    expect(pastas[0].novos).toBe(2);
  });

  it('dono fora da lista (conta desativada) não some', () => {
    const pastas = montarPastas([L('x', 'em_contato')], funcionarios);
    expect(pastas.find((p) => p.chave === 'x')).toMatchObject({
      nome: 'Conta desativada',
      emConversa: 1,
    });
  });
});

describe('credores', () => {
  it('singular e plural', () => {
    expect(credores(1)).toBe('1 credor');
    expect(credores(16)).toBe('16 credores');
  });
});

describe('fraseResumoDia', () => {
  it('sem nada hoje', () => {
    expect(fraseResumoDia(undefined)).toEqual({ feito: 'nada ainda', ultimo: null });
    expect(fraseResumoDia({ abertos: 0, mensagens: 0, etapas: 0, ultimo: null }).feito).toBe(
      'nada ainda',
    );
  });

  it('junta o que fez e a hora do último movimento em São Paulo', () => {
    expect(
      fraseResumoDia({ abertos: 12, mensagens: 1, etapas: 3, ultimo: '2026-12-07T18:42:10+00:00' }),
    ).toEqual({ feito: 'abriu 12 · 1 msg · 3 etapas', ultimo: 'último às 15:42' });
  });

  it('mexeu em credor sem abrir, mandar mensagem ou mudar etapa não é "nada ainda"', () => {
    expect(
      fraseResumoDia({ abertos: 0, mensagens: 0, etapas: 0, ultimo: '2026-12-07T21:07:42+00:00' }),
    ).toEqual({ feito: 'mexeu em credores', ultimo: 'último às 18:07' });
  });

  it('só mostra o que aconteceu', () => {
    expect(
      fraseResumoDia({ abertos: 0, mensagens: 5, etapas: 0, ultimo: '2026-12-07T13:05:00Z' }).feito,
    ).toBe('5 msgs');
  });
});
