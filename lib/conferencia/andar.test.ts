import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DjenError,
  DjenRateLimitError,
  DjenServerError,
  type Publicacao,
  type RedFlag,
} from '@/lib/djen/types';
import { notaProcesso } from '@/lib/prospeccao/nota';
import type { Leitura } from './tipos';

/**
 * O trabalhador contra um banco de mentira em memória e um Diário de mentira.
 * As regras que não podem falhar: uma consulta por vez, Diário fora do ar não
 * gasta os precatórios, e nada fica preso.
 */

const leitura = vi.hoisted(() => ({ atual: {} as Partial<Leitura> }));
vi.mock('./ler', () => ({
  lerPublicacoes: (pubs: unknown[]): Leitura => ({
    situacao: pubs.length ? 'livre' : 'sem_publicacao',
    motivo: null,
    credor: 'MARIA EXEMPLO DA SILVA',
    devedor: 'ESTADO DE ALAGOAS',
    vendas: [],
    pctCredor: null,
    pctOutros: null,
    avisos: [],
    publicacoes: pubs.length,
    ultimaPublicacao: null,
    trecho: null,
    trechoEm: null,
    ...leitura.atual,
  }),
  resumoDaVenda: (l: Leitura) => `resumo: ${l.situacao}`,
}));

const { andar, paraGravar } = await import('./andar');

const AGORA = Date.parse('2026-12-28T12:00:00Z');
const MINUTO = 60_000;

type Item = {
  id: string;
  conferencia_id: string;
  numero: string;
  tentativas: number;
  status: string;
};
const item = (numero: string, conferencia_id = 'c1'): Item => ({
  id: `${conferencia_id}-${numero}`,
  conferencia_id,
  numero,
  tentativas: 0,
  status: 'pendente',
});

function bancoFalso(itens: Item[]) {
  const estado = {
    itens,
    vez: { dono: null as string | null, ate: 0 },
    fechadas: new Set<string>(),
    gravados: [] as Record<string, unknown>[],
    avisos: [] as Record<string, unknown>[],
    /** Números que o banco recusa gravar. */
    recusa: new Set<string>(),
  };
  const ok = (data: unknown) => Promise.resolve({ data, error: null });
  const pendentes = (id: string) =>
    estado.itens.filter((i) => i.conferencia_id === id && i.status === 'pendente');

  const rpc = (nome: string, p: { p_quantos: number; p_numero: string; p: object }) => {
    const ids = [...new Set(estado.itens.map((i) => i.conferencia_id))];
    if (nome === 'conferencia_proximos') {
      const vez = ids
        .filter((id) => pendentes(id).length > 0)
        .sort((a, b) => pendentes(a).length - pendentes(b).length)[0];
      const fila = vez ? pendentes(vez).sort((a, b) => a.tentativas - b.tentativas) : [];
      return ok(fila.slice(0, p.p_quantos).map((i) => ({ ...i })));
    }
    if (nome === 'conferencia_gravar') {
      if (estado.recusa.has(p.p_numero))
        return Promise.resolve({ data: null, error: { message: 'dado que o banco não aceita' } });
      const alvo = estado.itens.filter((i) => i.numero === p.p_numero && i.status !== 'feito');
      for (const i of alvo) i.status = 'feito';
      estado.gravados.push({ numero: p.p_numero, ...p.p });
      return ok(alvo.length);
    }
    if (nome === 'conferencia_fechar_prontas') {
      const agora = ids.filter((id) => !estado.fechadas.has(id) && pendentes(id).length === 0);
      for (const id of agora) estado.fechadas.add(id);
      return ok(agora.map((id) => ({ id, nome: `lista ${id}`, criado_por: 'gestora' })));
    }
    return ok([{ conferencia_id: 'c1', situacao: 'livre', qtd: 2, soma: 10 }]);
  };

  const conhecidos = () => ok(estado.gravados.slice(-1).map((g) => ({ numero: g.numero })));
  const from = (tabela: string) => ({
    // precatorio_vendas: o último que o Diário respondeu.
    select: () => ({ order: () => ({ limit: conhecidos }) }),
    insert: (linhas: Record<string, unknown>[]) => (estado.avisos.push(...linhas), ok(null)),
    update: (mudanca: Record<string, unknown>) => {
      const filtros: Record<string, unknown> = {};
      const aplicar = () => {
        if (tabela === 'conferencia_vez') {
          const [, ate, dono] = /^ate\.lt\."(.+)",dono\.eq\.(.+)$/.exec(String(filtros.or)) ?? [];
          const pode = filtros.or
            ? estado.vez.ate < Date.parse(ate!) || estado.vez.dono === dono
            : estado.vez.dono === filtros.dono;
          if (!pode) return [];
          estado.vez = {
            dono: mudanca.dono as string | null,
            ate: Date.parse(mudanca.ate as string),
          };
          return [{ id: 1 }];
        }
        for (const i of estado.itens)
          if (Object.entries(filtros).every(([c, v]) => i[c as keyof Item] === v))
            Object.assign(i, mudanca);
        return [];
      };
      const q = {
        eq: (c: string, v: unknown) => ((filtros[c] = v), q),
        or: (v: string) => ((filtros.or = v), q),
        select: () => q,
        then: (r: (v: unknown) => unknown) => ok(aplicar()).then(r),
      };
      return q;
    },
  });
  return { estado, sb: { rpc, from } as unknown as SupabaseClient };
}

const pub = (extra: Partial<Publicacao> = {}) =>
  ({
    id: 1,
    dataDisponibilizacao: '2026-03-12',
    texto: 'texto',
    destinatarios: [],
    advogados: [],
    redFlags: [],
    cancelamento: null,
    ...extra,
  }) as unknown as Publicacao;

/** Relógio de mentira: cada consulta anda 3 segundos. */
let relogio = AGORA;
const rodar = (
  sb: SupabaseClient,
  consultar: (n: string) => Promise<Publicacao[]>,
  prazoMs = 10 * MINUTO,
) =>
  andar({
    sb,
    prazoMs,
    agora: () => relogio,
    consultar: (n) => ((relogio += 3_000), consultar(n)),
  });

beforeEach(() => {
  relogio = AGORA;
  leitura.atual = {};
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('andar', () => {
  it('confere todos, fecha, avisa quem subiu uma vez e solta a vez', async () => {
    const { sb, estado } = bancoFalso([item('1'), item('2')]);
    const consultar = vi.fn(async () => [pub()]);
    await rodar(sb, consultar);
    expect(consultar).toHaveBeenCalledTimes(2);
    expect(estado.itens.every((i) => i.status === 'feito')).toBe(true);
    expect(estado.gravados[0]).toMatchObject({
      numero: '1',
      situacao: 'livre',
      esfera: 'Estadual',
      resumo: 'resumo: livre',
    });
    expect(estado.avisos).toEqual([
      expect.objectContaining({
        destinatario: 'gestora',
        tipo: 'conferencia_pronta',
        descricao: '2 sem sinal de venda',
        link: '/admin/prospeccao/conferir/c1',
      }),
    ]);
    expect(estado.vez).toEqual({ dono: null, ate: 0 });
  });

  it('precatório parcelado (o número repetido) é consultado uma vez só', async () => {
    const { sb, estado } = bancoFalso([
      item('1'),
      { ...item('1'), id: 'b' },
      { ...item('1'), id: 'c' },
    ]);
    const consultar = vi.fn(async () => [pub()]);
    await rodar(sb, consultar);
    expect(consultar).toHaveBeenCalledTimes(1);
    expect(estado.itens.every((i) => i.status === 'feito')).toBe(true);
  });

  it('a lista pequena que chega no meio passa na frente da grande', async () => {
    const { sb, estado } = bancoFalso(Array.from({ length: 25 }, (_, i) => item(`g${i}`)));
    const ordem: string[] = [];
    await rodar(sb, async (n) => {
      ordem.push(n);
      if (ordem.length === 3) estado.itens.push(item('p1', 'c2'), item('p2', 'c2'));
      return [pub()];
    });
    expect(ordem.slice(10, 12)).toEqual(['p1', 'p2']);
    expect(ordem).toHaveLength(27);
  });

  it('outro servidor com a vez: sai sem consultar e sem mexer na vez', async () => {
    const { sb, estado } = bancoFalso([item('1')]);
    estado.vez = { dono: 'outro', ate: AGORA + MINUTO };
    const consultar = vi.fn(async () => [pub()]);
    await rodar(sb, consultar);
    expect(consultar).not.toHaveBeenCalled();
    expect(estado.vez).toEqual({ dono: 'outro', ate: AGORA + MINUTO });
  });

  it('perdeu a vez no meio: para na hora, sem tirar a do outro', async () => {
    const { sb, estado } = bancoFalso([item('1'), item('2'), item('3')]);
    const consultar = vi.fn(async () => {
      estado.vez = { dono: 'outro', ate: AGORA + 60 * MINUTO };
      return [pub()];
    });
    await rodar(sb, consultar);
    expect(consultar).toHaveBeenCalledTimes(1);
    expect(estado.vez.dono).toBe('outro');
  });

  it('no prazo não começa consulta nova e solta a vez', async () => {
    const { sb, estado } = bancoFalso([item('1'), item('2'), item('3'), item('4')]);
    const consultar = vi.fn(async () => [pub()]);
    await rodar(sb, consultar, 6_000);
    expect(consultar).toHaveBeenCalledTimes(2);
    expect(estado.vez).toEqual({ dono: null, ate: 0 });
    expect(estado.avisos).toHaveLength(0);
  });

  it('três erros seguidos: para e descansa 5 minutos, sem gastar tentativa', async () => {
    const { sb, estado } = bancoFalso(['1', '2', '3', '4'].map((n) => item(n)));
    const consultar = vi.fn(async () => {
      throw new DjenServerError('HTTP 500');
    });
    await rodar(sb, consultar);
    expect(consultar).toHaveBeenCalledTimes(3);
    expect(estado.itens.map((i) => i.tentativas)).toEqual([0, 0, 0, 0]);
    expect(estado.vez).toEqual({ dono: null, ate: relogio + 5 * MINUTO });
  });

  it('manutenção do Diário: a lista de uma linha espera, e termina quando ele volta', async () => {
    const { sb, estado } = bancoFalso([item('1')]);
    estado.gravados.push({ numero: 'conhecido' });
    let fora = true;
    const consultar = async () => {
      if (fora) throw new DjenServerError('o Diário respondeu sem a lista');
      return [pub()];
    };
    for (let volta = 0; volta < 12; volta++) {
      await rodar(sb, consultar);
      relogio += 6 * MINUTO;
    }
    expect(estado.itens[0]).toMatchObject({ status: 'pendente', tentativas: 0 });
    expect(estado.avisos).toHaveLength(0);
    fora = false;
    await rodar(sb, consultar);
    expect(estado.itens[0]!.status).toBe('feito');
  });

  it('o Diário responde aos outros e nunca a este: a lista fecha com erro', async () => {
    const { sb, estado } = bancoFalso([item('ruim')]);
    estado.gravados.push({ numero: 'conhecido' });
    await rodar(sb, async (n) => {
      if (n === 'ruim') throw new DjenServerError('HTTP 500');
      return [pub()];
    });
    expect(estado.itens[0]).toMatchObject({ status: 'erro', tentativas: 5 });
    expect(estado.avisos).toHaveLength(1);
  });

  it.each([
    ['pedido demais (429)', new DjenRateLimitError('HTTP 429 no DJEN')],
    ['bloqueio (403)', new DjenError('HTTP_ERRO', 'bloqueou a consulta (HTTP 403).')],
  ])('%s: para na primeira e não gasta tentativa', async (_nome, erro) => {
    const { sb, estado } = bancoFalso([item('1'), item('2')]);
    const consultar = vi.fn(async () => {
      throw erro;
    });
    await rodar(sb, consultar);
    expect(consultar).toHaveBeenCalledTimes(1);
    expect(estado.itens.map((i) => i.tentativas)).toEqual([0, 0]);
    expect(estado.vez.ate).toBe(relogio + 5 * MINUTO);
  });

  it("um número ruim não segura os bons: vira 'erro' na quinta tentativa e a lista fecha", async () => {
    const { sb, estado } = bancoFalso([item('ruim'), item('2'), item('3')]);
    const consultar = async (n: string) => {
      if (n === 'ruim') throw new DjenServerError('HTTP 500');
      return [pub()];
    };
    for (let volta = 0; volta < 3; volta++) {
      await rodar(sb, consultar);
      relogio += 6 * MINUTO;
    }
    expect(estado.itens[0]).toMatchObject({ status: 'erro', tentativas: 5 });
    expect(estado.itens.slice(1).every((i) => i.status === 'feito')).toBe(true);
    expect(estado.avisos).toHaveLength(1);
  });

  it('o banco recusa um resultado: conta como tentativa e segue com os outros', async () => {
    const { sb, estado } = bancoFalso([item('1'), item('2')]);
    estado.recusa.add('1');
    await rodar(sb, async () => [pub()]);
    expect(estado.itens[1]!.status).toBe('feito');
    expect(estado.itens[0]!.tentativas).toBeGreaterThan(0);
  });

  it.each([20, 64, 89])(
    'um número que leva %i s para falhar não prende a lista nem as outras',
    async (segundos) => {
      const { sb, estado } = bancoFalso([item('ruim', 'c1'), item('2', 'c2'), item('3', 'c2')]);
      estado.gravados.push({ numero: 'conhecido' });
      for (let volta = 0; volta < 8; volta++) {
        await rodar(
          sb,
          async (n) => {
            if (n !== 'ruim') return [pub()];
            relogio += segundos * 1000;
            throw new DjenServerError('HTTP 500');
          },
          190_000,
        );
        relogio += 6 * MINUTO;
      }
      expect(estado.itens[0]).toMatchObject({ status: 'erro', tentativas: 5 });
      expect(estado.itens.slice(1).every((i) => i.status === 'feito')).toBe(true);
    },
  );

  it('consulta que não volta: desiste e descansa', async () => {
    vi.useFakeTimers();
    const { sb, estado } = bancoFalso([item('1'), item('2')]);
    const consultar = vi.fn(() => new Promise<Publicacao[]>(() => {}));
    const fim = rodar(sb, consultar);
    await vi.advanceTimersByTimeAsync(90_000);
    await fim;
    expect(consultar).toHaveBeenCalledTimes(1);
    expect(estado.itens.map((i) => i.tentativas)).toEqual([0, 0]);
    expect(estado.vez.ate).toBe(relogio + 5 * MINUTO);
  });
});

describe('paraGravar', () => {
  const flag = (codigo: string) => ({ codigo }) as RedFlag;

  it('tira os alertas de venda e deixa os outros', () => {
    const codigos = ['1', '1a', '1b', '1c', '2', '3', '3a', 'X7', 'X1', '4', '7', '8', '9'];
    expect(paraGravar([pub({ redFlags: codigos.map(flag) })]).alertas).toEqual([
      'X1',
      '4',
      '7',
      '8',
      '9',
    ]);
  });

  it('o precatório de Alagoas em que só o advogado vendeu não chega bloqueado ao Banco', () => {
    leitura.atual = { situacao: 'so_advogado' };
    const g = paraGravar([pub({ redFlags: ['1', '2', '3a', 'X7', 'X1'].map(flag) })]);
    const nota = notaProcesso(
      {
        red_flags: g.alertas,
        tipo_requisicao: 'Precatório',
        cedente_nome_provavel: g.credor,
        advogado_nome: null,
        esfera: g.esfera,
        ente_devedor_nome: g.devedor,
        tribunal: 'TJAL',
        valor_face: 120_000,
        vencimento_ano: 2027,
      },
      2026,
    );
    expect(nota).toMatchObject({ bloqueado: false, nota: 80 });
  });

  it.each([
    [100, 'livre', 'conferir'],
    [100, 'so_advogado', 'conferir'],
    [99, 'livre', 'livre'],
    // A venda já apareceu: o que faltou ler não muda a resposta.
    [100, 'credor_vendeu', 'credor_vendeu'],
  ] as const)('%i publicações e %s: %s', (qtd, lida, gravada) => {
    leitura.atual = { situacao: lida };
    const g = paraGravar(Array.from({ length: qtd }, () => pub()));
    expect(g.situacao).toBe(gravada);
    if (lida !== gravada) expect(g.motivo).toMatch(/100 mais novas/);
  });

  it('publicação cancelada não conta', () => {
    const cancelada = pub({ cancelamento: { data: '2026-03-13', motivo: 'erro' } });
    expect(paraGravar([cancelada]).situacao).toBe('sem_publicacao');
  });

  it.each([
    ['ESTADO DE ALAGOAS', 'Estadual'],
    ['Município de Maceió', 'Municipal'],
    ['EMPRESA EXEMPLO LTDA', null],
    [null, null],
  ])('devedor %s: esfera %s', (devedor, esfera) => {
    leitura.atual = { devedor };
    expect(paraGravar([pub()]).esfera).toBe(esfera);
  });
});
