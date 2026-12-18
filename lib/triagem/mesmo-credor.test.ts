import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/djen/client', () => ({ buscarPorCnj: vi.fn() }));

import type { SupabaseClient } from '@supabase/supabase-js';
import { comMesmoCredor, soFaltaValor, somar } from './mesmo-credor';
import type { ResultadoTriagem } from './schema';

// Números e nomes fictícios (repo público).
const CNJ = (n: number) => `000000${n}0120268020001`;

const r = (extra: Partial<ResultadoTriagem> = {}): ResultadoTriagem => ({
  decisao: 'DESCARTAR',
  confianca: 'alta',
  motivo_em_uma_frase: 'O valor é pequeno.',
  fase: 'expedido',
  pago_em_parte: false,
  so_valor_baixo: true,
  tipo: 'precatorio',
  credor: 'Pessoa de Teste',
  outros_credores: [],
  devedor: 'Estado de Alagoas',
  esfera: 'estadual',
  duvidas: [],
  provas: [],
  pendencias: [],
  quem_resolve: 'nada',
  gancho_para_ligacao: '',
  valor_do_credor: 30_000,
  ...extra,
});

describe('soFaltaValor', () => {
  it('tirado só pelo valor, ou conferir da gestão com valor baixo', () => {
    expect(soFaltaValor(r())).toBe(true);
    expect(
      soFaltaValor(
        r({ decisao: 'CONFERIR', quem_resolve: 'regra_da_rgt', valor_do_credor: 60_000 }),
      ),
    ).toBe(true);
  });
  it('pago, RPV, município, outro problema ou leitura antiga: não', () => {
    expect(soFaltaValor(r({ so_valor_baixo: false }))).toBe(false);
    expect(soFaltaValor(r({ so_valor_baixo: undefined as unknown as boolean }))).toBe(false);
    expect(soFaltaValor(r({ tipo: 'rpv' }))).toBe(false);
    expect(soFaltaValor(r({ esfera: 'municipal' }))).toBe(false);
    expect(soFaltaValor(r({ decisao: 'CONFERIR', quem_resolve: 'juridico' }))).toBe(false);
    expect(soFaltaValor(r({ decisao: 'BOM', valor_do_credor: 90_000 }))).toBe(false);
  });
});

describe('somar', () => {
  it('três de R$ 30 mil da mesma pessoa: a gestão olha o conjunto', () => {
    const x = somar(r(), [
      { numero: CNJ(1), valor: 30_000 },
      { numero: CNJ(2), valor: 30_000 },
    ]);
    expect(x).toMatchObject({ decisao: 'CONFERIR', quem_resolve: 'regra_da_rgt' });
    expect(x.pendencias[0]).toMatch(/mais 2 processos/);
    expect(x.pendencias[0]).toMatch(/Somados, dão R\$ 90\.000\. Confirme se é a mesma pessoa/);
  });
  it('valor que falta não é tratado como zero: alguém olha', () => {
    expect(somar(r(), [{ numero: CNJ(1), valor: null }]).pendencias[0]).toMatch(
      /Somados, dão R\$ 30\.000, sem contar 1 ainda sem valor\./,
    );
    expect(
      somar(r({ valor_do_credor: 0 }), [{ numero: CNJ(1), valor: null }]).pendencias[0],
    ).toMatch(/Falta o valor de 1\. Confirme/);
  });
  it('sozinho, conjunto pequeno ou nome em processos demais: fica como estava', () => {
    expect(somar(r(), []).decisao).toBe('DESCARTAR');
    expect(somar(r({ valor_do_credor: 10_000 }), [{ numero: CNJ(1), valor: 12_000 }]).decisao).toBe(
      'DESCARTAR',
    );
    const muitos = Array.from({ length: 11 }, (_, i) => ({ numero: String(i), valor: 30_000 }));
    expect(somar(r(), muitos).decisao).toBe('DESCARTAR');
  });
});

describe('comMesmoCredor', () => {
  const linha = (id: string, n: number, extra = {}) => ({
    id,
    numero_processo: CNJ(n),
    esfera: 'Estadual',
    ente_devedor_nome: 'ESTADO DE ALAGOAS',
    tribunal: 'TJAL',
    cedente_nome_provavel: 'PESSOA DE TESTE',
    tipo_requisicao: 'Precatório',
    red_flags: [],
    valor_face: null,
    ...extra,
  });
  const banco = (linhas: unknown[], leituras: unknown[] = [], erro: string | null = null) => {
    const nomes: string[] = [];
    const sb = {
      from: (t: string) => {
        const q: Record<string, unknown> = {
          ilike: (_: string, n: string) => (nomes.push(n), q),
          returns: async () => ({
            data: t === 'processo_triagens' ? leituras : linhas,
            error: erro && { message: erro },
          }),
          maybeSingle: async () => ({ data: { numero_processo: CNJ(9) }, error: null }),
        };
        for (const m of ['select', 'in', 'order', 'limit', 'eq', 'not']) q[m] = () => q;
        return q;
      },
    } as unknown as SupabaseClient;
    return { sb, nomes };
  };
  const leitura = (x = r()) => ({ ok: true as const, resultado: x, custoUsd: 0.1 });
  const decide = async (b: ReturnType<typeof banco>, x = r()) =>
    (await comMesmoCredor(b.sb, 'este', leitura(x))).resultado;

  it('acha os outros, usa o valor lido e não conta o próprio processo', async () => {
    const b = banco(
      [linha('este', 9), linha('copia', 9), linha('a', 1), linha('b', 2)],
      [
        { prospeccao_id: 'a', decisao: 'DESCARTAR', resultado: r({ valor_do_credor: 28_000 }) },
        { prospeccao_id: 'b', decisao: 'CONFERIR', resultado: r({ valor_do_credor: 40_000 }) },
      ],
    );
    const x = await decide(b);
    expect(x.decisao).toBe('CONFERIR');
    expect(x.pendencias[0]).toMatch(/mais 2 processos.*R\$ 98\.000/);
  });
  it('outro já pago, RPV, de município ou de outro estado não soma', async () => {
    const b = banco(
      [
        linha('pago', 1),
        linha('rpv', 2, { tipo_requisicao: 'RPV' }),
        linha('mun', 3, { esfera: 'Municipal' }),
        linha('sp', 4, { ente_devedor_nome: 'ESTADO DE SAO PAULO', tribunal: 'TJSP' }),
      ],
      [{ prospeccao_id: 'pago', decisao: 'DESCARTAR', resultado: r({ so_valor_baixo: false }) }],
    );
    expect((await decide(b)).decisao).toBe('DESCARTAR');
  });
  it('nome solto não procura; curinga no nome não vira busca aberta', async () => {
    const b = banco([linha('a', 1)]);
    expect((await decide(b, r({ credor: 'Maria' }))).decisao).toBe('DESCARTAR');
    expect(b.nomes).toEqual([]);
    await decide(b, r({ credor: 'Pessoa% de_Teste' }));
    expect(b.nomes).toEqual(['Pessoa\\% de\\_Teste']);
  });
  it('banco fora do ar: a leitura paga volta como veio', async () => {
    const calar = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await decide(banco([], [], 'caiu'))).decisao).toBe('DESCARTAR');
    calar.mockRestore();
  });
});
