import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/djen/client', () => ({ buscarPorCnj: vi.fn() }));

import type { SupabaseClient } from '@supabase/supabase-js';
import { comCredorConferido, conferirCredor, credorConfere } from './credor-confere';
import type { ResultadoTriagem } from './schema';

// Nomes inventados (repo público).
const r = (extra: Partial<ResultadoTriagem> = {}): ResultadoTriagem => ({
  decisao: 'BOM',
  confianca: 'alta',
  motivo_em_uma_frase: 'Precatório expedido.',
  fase: 'expedido',
  pago_em_parte: false,
  so_valor_baixo: false,
  tipo: 'precatorio',
  credor: 'Marta de Souza Lima',
  outros_credores: [],
  devedor: 'INSS',
  esfera: 'federal',
  duvidas: [],
  provas: [],
  pendencias: ['Pedir o ofício.'],
  quem_resolve: 'nada',
  gancho_para_ligacao: 'Oi',
  valor_do_credor: 150_000,
  ...extra,
});
const banco = (nome: string | null, erro = false) => {
  const q = {
    select: () => q,
    eq: () => q,
    maybeSingle: async () =>
      erro
        ? { data: null, error: { message: 'fora' } }
        : { data: { cedente_nome_provavel: nome }, error: null },
  };
  return { from: () => q } as unknown as SupabaseClient;
};

describe('credorConfere', () => {
  it.each([
    ['MARTA DE SOUZA LIMA', 'Marta de Souza Lima'],
    ['MARTA DE SOUZA LIMA (ESPÓLIO)', 'Espólio de Marta de Souza Lima'],
    ['MARTA DE SOUZA LIMA', 'Herdeiros de Marta de Souza Lima'],
    ['MARTA DE SOUZA LIMA', 'Marta de Souza Lima e outros (3)'],
    ['MARTA DE SOUZA LIMA', 'MARTA SOUSA LIMA'],
  ])('mesma pessoa: %s × %s', (doBanco, daIA) => {
    expect(credorConfere(doBanco, daIA)).toBe(true);
  });
  it.each([
    ['RUI SALES MOTA - PE', 'Marta de Souza Lima'],
    ['HELENA PRADO COUTO', 'J. R. O. S. (menor, representado por Helena Prado Couto)'],
    ['MARTA DE SOUZA LIMA', 'Marta Prado Couto'],
    ['HELENA PRADO COUTO', 'Marta de Souza Lima, representada por Helena Prado Couto'],
    ['HELENA PRADO COUTO', 'Marta de Souza Lima (advogada: Helena Prado Couto)'],
  ])('outra pessoa: %s × %s', (doBanco, daIA) => {
    expect(credorConfere(doBanco, daIA)).toBe(false);
  });
  it('sem um dos nomes não há o que comparar', () => {
    expect(credorConfere(null, 'Marta de Souza Lima')).toBe(true);
    expect(credorConfere('MARTA DE SOUZA LIMA', '')).toBe(true);
  });
});

describe('conferirCredor', () => {
  it('"vale ligar" com outro credor vira Conferir, com os dois nomes no motivo', () => {
    const x = conferirCredor(r(), 'RUI SALES MOTA - PE');
    expect(x).toMatchObject({
      decisao: 'CONFERIR',
      quem_resolve: 'juridico',
      gancho_para_ligacao: '',
    });
    expect(x.pendencias[0]).toMatch(/RUI SALES MOTA/);
    expect(x.pendencias[0]).toMatch(/Marta de Souza Lima/);
    expect(x.pendencias[1]).toBe('Pedir o ofício.');
  });
  it('o nome do Banco é outro autor do processo: o valor lido não é dele, também confere', () => {
    const x = conferirCredor(r({ outros_credores: ['Helena Prado Couto'] }), 'HELENA PRADO COUTO');
    expect(x.decisao).toBe('CONFERIR');
    expect(x.pendencias[0]).toMatch(/mais de um credor/);
  });
  it('mesma pessoa, ou decisão que não é "vale ligar": não mexe', () => {
    expect(conferirCredor(r(), 'MARTA DE SOUZA LIMA')).toEqual(r());
    const fora = r({ decisao: 'DESCARTAR' });
    expect(conferirCredor(fora, 'RUI SALES MOTA')).toEqual(fora);
  });
});

describe('comCredorConferido', () => {
  it('lê o nome do Banco e compara', async () => {
    const l = { ok: true as const, resultado: r(), custoUsd: 1 };
    const x = await comCredorConferido(banco('RUI SALES MOTA'), 'id', l);
    expect(x.ok && x.resultado.decisao).toBe('CONFERIR');
  });
  it('sem conseguir ler o nome do Banco, "vale ligar" não passa sozinho', async () => {
    const l = { ok: true as const, resultado: r(), custoUsd: 1 };
    const x = await comCredorConferido(banco(null, true), 'id', l);
    expect(x.ok && x.resultado.decisao).toBe('CONFERIR');
    expect(x.ok && x.resultado.pendencias[0]).toMatch(/Não deu para comparar/);
  });
  it('leitura que falhou passa igual', async () => {
    const l = { ok: false as const, erro: 'x', custoUsd: 0 };
    expect(await comCredorConferido(banco('RUI'), 'id', l)).toEqual(l);
  });
});
