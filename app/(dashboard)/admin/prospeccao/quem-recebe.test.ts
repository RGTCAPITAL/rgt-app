import { describe, expect, it } from 'vitest';
import { podeReceber, todosRecebem } from './quem-recebe';

const conta = (id: string, slug: string | null, ativo = true) => ({
  id,
  ativo,
  perfil: slug ? { slug } : null,
});

describe('podeReceber', () => {
  it('só estagiário com a conta ativa', () => {
    expect(podeReceber(conta('ana', 'comercial'))).toBe(true);
    expect(podeReceber(conta('ana', 'comercial', false))).toBe(false);
    for (const slug of ['admin', 'gestao', 'juridico', 'broker', null])
      expect(podeReceber(conta('x', slug))).toBe(false);
  });
});

describe('todosRecebem', () => {
  const contas = [
    conta('ana', 'comercial'),
    conta('bia', 'comercial'),
    conta('gestora', 'gestao'),
    conta('saiu', 'comercial', false),
  ];

  it('aceita estagiários ativos, mesmo repetidos no rodízio', () => {
    expect(todosRecebem(['ana', 'bia', 'ana'], contas)).toBe(true);
  });

  it('um dono que não recebe recusa a distribuição inteira', () => {
    expect(todosRecebem(['ana', 'gestora'], contas)).toBe(false);
    expect(todosRecebem(['ana', 'saiu'], contas)).toBe(false);
    expect(todosRecebem(['ana', 'nao-existe'], contas)).toBe(false);
  });

  it('sem dono nenhum não distribui', () => {
    expect(todosRecebem([], contas)).toBe(false);
  });
});
