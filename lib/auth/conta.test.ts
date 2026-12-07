import { describe, expect, it } from 'vitest';
import {
  fraseCredoresLiberados,
  impedimentos,
  paginaDoConvite,
  problemaNaSenha,
  type ResumoExclusao,
} from './conta';

const VAZIO: ResumoExclusao = {
  credores: 0,
  historico: 0,
  mensagens: 0,
  disparos: 0,
  operacoes: 0,
  passos: 0,
  pareceres: 0,
};

describe('problemaNaSenha', () => {
  it('aceita senha de 8+ caracteres repetida igual', () => {
    expect(problemaNaSenha('rgt-2026!', 'rgt-2026!')).toBeNull();
  });

  it('recusa senha curta antes de olhar a repetição', () => {
    expect(problemaNaSenha('abc', 'abc')).toMatch(/pelo menos 8/);
  });

  it('recusa quando as duas não batem', () => {
    // Sem senha antiga pra comparar, um erro de digitação aqui trancaria a
    // pessoa pra fora logo no primeiro acesso.
    expect(problemaNaSenha('rgt-2026!', 'rgt-2026?')).toMatch(/não são iguais/);
  });
});

describe('paginaDoConvite', () => {
  it('leva o token pra página de criar senha, sem gastar o link', () => {
    expect(paginaDoConvite('abc123')).toBe('/criar-senha?token_hash=abc123');
  });

  it('escapa o token: ele não pode quebrar o endereço', () => {
    expect(paginaDoConvite('a&b=c')).toBe('/criar-senha?token_hash=a%26b%3Dc');
  });
});

describe('impedimentos', () => {
  it('conta que nunca trabalhou pode ser excluída', () => {
    expect(impedimentos(VAZIO)).toEqual([]);
  });

  it('credor na pasta não impede: ele volta pra Sem dono', () => {
    expect(impedimentos({ ...VAZIO, credores: 7 })).toEqual([]);
  });

  it('lista cada tipo de registro, com singular e plural', () => {
    expect(
      impedimentos({ ...VAZIO, historico: 1, mensagens: 12, operacoes: 5, passos: 3 }),
    ).toEqual([
      '1 registro no histórico de credores',
      '12 mensagens de WhatsApp enviadas',
      '5 operações',
      '3 mudanças de etapa em operações',
    ]);
  });

  it('disparo e parecer também seguram a conta', () => {
    expect(impedimentos({ ...VAZIO, disparos: 1, pareceres: 2 })).toEqual([
      '1 disparo de WhatsApp',
      '2 pareceres',
    ]);
  });
});

describe('fraseCredoresLiberados', () => {
  it('sem credores não diz nada', () => {
    expect(fraseCredoresLiberados(0)).toBeNull();
  });

  it('singular e plural', () => {
    expect(fraseCredoresLiberados(1)).toBe('O credor da pasta volta pra "Sem dono".');
    expect(fraseCredoresLiberados(16)).toBe('Os 16 credores da pasta voltam pra "Sem dono".');
  });
});
