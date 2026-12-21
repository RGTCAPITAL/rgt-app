import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  consultarTribunal,
  estadoDaConsulta,
  juditSemSaldo,
  SEM_DADOS,
  textoDoTribunal,
  type Resposta,
} from './tribunal';

/** Banco de mentira: só o que consultarTribunal usa, com a mesma ordem de criação. */
type Linha = {
  id: string;
  numero_processo: string;
  payload_bruto: Record<string, unknown>;
  criada?: string;
};
function banco() {
  const linhas: Linha[] = [];
  const sb = {
    from: () => {
      let cnj: string | null = null;
      let id: string | null = null;
      let acao: 'ler' | 'contar' | 'gravar' | 'apagar' = 'ler';
      let mudanca: Partial<Linha> = {};
      /** `.or(... id.lte.X)`: só as linhas criadas até X (a ordem de criação). */
      let ateId: string | null = null;
      let soSemSaldo = false;
      let desde = 0;
      const valem = () => {
        const fim = ateId ? linhas.findIndex((l) => l.id === ateId) : linhas.length - 1;
        return linhas
          .slice(0, fim + 1)
          .filter((l) => !l.payload_bruto.recusado && (!cnj || l.numero_processo === cnj));
      };
      const contar = () =>
        soSemSaldo
          ? linhas.filter((l) => l.payload_bruto.sem_saldo && Date.parse(l.criada!) >= desde).length
          : valem().length;
      const q = {
        select: (_: string, o?: { head?: boolean }) => {
          if (o?.head) acao = 'contar';
          return q;
        },
        insert: (l: Omit<Linha, 'id'>) => {
          const nova = {
            ...l,
            id: `l${linhas.length + 1}`,
            criada: new Date().toISOString(),
          };
          linhas.push(nova);
          return { select: () => ({ single: async () => ({ data: nova, error: null }) }) };
        },
        update: (m: Partial<Linha>) => ((acao = 'gravar'), (mudanca = m), q),
        delete: () => ((acao = 'apagar'), q),
        eq: (c: string, v: string) => {
          if (c === 'numero_processo') cnj = v;
          if (c === 'id') id = v;
          if (c === 'payload_bruto->>sem_saldo') soSemSaldo = true;
          return q;
        },
        is: () => q,
        gte: (_: string, v: string) => ((desde = Date.parse(v)), q),
        or: (expr: string) => ((ateId = /id\.lte\.(\w+)/.exec(expr)?.[1] ?? null), q),
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: valem()[0] ?? null, error: null }),
        then: (ok: (v: unknown) => void) => {
          const i = linhas.findIndex((l) => l.id === id);
          if (acao === 'gravar') Object.assign(linhas[i]!, JSON.parse(JSON.stringify(mudanca)));
          if (acao === 'apagar') linhas.splice(i, 1);
          ok({ count: contar(), error: null });
        },
      };
      return q;
    },
  };
  return { sb: sb as unknown as SupabaseClient, linhas };
}

const CNJ = '00000010120268020001';
const DADOS: Resposta[] = [
  {
    response_type: 'lawsuit',
    response_data: {
      code: '0000001-01.2026.8.02.0001',
      parties: [{ name: 'Pessoa de Teste', person_type: 'AUTOR', main_document: '11122233344' }],
      steps: [
        { step_date: '2026-01-01', content: 'velho' },
        { step_date: '2026-12-01', content: 'novo' },
      ],
    },
  },
];

let pedidos: number;
function rede(opcoes: { post?: () => Response; respostas?: Resposta[]; status?: string } = {}) {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      pedidos++;
      return opcoes.post?.() ?? Response.json({ request_id: 'p1' });
    }
    if (url.includes('/responses')) return Response.json({ page_data: opcoes.respostas ?? DADOS });
    return Response.json({ status: opcoes.status ?? 'completed' });
  });
}
const consultar = (sb: SupabaseClient, cnj = CNJ) => consultarTribunal(sb, cnj, 'u1', '2026-12-17');

beforeEach(() => {
  pedidos = 0;
  vi.stubEnv('JUDIT_API_KEY', '');
  vi.stubEnv('JUDIT_API_KEY_TESTE', 'teste');
  vi.stubEnv('TRIAGEM_LIMITE_CONSULTAS_DIA', '2');
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('consultarTribunal: nunca paga duas vezes', () => {
  it('a segunda leitura usa o que já foi pago', async () => {
    rede();
    const { sb } = banco();
    const a = await consultar(sb);
    expect(a).toContain('Pessoa de Teste');
    expect(await consultar(sb)).toBe(a);
    expect(pedidos).toBe(1);
  });

  it('dois cliques ao mesmo tempo fazem um pedido só', async () => {
    rede();
    const { sb, linhas } = banco();
    await Promise.all([consultar(sb), consultar(sb)]);
    expect(pedidos).toBe(1);
    expect(linhas).toHaveLength(1);
  });

  it('resposta que não chegou a tempo é buscada depois, sem novo pedido', async () => {
    rede({ respostas: [], status: 'pending' });
    const { sb } = banco();
    const primeira = consultar(sb);
    await vi.advanceTimersByTimeAsync(110_000);
    expect(await primeira).toBe(SEM_DADOS);
    rede();
    expect(await consultar(sb)).toContain('Pessoa de Teste');
    expect(pedidos).toBe(1);
  });

  it('rede caiu no pedido: não sabe se cobrou, então não repete', async () => {
    rede({
      post: () => {
        throw new Error('rede');
      },
    });
    const { sb } = banco();
    expect(await consultar(sb)).toBe(SEM_DADOS);
    rede();
    expect(await consultar(sb)).toBe(SEM_DADOS);
    expect(pedidos).toBe(1);
  });

  it('pedido recusado não cobra e pode ser feito de novo', async () => {
    rede({ post: () => new Response('{}', { status: 402 }) });
    const { sb } = banco();
    expect(await consultar(sb)).toBe(SEM_DADOS);
    rede();
    expect(await consultar(sb)).toContain('Pessoa de Teste');
  });

  it('sem saldo: um pedido só, avisa, e volta sozinho depois da recarga', async () => {
    rede({
      post: () => Response.json({ error: 'USER_HAS_INSUFFICIENT_CREDITS' }, { status: 422 }),
    });
    const { sb } = banco();
    for (const n of ['1', '2', '3'])
      expect(await consultar(sb, CNJ.slice(0, 19) + n)).toBe(SEM_DADOS);
    expect(pedidos).toBe(1);
    expect(await juditSemSaldo(sb)).toBe(true);
    expect(vi.mocked(console.error).mock.calls.flat().join()).toContain('SEM SALDO');

    rede();
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    expect(await juditSemSaldo(sb)).toBe(false);
    expect(await consultar(sb)).toContain('Pessoa de Teste');
  });

  it('para no limite do dia', async () => {
    rede();
    const { sb } = banco();
    for (const n of ['1', '2', '3']) await consultar(sb, CNJ.slice(0, 19) + n);
    expect(pedidos).toBe(2);
  });

  it('três leituras de processos diferentes ao mesmo tempo não passam do limite', async () => {
    rede();
    const { sb } = banco();
    await Promise.all(['1', '2', '3'].map((n) => consultar(sb, CNJ.slice(0, 19) + n)));
    expect(pedidos).toBe(2);
  });

  it('a leitura automática usa um teto menor que o do dia', async () => {
    rede();
    const { sb } = banco();
    for (const n of ['1', '2'])
      await consultarTribunal(sb, CNJ.slice(0, 19) + n, null, '2026-12-17', 1);
    expect(pedidos).toBe(1);
  });

  it('sem chave não pede nada', async () => {
    vi.stubEnv('JUDIT_API_KEY_TESTE', '');
    rede();
    expect(await consultar(banco().sb)).toBe(SEM_DADOS);
    expect(pedidos).toBe(0);
  });
});

describe('textoDoTribunal', () => {
  it('não leva o CPF e põe o andamento novo primeiro', () => {
    const t = textoDoTribunal(DADOS);
    expect(t).not.toContain('11122233344');
    expect(t).toContain('encontrado e guardado');
    expect(t.indexOf('novo')).toBeLessThan(t.indexOf('velho'));
  });
});

describe('estadoDaConsulta: a fila só desconta vaga de quem vai pagar', () => {
  const agora = Date.parse('2026-12-17T12:00:00Z');
  it('resposta guardada é de graça; pedido sem número fica pra uma pessoa', () => {
    expect(
      estadoDaConsulta({ fonte: 'triagem', page_data: [] }, '2026-12-17T10:00:00Z', agora),
    ).toBe('pronta');
    expect(estadoDaConsulta({ fonte: 'triagem' }, '2026-12-17T10:00:00Z', agora)).toBe('travada');
  });
  it('pedido pago sem resposta: espera uma semana, depois é travada', () => {
    const pago = { fonte: 'triagem' as const, request_id: 'r1' };
    expect(estadoDaConsulta(pago, '2026-12-15T10:00:00Z', agora)).toBe('esperando');
    expect(estadoDaConsulta(pago, '2026-12-09T10:00:00Z', agora)).toBe('travada');
  });
});
