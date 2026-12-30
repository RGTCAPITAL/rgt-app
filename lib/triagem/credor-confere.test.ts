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
    ['MARTA DE SOUZA LIMA', 'Sra. Marta de Souza Lima'],
    ['MARTA DE SOUZA LIMA', 'Autora: Marta de Souza Lima'],
    ['MARTA DE SOUZA LIMA', 'Sucessão de Marta de Souza Lima'],
    ['MARTA DE SOUZA LIMA', 'Marta de Souza Lima (sucessora de José Lima Prado)'],
    ['JOSE LIMA PRADO', 'Espólio de José Lima Prado (inventariante: Helena Prado Couto)'],
  ])('mesma pessoa: %s × %s', (doBanco, daIA) => {
    expect(credorConfere(doBanco, daIA)).toBe(true);
  });
  it.each([
    ['RUI SALES MOTA - PE', 'Marta de Souza Lima'],
    ['HELENA PRADO COUTO', 'J. R. O. S. (menor, representado por Helena Prado Couto)'],
    ['MARTA DE SOUZA LIMA', 'Marta Prado Couto'],
    ['HELENA PRADO COUTO', 'Marta de Souza Lima, representada por Helena Prado Couto'],
    ['HELENA PRADO COUTO', 'Marta de Souza Lima (advogada: Helena Prado Couto)'],
    ['HELENA PRADO COUTO', 'Helena Prado Couto (representante do menor J. R. O. S.)'],
    ['HELENA PRADO COUTO', 'Helena Prado Couto, curadora de Marta de Souza Lima'],
    ['RUI SALES MOTA', 'Rui Sales Mota (advogado, honorários)'],
    ['JOSE LIMA PRADO', 'José Lima Prado Filho'],
  ])('outra pessoa: %s × %s', (doBanco, daIA) => {
    expect(credorConfere(doBanco, daIA)).toBe(false);
  });
  it('"Fulana, herdeira de Sicrana": o credor é a Fulana, e o outro nome não ajuda a casar', () => {
    const ia = 'Helena Prado Couto, herdeira de Marta de Souza Lima';
    expect(credorConfere('HELENA PRADO COUTO', ia)).toBe(true);
    expect(credorConfere('HELENA PRADO LIMA', ia)).toBe(false);
    expect(credorConfere('MARTA DE SOUZA LIMA', ia)).toBe(false);
    expect(credorConfere('MARTA DE SOUZA LIMA', 'Herdeiros de Marta de Souza Lima')).toBe(true);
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
    expect(x.motivo_em_uma_frase).toMatch(/RUI SALES MOTA.*Marta de Souza Lima/);
    expect(x.pendencias).toContain('Pedir o ofício.');
    expect(x.pendencias.at(-1)).toMatch(/Precatório expedido/);
  });
  it('o nome do Banco é outro autor do processo: o valor lido não é dele, também confere', () => {
    const x = conferirCredor(r({ outros_credores: ['Helena Prado Couto'] }), 'HELENA PRADO COUTO');
    expect(x.decisao).toBe('CONFERIR');
    expect(x.motivo_em_uma_frase).toMatch(/mais de um credor/);
  });
  it('a leitura não achou o nome do credor: "vale ligar" não passa', () => {
    const x = conferirCredor(r({ credor: ' ' }), 'MARTA DE SOUZA LIMA');
    expect(x.decisao).toBe('CONFERIR');
    expect(x.motivo_em_uma_frase).toMatch(/não achou o nome/);
  });
  it('Banco sem nome: não mexe, a lista já trava por falta do nome', () => {
    expect(conferirCredor(r(), null)).toEqual(r());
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
    expect(x.ok && x.resultado.motivo_em_uma_frase).toMatch(/Não deu para comparar/);
  });
  it('se o banco estourar, a leitura paga não se perde', async () => {
    const quebrado = {
      from: () => {
        throw new Error('fora');
      },
    } as unknown as SupabaseClient;
    const l = { ok: true as const, resultado: r(), custoUsd: 1 };
    const x = await comCredorConferido(quebrado, 'id', l);
    expect(x.ok && x.resultado.decisao).toBe('CONFERIR');
  });
  it('leitura que falhou passa igual', async () => {
    const l = { ok: false as const, erro: 'x', custoUsd: 0 };
    expect(await comCredorConferido(banco('RUI'), 'id', l)).toEqual(l);
  });
});
