import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import {
  separarEstoque,
  type BancoDaVolta,
  type Candidato,
  CUSTO_RESERVA_USD,
  ERRO_NAO_GRAVOU,
  type Gravacao,
  gravarLeitura,
  JANELA_TENTATIVAS_MS,
  LENDO,
  type LeituraAnterior,
  MODELO_PESSOA,
  type OpcoesVolta,
  RESERVA_BOTAO_VALE_MS,
  RESERVA_VALE_MS,
  reservaViva,
  reservar,
  rodarVolta,
  serve,
  situacao,
} from './fila-leitura';
import type { ResultadoTriagem } from './schema';

const AGORA = Date.parse('2026-12-17T12:00:00Z');
const ha = (ms: number) => new Date(AGORA - ms).toISOString();
const HORA = 3600_000;
let seq = 0;
const linha = (p: Partial<LeituraAnterior> & { ms: number }): LeituraAnterior => ({
  id: `t${++seq}`,
  decisao: p.decisao ?? null,
  erro: p.erro ?? null,
  modelo: p.modelo ?? 'claude-opus-5-5',
  custo_usd: p.custo_usd ?? 0,
  quem_resolve: p.quem_resolve ?? null,
  criado_por: p.criado_por ?? null,
  esfera: p.esfera ?? null,
  devedor: p.devedor ?? null,
  tribunal_numero: p.tribunal_numero ?? null,
  tribunal_viu: p.tribunal_viu ?? null,
  created_at: ha(p.ms),
});
const SEM_SALDO = 'A IA não respondeu. Pode ser falta de saldo ou instabilidade.';

describe('situacao: o que a fila faz com cada processo', () => {
  it('nunca lido: novo', () => {
    expect(situacao([], AGORA)).toBe('novo');
  });

  it('com decisão: não relê (BOM, DESCARTAR, CONFERIR comum)', () => {
    for (const decisao of ['BOM', 'DESCARTAR', 'CONFERIR'] as const)
      expect(situacao([linha({ decisao, ms: HORA })], AGORA)).toBe('decidido');
  });

  it('Acompanhar: vai pra passada que confere publicação nova', () => {
    expect(situacao([linha({ decisao: 'ACOMPANHAR', ms: HORA })], AGORA)).toBe('acompanhar');
  });

  it('Conferir que só esperava o tribunal: relê uma vez, não duas', () => {
    const c = () => linha({ decisao: 'CONFERIR', quem_resolve: 'dados_do_tribunal', ms: HORA });
    expect(situacao([c()], AGORA)).toBe('tribunal');
    expect(situacao([c(), c()], AGORA)).toBe('decidido');
  });

  it('a IA já viu os dados do tribunal e pediu mesmo assim: reler daria o mesmo', () => {
    const viu = linha({
      decisao: 'CONFERIR',
      quem_resolve: 'dados_do_tribunal',
      tribunal_numero: '00000010120268020001',
      tribunal_viu: 'true',
      ms: HORA,
    });
    expect(situacao([viu], AGORA)).toBe('decidido');
    expect(situacao([{ ...viu, tribunal_viu: 'false' }], AGORA)).toBe('tribunal');
  });

  it('decisão de pessoa nunca é relida', () => {
    expect(
      situacao([linha({ decisao: 'ACOMPANHAR', modelo: MODELO_PESSOA, ms: HORA })], AGORA),
    ).toBe('bloqueado');
  });

  it('alguém lendo agora: ocupado; reserva velha conta só como tentativa', () => {
    expect(situacao([linha({ erro: LENDO, ms: 60_000 })], AGORA)).toBe('ocupado');
    expect(
      situacao(
        [linha({ erro: LENDO, custo_usd: CUSTO_RESERVA_USD, ms: RESERVA_VALE_MS + 1 })],
        AGORA,
      ),
    ).toBe('novo');
  });

  it('reserva do botão morre antes: a tela desiste em 5 min', () => {
    const botao = { erro: LENDO, criado_por: 'u1' };
    expect(reservaViva({ ...botao, created_at: ha(RESERVA_BOTAO_VALE_MS - 1000) }, AGORA)).toBe(
      true,
    );
    expect(reservaViva({ ...botao, created_at: ha(RESERVA_BOTAO_VALE_MS + 1000) }, AGORA)).toBe(
      false,
    );
    expect(
      reservaViva(
        { erro: LENDO, criado_por: null, created_at: ha(RESERVA_BOTAO_VALE_MS + 1000) },
        AGORA,
      ),
    ).toBe(true);
  });

  it('falha barata do sistema (sem saldo) tenta de novo; três na semana, para', () => {
    const f = (h: number) => linha({ erro: SEM_SALDO, ms: h * HORA });
    expect(situacao([f(3), f(2)], AGORA)).toBe('novo');
    expect(situacao([f(3), f(2), f(1)], AGORA)).toBe('bloqueado');
  });

  it('as três falhas ficaram velhas (mais de uma semana): tenta de novo', () => {
    const velha = (h: number) => linha({ erro: SEM_SALDO, ms: JANELA_TENTATIVAS_MS + h * HORA });
    expect(situacao([velha(3), velha(2), velha(1)], AGORA)).toBe('novo');
  });

  it('falha cara do sistema: espera a semana e tenta mais uma vez; duas, para', () => {
    const cara = (ms: number) => linha({ erro: SEM_SALDO, custo_usd: 0.3, ms });
    expect(situacao([cara(JANELA_TENTATIVAS_MS + HORA)], AGORA)).toBe('novo');
    expect(
      situacao([cara(JANELA_TENTATIVAS_MS + 2 * HORA), cara(JANELA_TENTATIVAS_MS + HORA)], AGORA),
    ).toBe('bloqueado');
  });

  it('falha que custou caro, ou que é do próprio processo, não é repetida sozinha', () => {
    expect(situacao([linha({ erro: SEM_SALDO, custo_usd: 0.3, ms: HORA })], AGORA)).toBe(
      'bloqueado',
    );
    expect(
      situacao([linha({ erro: 'A resposta da IA ficou grande demais.', ms: HORA })], AGORA),
    ).toBe('bloqueado');
  });

  it('falhas antes da última decisão não contam', () => {
    const lista = [
      linha({ erro: 'A IA recusou ler este processo.', ms: 9 * HORA }),
      linha({ decisao: 'ACOMPANHAR', ms: 8 * HORA }),
    ];
    expect(situacao(lista, AGORA)).toBe('acompanhar');
  });
});

describe('serve: regras do Renato (17/12/2026) na fila', () => {
  const l = (p: Partial<Parameters<typeof serve>[0]>) => ({
    id: 'x',
    numero_processo: 'n',
    esfera: null,
    ente_devedor_nome: null,
    tribunal: null,
    cedente_nome_provavel: null,
    tipo_requisicao: null,
    red_flags: [],
    ...p,
  });

  it('de estado, só Alagoas', () => {
    expect(serve(l({ esfera: 'Estadual', ente_devedor_nome: 'Estado de São Paulo' }), 'novo')).toBe(
      false,
    );
    expect(serve(l({ esfera: 'Estadual', ente_devedor_nome: 'Estado de Alagoas' }), 'novo')).toBe(
      true,
    );
    // Sem o nome do devedor, a IA descobre lendo.
    expect(serve(l({ esfera: 'Estadual' }), 'novo')).toBe(true);
  });

  it('sem devedor num TJ de fora de Alagoas: não lê; no TJAL, TRT e TRF a IA descobre', () => {
    expect(serve(l({ tribunal: 'TJSP' }), 'novo')).toBe(false);
    for (const tribunal of ['TJAL', 'TRT2', 'TRF3'])
      expect(serve(l({ tribunal }), 'novo'), tribunal).toBe(true);
  });

  it('federal de qualquer lugar; município nunca', () => {
    expect(serve(l({ esfera: 'Federal', ente_devedor_nome: 'INSS' }), 'novo')).toBe(true);
    expect(serve(l({ esfera: 'Municipal' }), 'novo')).toBe(false);
  });

  it('Correios e CASAL: não gasta leitura, em passada nenhuma', () => {
    for (const nome of [
      'EMPRESA BRASILEIRA DE CORREIOS E TELEGRAFOS',
      'COMPANHIA DE SANEAMENTO DE ALAGOAS - CASAL',
    ])
      for (const passada of ['tribunal', 'novo', 'acompanhar', 'alerta'] as const)
        expect(serve(l({ esfera: 'Federal', ente_devedor_nome: nome }), passada)).toBe(false);
  });

  it('RPV federal espera a operação só de RPV: não lê', () => {
    expect(serve(l({ esfera: 'Federal', tipo_requisicao: 'RPV' }), 'rpv')).toBe(false);
    expect(
      serve(
        l({ esfera: 'Estadual', ente_devedor_nome: 'Estado de Alagoas', tipo_requisicao: 'RPV' }),
        'rpv',
      ),
    ).toBe(true);
  });

  it('alerta forte (vendido, fundo, pago) nunca', () => {
    expect(serve(l({ red_flags: ['1'] }), 'novo')).toBe(false);
  });

  it('sem o nome do devedor, o tribunal estadual diz o estado', () => {
    expect(serve(l({ esfera: 'Estadual', tribunal: 'TJSP' }), 'novo')).toBe(false);
    expect(serve(l({ esfera: 'Estadual', tribunal: 'TJAL' }), 'novo')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// A reserva, contra um banco de mentira com só o que ela usa.

type Linha = LeituraAnterior & { prospeccao_id: string; resultado: null };
function bancoDeTriagens() {
  const linhas: Linha[] = [];
  let relogio = AGORA;
  const sb = {
    from: () => {
      let ids: string[] | null = null;
      let apagar: string | null = null;
      const q = {
        insert: (l: Partial<Linha>) => {
          const nova = {
            ...l,
            id: `r${linhas.length + 1}`,
            decisao: null,
            resultado: null,
            quem_resolve: null,
            created_at: new Date((relogio += 1)).toISOString(),
          } as Linha;
          linhas.push(nova);
          return {
            select: () => ({ single: async () => ({ data: nova, error: null }) }),
          };
        },
        delete: () => q,
        eq: (_c: string, v: string) => ((apagar = v), q),
        select: () => q,
        in: (_c: string, v: string[]) => ((ids = v), q),
        order: () => q,
        range: async () => ({
          data: linhas.filter((l) => ids?.includes(l.prospeccao_id)),
          error: null,
        }),
        then: (ok: (v: unknown) => void) => {
          const i = linhas.findIndex((l) => l.id === apagar);
          if (i >= 0) linhas.splice(i, 1);
          ok({ error: null });
        },
      };
      return q;
    },
  };
  return { sb: sb as unknown as SupabaseClient, linhas };
}

describe('reservar', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  const robo = { criadoPor: null, ultimaDecisaoId: null };
  const pegou = (r: Awaited<ReturnType<typeof reservar>>) => r.ok;

  it('a reserva nasce com o custo estimado', async () => {
    const { sb, linhas } = bancoDeTriagens();
    expect(await reservar(sb, 'p1', robo)).toEqual({ ok: true, id: 'r1' });
    expect(linhas[0]).toMatchObject({ erro: LENDO, custo_usd: CUSTO_RESERVA_USD });
  });

  it('duas leituras ao mesmo tempo: nunca as duas ficam com o processo', async () => {
    const { sb, linhas } = bancoDeTriagens();
    const rs = await Promise.all([
      reservar(sb, 'p1', robo),
      reservar(sb, 'p1', { criadoPor: 'u1' }),
    ]);
    expect(rs.filter(pegou).length).toBeLessThanOrEqual(1);
    expect(linhas.length).toBe(rs.filter(pegou).length);
  });

  it('alguém já está lendo: a segunda larga', async () => {
    const { sb, linhas } = bancoDeTriagens();
    expect(pegou(await reservar(sb, 'p1', robo))).toBe(true);
    expect(await reservar(sb, 'p1', { criadoPor: 'u1' })).toEqual({ ok: false, motivo: 'ocupado' });
    expect(linhas).toHaveLength(1);
  });

  it('alguém decidiu entre a escolha e a reserva: larga', async () => {
    const { sb, linhas } = bancoDeTriagens();
    linhas.push({
      ...linha({ decisao: 'DESCARTAR', ms: 1000 }),
      id: 'd1',
      prospeccao_id: 'p1',
      resultado: null,
    });
    expect(await reservar(sb, 'p1', robo)).toEqual({ ok: false, motivo: 'mudou' });
    expect(linhas.map((l) => l.id)).toEqual(['d1']);
    // A pessoa (botão) lê mesmo com decisão.
    expect(pegou(await reservar(sb, 'p1', { criadoPor: 'u1' }))).toBe(true);
  });

  it('o gasto do dia, já com esta reserva, passou do limite: larga', async () => {
    const { sb, linhas } = bancoDeTriagens();
    const limite = { usd: 1, gastoDoDia: async () => 0.5 + CUSTO_RESERVA_USD };
    expect(await reservar(sb, 'p1', { ...robo, limite })).toEqual({ ok: false, motivo: 'limite' });
    expect(linhas).toHaveLength(0);
    const cabe = { usd: 1, gastoDoDia: async () => CUSTO_RESERVA_USD };
    expect(pegou(await reservar(sb, 'p1', { ...robo, limite: cabe }))).toBe(true);
  });
});

describe('gravarLeitura: o dinheiro já foi gasto', () => {
  function bancoQueFalha(falhas: number) {
    const updates: unknown[] = [];
    const sb = {
      from: () => ({
        update: (campos: unknown) => ({
          eq: async () => {
            updates.push(campos);
            return { error: updates.length <= falhas ? { message: 'fora do ar' } : null };
          },
        }),
      }),
    } as unknown as SupabaseClient;
    return { sb, updates };
  }
  const campos = {
    decisao: 'BOM' as const,
    resultado: {},
    erro: null,
    modelo: 'm',
    custo_usd: 0.3,
  };

  it('insiste até gravar', async () => {
    const { sb, updates } = bancoQueFalha(2);
    expect(await gravarLeitura(sb, 'r1', campos, [0, 0, 0])).toBe('gravou');
    expect(updates).toHaveLength(3);
  });

  it('não coube o resultado: grava ao menos o custo real e uma falha', async () => {
    const { sb, updates } = bancoQueFalha(4);
    expect(await gravarLeitura(sb, 'r1', campos, [0, 0, 0])).toBe('so_custo');
    expect(updates.at(-1)).toMatchObject({ erro: ERRO_NAO_GRAVOU, custo_usd: 0.3, decisao: null });
  });
});

// ---------------------------------------------------------------------------

const resultado = (decisao: ResultadoTriagem['decisao']) =>
  ({ decisao }) as unknown as ResultadoTriagem;
const ok = (decisao: ResultadoTriagem['decisao'], custoUsd = 0.1) => ({
  ok: true as const,
  resultado: resultado(decisao),
  custoUsd,
  modelo: 'm',
});

type Fake = BancoDaVolta & {
  gravados: { reserva: string; decisao: string | null; custo: number }[];
  largados: string[];
  varreduras: number;
};

function bancoFalso(opts: {
  ids: string[];
  gasto?: number;
  prontos?: number;
  esperando?: number;
  exigeTelefone?: boolean;
  reservaFalha?: Map<string, 'ocupado' | 'mudou' | 'limite'>;
  quebraNaEscolha?: boolean;
  gravacao?: Gravacao;
  /** Processo com o mesmo número de outro (duas planilhas). */
  numero?: (id: string) => string;
  semNome?: Set<string>;
}): Fake {
  let gasto = opts.gasto ?? 0;
  const fake: Fake = {
    gravados: [],
    largados: [],
    varreduras: 0,
    gastoDoDia: async () => gasto,
    // Como o banco: conta os "Vale ligar" gravados que a gestão consegue distribuir.
    estoque: async () => {
      const novos = fake.gravados.filter(
        (g) => g.decisao === 'BOM' && !opts.semNome?.has(g.reserva.slice(2)),
      ).length;
      const esperando = opts.esperando ?? 0;
      return opts.exigeTelefone
        ? { prontos: opts.prontos ?? 0, esperando: esperando + novos }
        : { prontos: (opts.prontos ?? 0) + novos, esperando };
    },
    async *candidatos(): AsyncGenerator<Candidato> {
      fake.varreduras++;
      if (opts.quebraNaEscolha) throw new Error('banco fora do ar');
      for (const id of opts.ids)
        yield {
          id,
          numero_processo: opts.numero?.(id) ?? `num-${id}`,
          direto: false,
          passada: 'novo',
          ultimaDecisaoId: null,
          contaNaMeta: !opts.semNome?.has(id),
        };
    },
    reservar: async (c) => {
      const motivo = opts.reservaFalha?.get(c.id);
      // Recusa por limite: outra volta (ou o botão) gastou ao mesmo tempo.
      if (motivo === 'limite') gasto += 1;
      if (motivo) return { ok: false, motivo };
      gasto += CUSTO_RESERVA_USD;
      return { ok: true, id: `r-${c.id}` };
    },
    gravar: async (reserva, c) => {
      const g = opts.gravacao ?? 'gravou';
      if (g !== 'nao') {
        // Só o custo: a decisão não ficou gravada.
        fake.gravados.push({
          reserva,
          decisao: g === 'gravou' ? c.decisao : null,
          custo: c.custo_usd,
        });
        gasto += c.custo_usd - CUSTO_RESERVA_USD;
      }
      return g;
    },
    largar: async (reserva) => {
      fake.largados.push(reserva);
      gasto -= CUSTO_RESERVA_USD;
    },
  };
  return fake;
}

const opcoes = (o: Partial<OpcoesVolta> = {}): OpcoesVolta => ({
  limiteUsdDia: 100,
  metaProntos: 16,
  tempoMs: 60_000,
  paralelo: 3,
  ler: async () => ok('DESCARTAR'),
  ...o,
});

describe('rodarVolta: quando a leitura para', () => {
  it('lê tudo uma vez só e confere a fila de novo antes de dizer que acabou', async () => {
    const b = bancoFalso({ ids: ['a', 'b', 'c', 'd'] });
    const r = await rodarVolta(b, opcoes());
    expect(r.parou).toBe('acabou');
    expect(b.gravados.map((g) => g.reserva).sort()).toEqual(['r-a', 'r-b', 'r-c', 'r-d']);
    expect(b.varreduras).toBe(2);
  });

  it('para na meta de "Vale ligar" esperando a gestão', async () => {
    const b = bancoFalso({ ids: ['a', 'b', 'c', 'd', 'e'], prontos: 14 });
    const r = await rodarVolta(b, opcoes({ paralelo: 1, ler: async () => ok('BOM') }));
    expect(r.parou).toBe('meta');
    expect(r.prontos).toBe(16);
    expect(b.gravados).toHaveLength(2);
  });

  it('já na meta: não lê nada', async () => {
    const ler = vi.fn();
    const r = await rodarVolta(bancoFalso({ ids: ['a'], prontos: 16 }), opcoes({ ler }));
    expect(r.parou).toBe('meta');
    expect(ler).not.toHaveBeenCalled();
  });

  it('aprovado sem telefone não bate a meta: diz que o que falta é o contato', async () => {
    const ler = vi.fn();
    const b = bancoFalso({ ids: ['a'], prontos: 12, esperando: 64, exigeTelefone: true });
    const r = await rodarVolta(b, opcoes({ ler, exigeTelefone: true }));
    expect(r).toMatchObject({ parou: 'contato', prontos: 12, esperando: 64 });
    expect(ler).not.toHaveBeenCalled();
  });

  it('aprovou agora: para de ler, mas a volta continua para buscar o telefone', async () => {
    const b = bancoFalso({ ids: ['a', 'b', 'c', 'd'], prontos: 14, exigeTelefone: true });
    const r = await rodarVolta(
      b,
      opcoes({ paralelo: 1, exigeTelefone: true, ler: async () => ok('BOM') }),
    );
    expect(b.gravados).toHaveLength(2);
    expect(r).toMatchObject({ parou: 'tempo', prontos: 14, esperando: 2 });
  });

  it('não passa do limite nem com três leituras ao mesmo tempo', async () => {
    const ids = Array.from({ length: 50 }, (_, i) => `p${i}`);
    let emAndamento = 0;
    let pico = 0;
    const b = bancoFalso({ ids });
    const r = await rodarVolta(
      b,
      opcoes({
        limiteUsdDia: 3,
        ler: async () => {
          emAndamento++;
          pico = Math.max(pico, emAndamento);
          await new Promise((fim) => setTimeout(fim, 5));
          emAndamento--;
          // O pior caso: cada leitura custa o que a reserva estimou.
          return ok('DESCARTAR', CUSTO_RESERVA_USD);
        },
      }),
    );
    expect(r.parou).toBe('limite');
    expect(r.gastoDia).toBeLessThanOrEqual(3);
    expect(b.gravados).toHaveLength(Math.floor(3 / CUSTO_RESERVA_USD));
    expect(pico).toBeLessThanOrEqual(3);
  });

  it('limite já estourado no começo: não lê nada', async () => {
    const ler = vi.fn();
    const r = await rodarVolta(
      bancoFalso({ ids: ['a'], gasto: 4.5 }),
      opcoes({ limiteUsdDia: 5, ler }),
    );
    expect(r.parou).toBe('limite');
    expect(ler).not.toHaveBeenCalled();
  });

  it('três falhas seguidas do sistema (sem saldo): para e grava cada uma com o custo', async () => {
    const b = bancoFalso({ ids: Array.from({ length: 10 }, (_, i) => `p${i}`) });
    const r = await rodarVolta(
      b,
      opcoes({
        paralelo: 1,
        ler: async () => ({
          ok: false,
          erro: SEM_SALDO,
          sistemico: true,
          custoUsd: 0.01,
          modelo: 'm',
        }),
      }),
    );
    expect(r.parou).toBe('erros');
    expect(b.gravados).toHaveLength(3);
    expect(b.gravados.every((g) => g.decisao === null && g.custo === 0.01)).toBe(true);
  });

  it('falhas do próprio processo não param a volta', async () => {
    const b = bancoFalso({ ids: Array.from({ length: 6 }, (_, i) => `p${i}`) });
    const r = await rodarVolta(
      b,
      opcoes({
        paralelo: 1,
        ler: async () => ({
          ok: false,
          erro: 'A IA recusou ler este processo.',
          custoUsd: 0.02,
          modelo: 'm',
        }),
      }),
    );
    expect(r.parou).toBe('acabou');
    expect(b.gravados).toHaveLength(6);
  });

  it('a leitura lançou: vira falha gravada, a reserva não fica presa', async () => {
    const b = bancoFalso({ ids: ['a'] });
    const r = await rodarVolta(
      b,
      opcoes({
        ler: async () => {
          throw new Error('boom');
        },
      }),
    );
    expect(b.gravados).toEqual([{ reserva: 'r-a', decisao: null, custo: 0 }]);
    expect(r.lidos[0].erro).toBe('Falha inesperada na leitura.');
  });

  it('banco fora do ar na escolha: para como falha, não como "acabou"', async () => {
    const r = await rodarVolta(bancoFalso({ ids: [], quebraNaEscolha: true }), opcoes());
    expect(r.parou).toBe('erros');
  });

  it('processo reservado por outro: pula sem gastar nem contar', async () => {
    const ler = vi.fn<OpcoesVolta['ler']>(async () => ok('DESCARTAR'));
    const b = bancoFalso({ ids: ['a', 'b'], reservaFalha: new Map([['a', 'ocupado']]) });
    const r = await rodarVolta(b, opcoes({ ler, maxLeituras: 1 }));
    expect(ler).toHaveBeenCalledTimes(1);
    expect(ler.mock.calls[0][0].numero_processo).toBe('num-b');
    expect(r.parou).toBe('max');
  });

  it('o banco recusou a reserva pelo limite (outra volta gastou): para', async () => {
    const ler = vi.fn();
    const b = bancoFalso({
      ids: ['a', 'b'],
      reservaFalha: new Map([
        ['a', 'limite'],
        ['b', 'limite'],
      ]),
    });
    const r = await rodarVolta(b, opcoes({ ler, paralelo: 1, limiteUsdDia: 0.7 }));
    expect(ler).not.toHaveBeenCalled();
    expect(r.parou).toBe('limite');
  });

  it('parou por limite estimado, mas as leituras saíram baratas: volta "tempo" pra repetir', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `p${i}`);
    const b = bancoFalso({ ids });
    const r = await rodarVolta(
      b,
      opcoes({
        paralelo: 3,
        limiteUsdDia: 1.5,
        maxLeituras: 2,
        ler: async () => ok('DESCARTAR', 0.05),
      }),
    );
    expect(r.parou).toBe('max');
    expect(r.gastoDia).toBeCloseTo(0.1);
  });

  it('o mesmo número em duas linhas do Banco: lê uma vez só', async () => {
    const ler = vi.fn<OpcoesVolta['ler']>(async () => ok('DESCARTAR'));
    const b = bancoFalso({
      ids: ['a', 'b', 'c'],
      numero: (id) => (id === 'c' ? 'outro' : 'igual'),
    });
    await rodarVolta(b, opcoes({ ler, paralelo: 1 }));
    expect(ler.mock.calls.map((c) => c[0].id)).toEqual(['a', 'c']);
  });

  it('"Vale ligar" sem nome do credor não conta na meta (a gestão não distribui)', async () => {
    const b = bancoFalso({ ids: ['a', 'b', 'c'], prontos: 15, semNome: new Set(['a', 'b']) });
    const r = await rodarVolta(b, opcoes({ paralelo: 1, ler: async () => ok('BOM') }));
    expect(b.gravados).toHaveLength(3);
    expect(r.parou).toBe('meta');
  });

  it('a leitura devolveu null (tribunal não respondeu): larga a reserva e segue', async () => {
    const b = bancoFalso({ ids: ['a', 'b'] });
    const r = await rodarVolta(
      b,
      opcoes({ paralelo: 1, ler: async (c) => (c.id === 'a' ? null : ok('DESCARTAR')) }),
    );
    expect(b.largados).toEqual(['r-a']);
    expect(b.gravados.map((g) => g.reserva)).toEqual(['r-b']);
    expect(r.lidos).toHaveLength(1);
    expect(r.gastoDia).toBeCloseTo(0.1);
  });

  it('não conseguiu gravar: conta como falha do sistema e aparece no resultado', async () => {
    const b = bancoFalso({ ids: ['a', 'b', 'c', 'd'], gravacao: 'so_custo' });
    const r = await rodarVolta(b, opcoes({ paralelo: 1, ler: async () => ok('BOM') }));
    expect(r.parou).toBe('erros');
    expect(r.lidos.every((x) => x.erro === 'não gravou')).toBe(true);
    expect(r.prontos).toBe(0);
  });

  it('respeita o tempo da volta e quem chamou desistir', async () => {
    let t = 0;
    const r = await rodarVolta(
      bancoFalso({ ids: ['x', 'y', 'z'] }),
      opcoes({ paralelo: 1, tempoMs: 10, agora: () => (t += 6) }),
    );
    expect(r.parou).toBe('tempo');

    const ler = vi.fn();
    const r2 = await rodarVolta(bancoFalso({ ids: ['x'] }), opcoes({ ler, deveParar: () => true }));
    expect(r2.parou).toBe('tempo');
    expect(ler).not.toHaveBeenCalled();
  });
});

describe('separarEstoque: quem enche a pasta de alguém', () => {
  const tel = { numero: '82999990001', doCredor: true, whatsapp: true };
  const achou = (id: string, obito = 'nao') => ({
    prospeccao_id: id,
    busca_por: 'cpf',
    encontrado: true,
    erro: null,
    resultado: { obito, telefones: [tel] },
  });
  const falhou = (id: string, erro: string) => ({
    prospeccao_id: id,
    busca_por: 'cpf',
    encontrado: false,
    erro,
    resultado: null,
  });
  const cnj = (n: number) => `0000000012026802000${n}`;
  function banco(buscas: unknown[], prontas: string[]) {
    return {
      from: (tabela: string) => {
        const dados =
          tabela === 'contato_buscas'
            ? buscas
            : prontas.map((numero_processo) => ({
                numero_processo,
                payload_bruto: { fonte: 'triagem', page_data: [] },
                created_at: '2026-12-20T00:00:00Z',
              }));
        const q: Record<string, unknown> = {};
        for (const m of ['select', 'in', 'eq', 'is', 'order', 'range']) q[m] = () => q;
        q.returns = async () => ({ data: dados, error: null });
        q.then = (r: (v: unknown) => void) => r({ data: dados, error: null });
        return q;
      },
    } as never;
  }

  it('separa quem tem telefone, quem espera e quem não tem mesmo', async () => {
    const aprovados = [1, 2, 3, 4, 5].map((n) => ({ id: `p${n}`, numero_processo: cnj(n) }));
    const sb = banco(
      [
        achou('p1'),
        achou('p2', 'sim'), // falecido
        falhou('p3', 'judit_sem_saldo'), // recarregou, busca de novo
        falhou('p4', 'sem_cpf'), // o tribunal respondeu e não tinha o CPF
        // p5: nunca buscado
      ],
      [cnj(4)],
    );
    expect(await separarEstoque(sb, aprovados, Date.now())).toEqual({ prontos: 1, esperando: 2 });
  });

  it('a falha mais nova não apaga o telefone que já existe', async () => {
    const sb = banco([falhou('p1', 'sem_cpf'), achou('p1')], []);
    expect(await separarEstoque(sb, [{ id: 'p1', numero_processo: cnj(1) }], Date.now())).toEqual({
      prontos: 1,
      esperando: 0,
    });
  });
});
