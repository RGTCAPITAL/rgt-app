import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/djen/client', () => ({ buscarPorCnj: vi.fn() }));

import type { Assunto } from '@/lib/djen/assunto';
import type { Candidato } from '@/lib/triagem/fila-leitura';
import { combina, devedorDe, doDevedor, voltaDaBusca } from './rodar';
import { DEVEDORES, type Busca } from './busca';

// Nomes e números fictícios (repo público).
type L = Record<string, unknown>;

/** Um Supabase de mentira, em memória, com o que a busca usa. */
let n = 0;
function bancoFalso(t: Record<string, L[]>) {
  const from = (nome: string) => {
    const filtros: ((l: L) => boolean)[] = [];
    let faixa: [number, number] | null = null;
    let acao: 'ler' | 'mudar' | 'apagar' = 'ler';
    let mudanca: L = {};
    let novas: L[] | null = null;
    const ver = (l: L): L => {
      const x: L = { ...l };
      if (nome === 'busca_execucoes')
        x.busca = t.buscas_programadas.find((b) => b.id === l.busca_id);
      if (nome === 'processo_triagens')
        x.quem_resolve = (l.resultado as L | null)?.quem_resolve ?? null;
      return x;
    };
    const rodar = () => {
      const tabela = (t[nome] ??= []);
      if (novas) return { data: novas.map(ver), error: null };
      const achadas = tabela.filter((l) => filtros.every((f) => f(l)));
      if (acao === 'mudar') achadas.forEach((l) => Object.assign(l, mudanca));
      if (acao === 'apagar') t[nome] = tabela.filter((l) => !achadas.includes(l));
      const visiveis = achadas.map(ver);
      return { data: faixa ? visiveis.slice(faixa[0], faixa[1] + 1) : visiveis, error: null };
    };
    const um = async () => ({ data: rodar().data[0] ?? null, error: null });
    const gravar = (l: L | L[]) => {
      novas = [l].flat().map((x) => ({
        id: `n${++n}`,
        status: 'rodando',
        iniciada_em: new Date(AGORA).toISOString(),
        created_at: new Date(AGORA).toISOString(),
        ...x,
      }));
      (t[nome] ??= []).push(...novas);
      return q;
    };
    const q: Record<string, unknown> = {
      select: () => q,
      order: () => q,
      returns: () => q,
      not: () => q,
      or: () => q,
      limit: () => q,
      eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
      neq: (c: string, v: unknown) => (filtros.push((l) => l[c] !== v), q),
      in: (c: string, v: unknown[]) => (filtros.push((l) => v.includes(l[c])), q),
      lte: (c: string, v: string) => (filtros.push((l) => !!l[c] && String(l[c]) <= v), q),
      gte: (c: string, v: string) => (filtros.push((l) => String(l[c]) >= v), q),
      range: (a: number, b: number) => ((faixa = [a, b]), q),
      update: (m: L) => ((acao = 'mudar'), (mudanca = m), q),
      delete: () => ((acao = 'apagar'), q),
      insert: gravar,
      upsert: gravar,
      single: um,
      maybeSingle: um,
      then: (ok: (r: unknown) => unknown) => Promise.resolve(rodar()).then(ok),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const AGORA = Date.parse('2026-12-18T22:30:00-03:00');
const HORA = '2026-12-19T01:00:00.000Z'; // sexta, 22h em Brasília

const campos = (extra: Partial<Busca> = {}): Busca => ({
  nome: 'Teste',
  devedores: ['inss'],
  assuntos: ['auxilio_acidente'],
  tribunais: [],
  fases: [],
  valorMinimo: null,
  valorMaximo: null,
  quantos: 10,
  repetir: 'semanal',
  dias: [5],
  hora: 22,
  ...extra,
});

const processo = (i: number, extra: L = {}): L => ({
  id: `p${i}`,
  numero_processo: `${String(i).padStart(7, '0')}0120264036301`,
  status: 'enriquecido',
  esfera: 'Federal',
  tribunal: 'TRF3',
  ente_devedor_nome: 'INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS',
  cedente_nome_provavel: 'PESSOA DE TESTE',
  tipo_requisicao: null,
  red_flags: [],
  nota: 50,
  ...extra,
});

let t: Record<string, L[]>;
let pagos: string[];
beforeEach(() => {
  pagos = [];
  t = {
    buscas_programadas: [{ id: 'b1', campos: campos(), ativa: true, proxima_em: HORA }],
    busca_execucoes: [],
    busca_processos: [],
    processo_triagens: [],
    prospeccao_precatorios: [processo(1), processo(2), processo(3)],
  };
  vi.useFakeTimers({ now: AGORA });
  vi.setSystemTime(AGORA); // o relógio de mentira passa de um teste para o outro
});

/** A olhada: por padrão todos são de auxílio-acidente; grava na linha, como a de verdade. */
const olhada =
  (assuntos: Record<string, Assunto[]> = {}, fracos: string[] = []) =>
  async (_: SupabaseClient, p: { id: string }) => {
    const o = {
      nivel: fracos.includes(p.id) ? (3 as const) : (1 as const),
      motivo: 'cita R$ 150.000',
      assuntos: assuntos[p.id] ?? ['auxilio_acidente' as const],
    };
    const l = t.prospeccao_precatorios.find((x) => x.id === p.id)!;
    Object.assign(l, {
      assuntos: o.assuntos,
      olhada_nivel: o.nivel,
      olhada_motivo: o.motivo,
      olhada_em: new Date(AGORA).toISOString(),
    });
    return o;
  };

const volta = (
  extra: Partial<Parameters<typeof voltaDaBusca>[1]> = {},
  decisao = 'BOM',
  custo = 0.1,
) =>
  voltaDaBusca(bancoFalso(t), {
    inicioDoDia: '2026-12-18T00:00:00-03:00',
    limiteUsdDia: 100,
    tempoMs: 60_000,
    paralelo: 1,
    ver: olhada(),
    ler: async (c: Candidato) => {
      pagos.push(c.id);
      return {
        ok: true,
        resultado: { decisao, quem_resolve: 'nada' },
        custoUsd: custo,
        modelo: 'teste',
      } as never;
    },
    ...extra,
  });

describe('voltaDaBusca', () => {
  it('na hora marcada: acha, lê, conta e marca a semana que vem', async () => {
    const r = await volta();
    expect(r).toMatchObject({ fim: 'acabou', encontrados: 3, lidos: 3, vale_ligar: 3 });
    expect(r!.gasto_usd).toBeCloseTo(0.3);
    expect(t.buscas_programadas[0].proxima_em).toBe('2026-12-26T01:00:00.000Z');
    expect(t.busca_execucoes[0]).toMatchObject({ status: 'feita', parou: 'acabou' });
    expect(await volta()).toBeNull();
  });

  it('perdeu a hora há dias: espera a próxima; a de hoje, ainda que por pouco, roda', async () => {
    t.buscas_programadas[0].proxima_em = '2026-12-12T01:00:00.000Z';
    vi.setSystemTime(Date.parse('2026-12-16T10:00:00-03:00'));
    expect(await volta()).toBeNull();
    expect(t.buscas_programadas[0].proxima_em).toBe(HORA);
    expect(pagos).toEqual([]);

    t.buscas_programadas[0].proxima_em = '2026-12-12T01:00:00.000Z';
    vi.setSystemTime(AGORA);
    expect(await volta()).toMatchObject({ encontrados: 3 });
    expect(t.buscas_programadas[0].proxima_em).toBe('2026-12-26T01:00:00.000Z');
  });

  it('antes da hora ou pausada: não roda nem gasta', async () => {
    t.buscas_programadas[0].proxima_em = '2026-12-19T03:00:00.000Z';
    expect(await volta()).toBeNull();
    t.buscas_programadas[0] = { ...t.buscas_programadas[0], proxima_em: HORA, ativa: false };
    expect(await volta()).toBeNull();
    expect(pagos).toEqual([]);
  });

  it('outro assunto, outro devedor e o mesmo processo em duas linhas ficam de fora', async () => {
    t.prospeccao_precatorios.push(
      processo(4, { ente_devedor_nome: 'UNIÃO FEDERAL' }),
      processo(1, { id: 'copia' }),
    );
    const r = await volta({ ver: olhada({ p2: ['aposentadoria_idade'], p3: [] }) });
    expect(r).toMatchObject({ encontrados: 1, lidos: 1 });
    expect(pagos).toEqual(['p1']);
  });

  it('para na quantidade pedida', async () => {
    t.buscas_programadas[0].campos = campos({ quantos: 2 });
    expect(await volta()).toMatchObject({ fim: 'quantidade', encontrados: 2, lidos: 2 });
  });

  it('processo fraco não ocupa a vaga de um bom, mas completa a quantidade', async () => {
    t.buscas_programadas[0].campos = campos({ quantos: 2 });
    const ver = olhada({}, ['p1']);
    expect(await volta({ ver })).toMatchObject({ fim: 'quantidade', encontrados: 2 });
    expect(pagos).toEqual(['p2', 'p3']);
  });

  it('faltando bons, os fracos entram e são lidos por último', async () => {
    const r = await volta({ ver: olhada({}, ['p1', 'p2']) });
    expect(r).toMatchObject({ fim: 'acabou', encontrados: 3 });
    expect(pagos).toEqual(['p3', 'p1', 'p2']);
  });

  it('já pago e sem conta aprovada não ocupam vaga, nem faltando bons', async () => {
    const ver = async (_: SupabaseClient, p: { id: string }) => ({
      nivel: p.id === 'p1' ? (1 as const) : (3 as const),
      motivo: {
        p1: 'cita R$ 150.000',
        p2: 'já pago ou encerrado · requisição já feita',
        p3: 'a conta ainda não foi aprovada · já está na fase de cobrança',
      }[p.id]!,
      assuntos: ['auxilio_acidente' as const],
    });
    expect(await volta({ ver })).toMatchObject({ fim: 'acabou', encontrados: 1 });
    expect(pagos).toEqual(['p1']);

    // Quem pede a fase de cobrança quer ver quem espera a conta; pago, nunca.
    t.buscas_programadas[0] = {
      ...t.buscas_programadas[0],
      proxima_em: HORA,
      campos: campos({ fases: ['cobranca', 'precatorio'] }),
    };
    pagos = [];
    await volta({ ver });
    expect(pagos).toEqual(['p3']);
  });

  it('vários assuntos e vários devedores: entra quem tem qualquer um deles', async () => {
    t.buscas_programadas[0].campos = campos({
      devedores: ['inss', 'ensino'],
      assuntos: ['auxilio_acidente', 'trabalhista', 'nao_identificado'],
    });
    t.prospeccao_precatorios.push(
      processo(4, { ente_devedor_nome: 'UNIVERSIDADE FEDERAL DE TESTE' }),
      processo(5, { ente_devedor_nome: 'UNIÃO FEDERAL' }),
    );
    const ver = olhada({ p2: ['pensao'], p3: [], p4: ['trabalhista'] });
    await volta({ ver });
    expect(pagos.sort()).toEqual(['p1', 'p3', 'p4']);
  });

  it('acabou o limite do dia: continua aberta e termina no dia seguinte', async () => {
    const hoje = { limiteUsdDia: 1 };
    // Cada uma reserva US$ 0,60 e custa US$ 0,50: só cabe uma por dia.
    const r = await volta(hoje, 'BOM', 0.5);
    expect(r).toMatchObject({ fim: null, esperar: true, falha: null, lidos: 1 });
    expect(t.busca_execucoes[0]).toMatchObject({ status: 'rodando', parou: 'amanha' });

    vi.setSystemTime(AGORA + 24 * 3600_000);
    const amanha = { inicioDoDia: '2026-12-19T00:00:00-03:00', limiteUsdDia: 100 };
    expect(await volta(amanha)).toMatchObject({ fim: 'acabou', lidos: 3, esperar: false });
    expect(t.busca_execucoes).toHaveLength(1);
  });

  it('chegou a vez seguinte com a anterior aberta: fecha uma e a outra lê o que faltou', async () => {
    await volta({ limiteUsdDia: 1 }, 'BOM', 0.5);
    vi.setSystemTime(Date.parse('2026-12-25T22:05:00-03:00'));
    const r = await volta({ inicioDoDia: '2026-12-25T00:00:00-03:00' });
    expect(t.busca_execucoes[0]).toMatchObject({ status: 'feita', parou: 'nova_vez' });
    expect(r).toMatchObject({ fim: 'acabou', encontrados: 2, lidos: 2 });
  });

  it('sem ler: só separa, a IA não lê', async () => {
    expect(await volta({ semLer: true })).toMatchObject({
      fim: 'so_busca',
      encontrados: 3,
      lidos: 0,
    });
    expect(pagos).toEqual([]);
  });

  it('já lido não é pago de novo: aprovado conta, recusado fica de fora', async () => {
    const lido = (p: string, decisao: string) => ({
      id: `l-${p}`,
      prospeccao_id: p,
      decisao,
      erro: null,
      modelo: 'teste',
      custo_usd: 0.1,
      created_at: '2026-12-10T12:00:00.000Z',
    });
    t.processo_triagens.push(lido('p1', 'BOM'), lido('p2', 'DESCARTAR'));
    const r = await volta();
    expect(r).toMatchObject({ encontrados: 2, lidos: 1, vale_ligar: 2 });
    expect(r!.gasto_usd).toBeCloseTo(0.1);
    expect(pagos).toEqual(['p3']);
  });

  it('Diário fora do ar: não fecha, guarda o motivo e continua de onde parou', async () => {
    const r = await volta({ ver: async () => null });
    expect(r).toMatchObject({ fim: null, encontrados: 0 });
    expect(r!.falha).toMatch(/Diário não responde/);
    expect(t.busca_execucoes[0].status).toBe('rodando');
    expect(await volta()).toMatchObject({ fim: 'acabou', encontrados: 3, falha: null });
    expect(t.busca_execucoes).toHaveLength(1);
  });

  it('pausada no meio: termina a leitura que começou e não começa outra', async () => {
    const r = await volta({
      ler: async (c: Candidato) => {
        pagos.push(c.id);
        t.buscas_programadas[0].ativa = false;
        return {
          ok: true,
          resultado: { decisao: 'BOM' },
          custoUsd: 0.1,
          modelo: 'teste',
        } as never;
      },
    });
    expect(r).toMatchObject({ fim: 'pausada', lidos: 1 });
    expect(pagos).toHaveLength(1);
  });

  it('uma vez só: roda mesmo atrasada e não marca outra', async () => {
    t.buscas_programadas[0] = {
      ...t.buscas_programadas[0],
      campos: campos({ repetir: 'uma_vez' }),
      proxima_em: '2026-12-12T01:00:00.000Z',
    };
    expect(await volta()).toMatchObject({ encontrados: 3 });
    expect(t.buscas_programadas[0].proxima_em).toBeNull();
  });
});

describe('combina', () => {
  const b = { assuntos: [], fases: [], valorMinimo: 100_000, valorMaximo: 500_000 };
  const o = (motivo: string) => ({ motivo, assuntos: [] });
  it('valor de fora da faixa sai; sem valor no texto fica para a IA descobrir', () => {
    expect(combina(b, o('cita R$ 150.000'))).toBe(true);
    expect(combina(b, o('maior valor citado é R$ 99.999'))).toBe(false);
    expect(combina(b, o('cita R$ 600.000'))).toBe(false);
    expect(combina(b, o('cálculo aprovado'))).toBe(true);
  });
  it('fase: qualquer uma das escolhidas', () => {
    const pedido = o('cita R$ 150.000 · requisição já feita');
    expect(combina({ ...b, fases: ['precatorio'] }, pedido)).toBe(true);
    expect(combina({ ...b, fases: ['calculo', 'cobranca'] }, pedido)).toBe(false);
    expect(combina({ ...b, fases: ['precatorio', 'calculo'] }, o('cálculo aprovado'))).toBe(true);
    expect(combina({ ...b, fases: ['sentenca'] }, o('sem publicação no Diário'))).toBe(false);
  });
  it('do Estado de Alagoas, só precatório já pedido', () => {
    expect(combina(b, o('cálculo aprovado'), true)).toBe(false);
    expect(combina(b, o('requisição já feita'), true)).toBe(true);
  });
});

describe('quem deve', () => {
  const l = (nome: string | null, esfera: string | null = 'Federal', tribunal = 'TRF3') =>
    processo(1, { ente_devedor_nome: nome, esfera, tribunal }) as never;
  it.each([
    ['UNIÃO FEDERAL (AGU) - DF', 'uniao'],
    ['ADVOCACIA GERAL DA UNIAO', 'uniao'],
    ['UNIÃO FEDERAL (PGFN)', 'uniao'],
    ['INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS', 'inss'],
    ['AGêNCIA DO INSS DE CIDADE DE TESTE', 'inss'],
    ['UNIVERSIDADE FEDERAL DE PERNAMBUCO - UFPE', 'ensino'],
    ['INSTITUTO FEDERAL DE EDUCACAO, CIENCIA E TECNOLOGIA', 'ensino'],
    ['INCRA', 'outros_federais'],
    [null, 'nao_identificado'],
  ])('%s → %s', (nome, esperado) => {
    expect(devedorDe(l(nome))).toBe(esperado);
    expect(DEVEDORES.some((d) => d.key === esperado)).toBe(true);
    expect(doDevedor(l(nome), [])).toBe(true);
  });
  it('Correios e CASAL a RGT não compra: nenhuma busca traz', () => {
    const fora = [
      l('EMPRESA BRASILEIRA DE CORREIOS E TELEGRAFOS'),
      l('COMPANHIA DE SANEAMENTO DE ALAGOAS', 'Estadual', 'TJAL'),
    ];
    for (const linha of fora) {
      expect(devedorDe(linha)).toBeNull();
      expect(doDevedor(linha, [])).toBe(false);
    }
  });
  it('estado: só Alagoas; município e outro estado não', () => {
    expect(devedorDe(l('ESTADO DE ALAGOAS', 'Estadual', 'TJAL'))).toBe('alagoas');
    expect(devedorDe(l('ESTADO DE BAHIA', 'Estadual', 'TJBA'))).toBeNull();
    expect(devedorDe(l('MUNICIPIO DE TESTE', 'Municipal', 'TJAL'))).not.toBe('inss');
    expect(devedorDe(l(null, null, 'TRT2'))).toBe('nao_identificado');
  });
});
