import type { SupabaseClient } from '@supabase/supabase-js';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_VOLTAS, pedirContinuacao } from './continuar';
import { CUSTO_CERTIDAO_BRL, type DadosDoCredor } from './directdata';
import type * as directdata from './directdata';
import { acompanharLote, nomeDoArquivo, recolher, reservar, rodarLote } from './puxar';
import { CONSULTAS, EM_ANDAMENTO, SEM_CADASTRO, type Consulta, type StatusConsulta } from './tipos';

/**
 * O caminho de uma certidão, do clique ao aviso, com banco e fornecedor de
 * mentira. Relógio falso: minutos de espera passam na hora. Dados inventados.
 */

vi.mock('./continuar', async (original) => ({
  ...(await original<typeof import('./continuar')>()),
  pedirContinuacao: vi.fn(async () => undefined),
}));

const AGORA = new Date('2026-12-24T12:00:00-03:00');
const MINUTO = 60_000;
/** A Vercel derruba o servidor aos 300 s; chamar a continuação leva até 10 s. */
const ULTIMA_CHANCE_MS = 290_000;
const OP = 'op-1';
const QUEM_CLICOU = 'estagiario';
const QUEM_APROVOU = 'quem-aprovou';
const ADMIN = 'admin-ativo';
const CREDOR: DadosDoCredor = { cpf: '12345678909', nascimento: '1950-01-31', uf: 'AL' };

type Reg = Record<string, unknown>;
type Operacao = 'select' | 'insert' | 'update' | 'delete' | 'upsert';
type Falha = (operacao: Operacao, tabela: string, campos: Reg) => boolean;

/** Contado do começo do teste. */
const haMinutos = (n: number) => new Date(AGORA.getTime() - n * MINUTO).toISOString();

/** Banco de mentira em memória, com as travas da migration 073 que importam aqui. */
function bancoFalso() {
  const tabelas: Record<string, Reg[]> = {
    operacoes: [{ id: OP, cedente_nome: 'Credora Teste', etapa_atual: 'due_diligence_fiscal' }],
    operacao_cedente: [{ operacao_id: OP, uf: 'AL' }],
    usuarios: [
      { id: ADMIN, ativo: true, perfil: { slug: 'admin' } },
      { id: 'admin-que-saiu', ativo: false, perfil: { slug: 'admin' } },
      { id: 'gestora', ativo: true, perfil: { slug: 'gestao' } },
    ],
    pareceres: [],
    certidao_consultas: [],
    documentos: [],
    documento_papeis: [],
    tarefas: [],
    notificacoes: [],
  };
  const arquivos = new Map<string, Uint8Array>();
  /** Cada uma derruba uma chamada só, a primeira que casar. */
  const falhas: Falha[] = [];
  /** Derruba todas as chamadas que casarem, enquanto casarem. */
  const fora: { quando: Falha } = { quando: () => false };
  let ids = 0;

  const andando = (l: Reg) => EM_ANDAMENTO.includes(l.status as StatusConsulta);
  const nova = (tabela: string, campos: Reg): Reg => ({
    id: `${tabela}-${++ids}`,
    created_at: new Date().toISOString(),
    ...(tabela === 'certidao_consultas' && {
      uid: null,
      resultado: null,
      resumo: null,
      detalhes: [],
      erro: null,
      custo_brl: 0,
      documento_ids: [],
      verificada_em: null,
      reaberta_em: null,
      concluida_em: null,
      avisado_em: null,
    }),
    ...campos,
  });

  function from(tabela: string) {
    const filtros: ((l: Reg) => boolean)[] = [];
    let operacao: Operacao = 'select';
    let campos: Reg[] = [];
    let colunas = '';
    let conflito = '';
    let soContar = false;
    let maisNovasAntes = false;
    let maximo = Infinity;

    function executar() {
      const erro = (message: string, code = 'XX000') => ({
        data: null,
        count: null,
        error: { message, code },
      });
      if (fora.quando(operacao, tabela, campos[0] ?? {})) return erro('o banco está fora');
      const i = falhas.findIndex((f) => f(operacao, tabela, campos[0] ?? {}));
      if (i >= 0) {
        falhas.splice(i, 1);
        return erro('o banco piscou');
      }

      const linhas = tabelas[tabela];
      let achadas = linhas.filter((l) => filtros.every((f) => f(l)));
      if (maisNovasAntes)
        achadas.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      achadas = achadas.slice(0, maximo);
      // certidao_consultas_uma_por_vez
      const repetida = (c: Reg) =>
        tabela === 'certidao_consultas' &&
        andando(c) &&
        linhas.some(
          (l) =>
            l.id !== c.id &&
            andando(l) &&
            l.operacao_id === c.operacao_id &&
            l.consulta === c.consulta,
        );
      if (operacao === 'insert') {
        if (campos.some(repetida)) return erro('duplicate key value', '23505');
        achadas = campos.map((c) => nova(tabela, c));
        linhas.push(...achadas);
      }
      if (operacao === 'upsert') {
        achadas = campos.map((c) => {
          const existe = linhas.find((l) => l[conflito] === c[conflito]);
          if (existe) return Object.assign(existe, c);
          const l = nova(tabela, c);
          linhas.push(l);
          return l;
        });
      }
      if (operacao === 'update') {
        if (achadas.some((l) => repetida({ ...l, ...campos[0] })))
          return erro('duplicate key value', '23505');
        // certidao_pronta_tem_resultado
        const quebra = achadas.some((l) => {
          const d = { ...l, ...campos[0] } as Reg;
          return (
            tabela === 'certidao_consultas' && (d.status === 'pronta') !== (d.resultado !== null)
          );
        });
        if (quebra) return erro('certidao_pronta_tem_resultado', '23514');
        for (const l of achadas) Object.assign(l, campos[0]);
      }
      if (operacao === 'delete') tabelas[tabela] = linhas.filter((l) => !achadas.includes(l));

      const data = achadas.map((l) => ({
        ...l,
        ...(colunas.includes('operacao:operacoes(') && {
          operacao: tabelas.operacoes.find((o) => o.id === l.operacao_id) ?? null,
        }),
      }));
      return { data: soContar ? null : data, count: data.length, error: null };
    }

    const muda = (o: Operacao, c: Reg | Reg[]) => {
      operacao = o;
      campos = Array.isArray(c) ? c : [c];
      return q;
    };
    const filtra = (f: (l: Reg) => boolean) => {
      filtros.push(f);
      return q;
    };
    const q = {
      insert: (c: Reg | Reg[]) => muda('insert', c),
      update: (c: Reg) => muda('update', c),
      delete: () => muda('delete', {}),
      upsert: (c: Reg[], o: { onConflict: string }) => {
        conflito = o.onConflict;
        return muda('upsert', c);
      },
      select: (c: string, o?: { head?: boolean }) => {
        colunas = c;
        soContar = o?.head ?? false;
        return q;
      },
      returns: () => q,
      order: (_c: 'created_at', o: { ascending: boolean }) => {
        maisNovasAntes = !o.ascending;
        return q;
      },
      limit: (n: number) => {
        maximo = n;
        return q;
      },
      maybeSingle: async () => {
        const r = executar();
        return { ...r, data: r.data?.[0] ?? null };
      },
      /** Aceita a coluna da tabela ligada: `perfil.slug`. */
      eq: (c: string, v: unknown) =>
        filtra((l) => c.split('.').reduce<unknown>((o, k) => (o as Reg)[k], l) === v),
      is: (c: string, v: unknown) => filtra((l) => l[c] === v),
      in: (c: string, v: unknown[]) => filtra((l) => v.includes(l[c])),
      gte: (c: string, v: string) => filtra((l) => Date.parse(String(l[c])) >= Date.parse(v)),
      /** Só os dois formatos que o código usa: `x.gt.0` e `x.in.(a,b)`. */
      or: (texto: string) => {
        const partes = [...texto.matchAll(/(\w+)\.(gt|in)\.(\([^)]*\)|[^,]+)/g)];
        return filtra((l) =>
          partes.some(([, c, op, v]) =>
            op === 'gt'
              ? Number(l[c]) > Number(v)
              : v.slice(1, -1).split(',').includes(String(l[c])),
          ),
        );
      },
      then: (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) =>
        Promise.resolve().then(executar).then(ok, falha),
    };
    return q;
  }

  const sb = {
    from,
    storage: {
      from: () => ({
        upload: async (caminho: string, bytes: Uint8Array, o: { upsert: boolean }) => {
          if (arquivos.has(caminho) && !o.upsert) return { error: { message: 'já existe' } };
          arquivos.set(caminho, bytes);
          return { error: null };
        },
      }),
    },
  } as unknown as SupabaseClient;

  return {
    sb,
    arquivos,
    falhas,
    fora,
    certidoes: () => tabelas.certidao_consultas,
    certidao: (c: Consulta) => tabelas.certidao_consultas.find((l) => l.consulta === c),
    documentos: () => tabelas.documentos,
    avisos: () => tabelas.notificacoes,
    /** A operação já está no cartório, com a compra decidida em 22/12. */
    noCartorio: (decisao = 'aprovado') => {
      tabelas.operacoes[0].etapa_atual = 'cartorio';
      const parecer = (tipo: string, autor_id: string, dia: number, decisao: string) =>
        tabelas.pareceres.push({
          operacao_id: OP,
          tipo,
          autor_id,
          decisao,
          created_at: `2026-12-${dia}T12:00:00.000Z`,
        });
      parecer('investimento', 'quem-reprovou-antes', 20, 'reprovado');
      parecer('investimento', QUEM_APROVOU, 22, decisao);
      parecer('fiscal', QUEM_CLICOU, 23, 'aprovado');
    },
    mudarEtapa: (etapa: string) => {
      tabelas.operacoes[0].etapa_atual = etapa;
    },
    /** Uma certidão que já estava no banco. */
    ja: (campos: Reg) => {
      const l = nova('certidao_consultas', {
        operacao_id: OP,
        lote: 'lote-1',
        consulta: 'trabalhista',
        uf: 'AL',
        status: 'esperando',
        uid: 'pedido-trabalhista',
        custo_brl: CUSTO_CERTIDAO_BRL,
        criado_por: QUEM_CLICOU,
        ...campos,
      });
      tabelas.certidao_consultas.push(l);
      return l;
    },
  };
}
type Banco = ReturnType<typeof bancoFalso>;

const resposta = (retorno: Reg = {}, meta: Reg = {}) => ({
  tipo: 'pronta' as const,
  corpo: {
    metaDados: { resultado: 'Sucesso', urlComprovante: 'https://exemplo.test/c.pdf', ...meta },
    retorno: {
      nome: 'CREDORA TESTE',
      titulo: 'Nada consta',
      possuiProcesso: false,
      possuiDividas: false,
      possuiDebito: false,
      dataEmissao: '24/12/2026 11:00:00',
      dataValidade: '22/06/2027',
      ...retorno,
    },
  },
});
const LIMPA = resposta();
const COM_PROCESSO = resposta({ possuiProcesso: true, totalProcessos: 1 });
const COM_DUVIDA = resposta({ nome: 'OUTRA PESSOA QUALQUER' });
const ESPERANDO = { tipo: 'esperando' as const };
const SEM_RESPOSTA = { tipo: 'sem_resposta' as const };
const FALHOU = { tipo: 'falhou' as const, erro: 'Fora do ar.' };

type Api = Pick<typeof directdata, 'pedir' | 'buscar' | 'baixarPdf'>;
/** O fornecedor de mentira: aceita tudo e responde "nada consta". */
function apiFalsa(o: Partial<Api> = {}) {
  return {
    pedir: vi.fn<Api['pedir']>(o.pedir ?? (async (c) => ({ tipo: 'aceito', uid: `pedido-${c}` }))),
    buscar: vi.fn<Api['buscar']>(o.buscar ?? (async () => LIMPA)),
    baixarPdf: vi.fn<Api['baixarPdf']>(
      o.baixarPdf ?? (async () => ({ ok: true, bytes: new Uint8Array([0x25, 0x50]) })),
    ),
  };
}

const passar = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
/** Deixa o relógio falso andar até tudo terminar. */
async function correr<T>(p: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return p;
}

const reservarLote = (b: Banco, consultas: readonly Consulta[], lote = 'lote-1') =>
  reservar(b.sb, { operacaoId: OP, lote, consultas, uf: 'AL', userId: QUEM_CLICOU });

/** O que a action faz: reserva e, se deu, pede e acompanha. */
async function clicar(
  b: Banco,
  api: Api,
  consultas: readonly Consulta[] = ['trabalhista'],
  lote = 'lote-1',
) {
  const r = await reservarLote(b, consultas, lote);
  if (r.ok) await rodarLote(b.sb, lote, CREDOR, api);
  return r;
}

beforeEach(() => {
  vi.useFakeTimers({ now: AGORA });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(pedirContinuacao).mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('reservar: a linha nasce antes do pedido', () => {
  it('dois cliques juntos pedem cada certidão uma vez só', async () => {
    const b = bancoFalso();
    const api = apiFalsa();
    const cliques = await correr(
      Promise.all([clicar(b, api, CONSULTAS, 'lote-1'), clicar(b, api, CONSULTAS, 'lote-2')]),
    );
    expect(api.pedir.mock.calls.map(([c]) => c).sort()).toEqual([...CONSULTAS].sort());
    expect(b.certidoes()).toHaveLength(CONSULTAS.length);
    expect(cliques).toContainEqual({
      ok: false,
      error: 'Estas certidões já estão sendo puxadas.',
    });
  });

  it('se uma já está sendo puxada, reserva só as outras', async () => {
    const b = bancoFalso();
    b.ja({ lote: 'lote-antigo' });
    expect(await reservarLote(b, ['trabalhista', 'federal_criminal'])).toEqual({
      ok: true,
      quantas: 1,
    });
  });

  it('passou do teto do dia: recusa e solta a reserva', async () => {
    vi.stubEnv('CERTIDAO_LIMITE_DIA', '4');
    const b = bancoFalso();
    expect(await reservarLote(b, CONSULTAS)).toMatchObject({
      ok: false,
      error: expect.stringContaining('limite'),
    });
    expect(b.certidoes()).toEqual([]);
  });

  it('o teto conta só as cobradas de hoje: ontem e as recusadas ficam de fora', async () => {
    vi.stubEnv('CERTIDAO_LIMITE_DIA', '1');
    const b = bancoFalso();
    b.ja({ status: 'pronta', resultado: 'limpa', created_at: '2026-12-23T23:59:00-03:00' });
    b.ja({ status: 'falhou', custo_brl: 0 });
    expect((await reservarLote(b, ['federal_criminal'])).ok).toBe(true);
    expect((await reservarLote(b, ['federal_civel'], 'lote-2')).ok).toBe(false);
  });

  it('o banco falhou em uma: solta as outras e não começa', async () => {
    const b = bancoFalso();
    b.falhas.push((o, _t, c) => o === 'insert' && c.consulta === 'trabalhista');
    expect((await reservarLote(b, CONSULTAS)).ok).toBe(false);
    expect(b.certidoes()).toEqual([]);
  });

  it('não conseguiu contar as de hoje: não começa', async () => {
    const b = bancoFalso();
    // Só depois de reservar: antes disso ele procura o último pedido.
    b.falhas.push((o) => o === 'select' && b.certidoes().length > 0);
    expect((await reservarLote(b, CONSULTAS)).ok).toBe(false);
    expect(b.certidoes()).toEqual([]);
    expect(b.falhas).toEqual([]);
  });
});

describe('"Tentar de novo" no pedido pago que não chegou', () => {
  /** Um pedido pago há meia hora, que passou do prazo. O aviso dele já saiu. */
  const naoChegou = (b: Banco, campos: Reg = {}) =>
    b.ja({
      status: 'falhou',
      erro: 'O órgão não respondeu. Tente de novo.',
      created_at: haMinutos(30),
      concluida_em: haMinutos(10),
      avisado_em: haMinutos(10),
      ...campos,
    });

  it('procura a resposta já paga, sem pedir outra, e avisa de novo', async () => {
    const b = bancoFalso();
    naoChegou(b);
    const api = apiFalsa();
    expect(await correr(clicar(b, api, ['trabalhista'], 'lote-2'))).toEqual({
      ok: true,
      quantas: 1,
    });
    expect(api.pedir).not.toHaveBeenCalled();
    expect(api.buscar.mock.calls).toEqual([['pedido-trabalhista']]);
    expect(b.certidoes()).toHaveLength(1);
    expect(b.certidao('trabalhista')).toMatchObject({
      status: 'pronta',
      resultado: 'limpa',
      erro: null,
      custo_brl: CUSTO_CERTIDAO_BRL,
    });
    expect(b.avisos().map((a) => a.link)).toEqual([expect.stringContaining('aviso=lote-2')]);
  });

  it('no mesmo clique, as outras são pedidas normalmente', async () => {
    const b = bancoFalso();
    naoChegou(b);
    const api = apiFalsa();
    const r = await correr(clicar(b, api, CONSULTAS, 'lote-2'));
    expect(r).toEqual({ ok: true, quantas: CONSULTAS.length });
    expect(api.pedir.mock.calls.map(([c]) => c)).toEqual(
      CONSULTAS.filter((c) => c !== 'trabalhista'),
    );
    expect(b.avisos()).toHaveLength(1);
  });

  it('só uma vez: espera mais 20 minutos e, se não vier, o próximo clique paga outro', async () => {
    const b = bancoFalso();
    const api = apiFalsa({ buscar: async () => ESPERANDO });
    vi.mocked(pedirContinuacao).mockImplementation(async (lote, volta) => {
      if (volta <= MAX_VOLTAS) await acompanharLote(b.sb, lote, volta, api);
    });
    const pagos: number[] = [];
    for (const lote of ['lote-1', 'lote-2', 'lote-3']) {
      const inicio = Date.now();
      await correr(clicar(b, api, ['trabalhista'], lote));
      expect(Date.now() - inicio).toBeGreaterThan(20 * MINUTO);
      pagos.push(api.pedir.mock.calls.length);
    }
    expect(pagos).toEqual([1, 1, 2]);
    expect(b.certidoes().map((l) => l.status)).toEqual(['falhou', 'falhou']);
  });

  it.each<[string, Reg]>([
    ['já foi reaberto uma vez', { reaberta_em: haMinutos(20) }],
    ['saiu para outro estado', { uf: 'PE', consulta: 'tributos_estaduais' }],
    ['tem mais de 24 horas', { created_at: haMinutos(24 * 60 + 1) }],
    ['não foi cobrado', { custo_brl: 0 }],
    ['ficou sem o número', { uid: null }],
  ])('%s: pede outro', async (_nome, campos) => {
    const b = bancoFalso();
    const antigo = { ...naoChegou(b, campos) };
    const api = apiFalsa();
    await correr(clicar(b, api, [(campos.consulta as Consulta) ?? 'trabalhista'], 'lote-2'));
    expect(api.pedir).toHaveBeenCalledOnce();
    expect(b.certidoes()).toHaveLength(2);
    expect(b.certidoes()[0]).toEqual(antigo);
  });

  it('a que vale no país todo não é paga outra vez porque o estado mudou', async () => {
    const b = bancoFalso();
    naoChegou(b, { uf: 'PE' });
    const api = apiFalsa();
    await correr(clicar(b, api, ['trabalhista'], 'lote-2'));
    expect(api.pedir).not.toHaveBeenCalled();
  });

  it('a de outro estado no meio não esconde a que foi paga para este', async () => {
    const b = bancoFalso();
    naoChegou(b, { consulta: 'tributos_estaduais', created_at: haMinutos(120) });
    b.ja({
      consulta: 'tributos_estaduais',
      uf: 'PE',
      status: 'pronta',
      resultado: 'limpa',
      created_at: haMinutos(60),
    });
    const api = apiFalsa();
    await correr(clicar(b, api, ['tributos_estaduais'], 'lote-2'));
    expect(api.pedir).not.toHaveBeenCalled();
  });

  it('o servidor antigo, que ainda esperava, não derruba a que acabou de ser reaberta', async () => {
    const b = bancoFalso();
    const linha = b.ja({ created_at: haMinutos(21) });
    let respondeu = () => {};
    const lenta = apiFalsa({
      buscar: () => new Promise((ok) => (respondeu = () => ok(ESPERANDO))),
    });
    const antigo = recolher(b.sb, { operacaoId: OP }, lenta);
    await vi.advanceTimersByTimeAsync(10);
    Object.assign(linha, { status: 'falhou' });
    expect((await reservarLote(b, ['trabalhista'], 'lote-2')).ok).toBe(true);
    respondeu();
    await antigo;
    expect(linha).toMatchObject({ status: 'esperando', lote: 'lote-2' });
  });

  it('com 23 h 59 ainda procura', async () => {
    const b = bancoFalso();
    naoChegou(b, { created_at: haMinutos(24 * 60 - 1) });
    const api = apiFalsa();
    await correr(clicar(b, api, ['trabalhista'], 'lote-2'));
    expect(api.pedir).not.toHaveBeenCalled();
  });

  it('só o último pedido: o que falhou antes de uma pronta não volta', async () => {
    const b = bancoFalso();
    const antigo = naoChegou(b, { created_at: haMinutos(120) });
    b.ja({ status: 'pronta', resultado: 'conferir', created_at: haMinutos(60) });
    const api = apiFalsa();
    await correr(clicar(b, api, ['trabalhista'], 'lote-2'));
    expect(api.pedir).toHaveBeenCalledOnce();
    expect(antigo.status).toBe('falhou');
  });

  it('a resposta veio em formato desconhecido: procurar a mesma não adianta, pede outro', async () => {
    const b = bancoFalso();
    const api = apiFalsa({ buscar: async () => ({ tipo: 'pronta', corpo: { outro: 'formato' } }) });
    await correr(clicar(b, api, ['trabalhista'], 'lote-1'));
    await correr(clicar(b, api, ['trabalhista'], 'lote-2'));
    expect(api.pedir).toHaveBeenCalledTimes(2);
  });

  it('dois cliques juntos: um reabre, o outro não paga', async () => {
    const b = bancoFalso();
    naoChegou(b);
    const api = apiFalsa();
    const cliques = await correr(
      Promise.all(['lote-2', 'lote-3'].map((lote) => clicar(b, api, ['trabalhista'], lote))),
    );
    expect(cliques).toEqual([
      { ok: true, quantas: 1 },
      { ok: false, error: 'Estas certidões já estão sendo puxadas.' },
    ]);
    expect(api.pedir).not.toHaveBeenCalled();
    expect(b.certidoes()).toHaveLength(1);
    expect(b.avisos()).toHaveLength(1);
  });

  it.each<[string, Falha]>([
    ['ler o último pedido', (o) => o === 'select'],
    ['reabrir', (o) => o === 'update'],
  ])('o banco falhou ao %s: não começa nem paga', async (_nome, falha) => {
    const b = bancoFalso();
    naoChegou(b);
    b.falhas.push(falha);
    expect((await reservarLote(b, ['trabalhista'], 'lote-2')).ok).toBe(false);
    expect(b.certidoes().map((l) => l.status)).toEqual(['falhou']);
  });

  it('o teto do dia barra a nova, e a que já foi paga segue', async () => {
    vi.stubEnv('CERTIDAO_LIMITE_DIA', '1');
    const b = bancoFalso();
    naoChegou(b);
    const api = apiFalsa();
    const r = await correr(clicar(b, api, ['trabalhista', 'federal_civel'], 'lote-2'));
    expect(r).toEqual({ ok: true, quantas: 1 });
    expect(api.pedir).not.toHaveBeenCalled();
    expect(b.certidoes().map((l) => [l.consulta, l.status])).toEqual([['trabalhista', 'pronta']]);
  });

  it('barrou pelo teto e a reserva não soltou: para tudo, sem pagar a barrada', async () => {
    vi.stubEnv('CERTIDAO_LIMITE_DIA', '1');
    const b = bancoFalso();
    naoChegou(b);
    b.falhas.push((o) => o === 'delete');
    const api = apiFalsa();
    const r = await correr(clicar(b, api, ['trabalhista', 'federal_civel'], 'lote-2'));
    expect(r.ok).toBe(false);
    expect(b.falhas).toEqual([]);
    expect(api.pedir).not.toHaveBeenCalled();
  });

  it('o teto não conta contra quem só procura a que já pagou', async () => {
    vi.stubEnv('CERTIDAO_LIMITE_DIA', '0');
    const b = bancoFalso();
    naoChegou(b);
    expect(await reservarLote(b, ['trabalhista'], 'lote-2')).toEqual({ ok: true, quantas: 1 });
  });
});

describe('rodarLote: o pedido que cobra', () => {
  it('aceito: guarda o número, o custo, o resultado e a validade', async () => {
    const b = bancoFalso();
    await correr(clicar(b, apiFalsa()));
    expect(b.certidao('trabalhista')).toMatchObject({
      uid: 'pedido-trabalhista',
      status: 'pronta',
      resultado: 'limpa',
      custo_brl: CUSTO_CERTIDAO_BRL,
      valida_ate: '2027-06-22',
    });
  });

  it('recusado: não cobra, e o aviso sai', async () => {
    const b = bancoFalso();
    const api = apiFalsa({ pedir: async () => ({ tipo: 'recusado', erro: 'Confira o CPF.' }) });
    await correr(clicar(b, api));
    expect(b.certidao('trabalhista')).toMatchObject({
      status: 'falhou',
      erro: 'Confira o CPF.',
      custo_brl: 0,
    });
    expect(b.avisos()).toHaveLength(1);
    expect(b.avisos()[0].titulo).toBe('Credora Teste: as certidões não vieram');
  });

  it('a rede caiu no meio do pedido: conta como cobrado e não repete', async () => {
    const b = bancoFalso();
    const api = apiFalsa({ pedir: async () => ({ tipo: 'incerto', erro: 'A conexão caiu.' }) });
    await correr(clicar(b, api));
    expect(b.certidao('trabalhista')).toMatchObject({
      status: 'falhou',
      custo_brl: CUSTO_CERTIDAO_BRL,
    });
    expect(api.pedir).toHaveBeenCalledOnce();
  });

  it('o banco ficou 1 minuto sem guardar o número do pedido: insiste, sem pedir de novo', async () => {
    const b = bancoFalso();
    const volta = Date.now() + MINUTO;
    b.fora.quando = (o, _t, c) => o === 'update' && 'uid' in c && Date.now() < volta;
    const api = apiFalsa();
    await correr(clicar(b, api));
    expect(b.certidao('trabalhista')).toMatchObject({
      uid: 'pedido-trabalhista',
      status: 'pronta',
      resultado: 'limpa',
    });
    expect(api.pedir).toHaveBeenCalledOnce();
  });

  it('o número nunca foi guardado: fica no log, e a certidão conta como cobrada', async () => {
    const b = bancoFalso();
    b.fora.quando = (o, _t, c) => o === 'update' && 'uid' in c;
    const api = apiFalsa();
    await correr(clicar(b, api));
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('buscar à mão'),
      b.certidao('trabalhista')?.id,
      'pedido-trabalhista',
    );
    expect(b.certidao('trabalhista')).toMatchObject({
      status: 'falhou',
      erro: 'O pedido parou no meio. Tente de novo.',
      custo_brl: CUSTO_CERTIDAO_BRL,
    });
    expect(api.pedir).toHaveBeenCalledOnce();
  });
});

describe('guardar o PDF', () => {
  it('a cível federal preenche as duas linhas da tela, 1º e 2º grau', async () => {
    const b = bancoFalso();
    await correr(clicar(b, apiFalsa(), ['federal_civel']));
    expect(b.documentos().map((d) => d.tipo)).toEqual([
      'certidao_civel_federal_1_grau',
      'certidao_civel_federal_2_grau',
    ]);
    expect([...b.arquivos.keys()]).toEqual(b.documentos().map((d) => d.storage_path));
    expect(b.certidao('federal_civel')?.documento_ids).toEqual(b.documentos().map((d) => d.id));
  });

  it('o banco falhou depois de guardar: a repetição não duplica o documento', async () => {
    const b = bancoFalso();
    b.falhas.push((o, _t, c) => o === 'update' && c.status === 'pronta');
    const api = apiFalsa();
    await correr(clicar(b, api));
    expect(api.baixarPdf).toHaveBeenCalledTimes(2);
    expect(b.documentos()).toHaveLength(1);
    expect(b.arquivos.size).toBe(1);
    expect(b.certidao('trabalhista')).toMatchObject({
      status: 'pronta',
      documento_ids: [b.documentos()[0].id],
    });
  });

  it('o PDF não baixou: tenta de novo na próxima volta, sem repetir o pedido', async () => {
    const b = bancoFalso();
    const api = apiFalsa();
    api.baixarPdf.mockResolvedValueOnce({ ok: false, definitivo: false, erro: 'HTTP 500' });
    await correr(clicar(b, api));
    expect(api.baixarPdf).toHaveBeenCalledTimes(2);
    expect(api.pedir).toHaveBeenCalledOnce();
    expect(b.certidao('trabalhista')).toMatchObject({ status: 'pronta', resultado: 'limpa' });
    expect(b.documentos()).toHaveLength(1);
  });

  it.each([
    [
      'limpa vira "conferir"',
      LIMPA,
      { resultado: 'conferir', erro: 'O PDF não abriu.' },
      /\. O PDF não abriu: baixe no site do órgão e anexe\.$/,
    ],
    [
      'pendência continua pendência',
      COM_PROCESSO,
      { resultado: 'pendencia', erro: null },
      /\. O PDF não abriu\.$/,
    ],
  ])('o PDF nunca vai baixar: %s, sem documento', async (_nome, corpo, campos, resumo) => {
    const b = bancoFalso();
    const api = apiFalsa({
      buscar: async () => corpo,
      baixarPdf: async () => ({ ok: false, definitivo: true, erro: 'O PDF passou de 20 MB.' }),
    });
    await correr(clicar(b, api));
    expect(b.certidao('trabalhista')).toMatchObject({
      status: 'pronta',
      ...campos,
      resumo: expect.stringMatching(resumo),
    });
    // O motivo técnico fica no log.
    expect(b.certidao('trabalhista')?.resumo).not.toContain('20 MB');
    expect(b.documentos()).toEqual([]);
  });

  it.each([
    ['nada consta', {}, { resultado: 'conferir', erro: 'O PDF não abriu.' }],
    [
      'saiu com outro nome',
      { nome: 'OUTRA PESSOA QUALQUER' },
      { resultado: 'conferir', erro: null },
    ],
  ])('%s, sem o endereço do PDF: diz que ele não veio e o que fazer', async (_nome, r, campos) => {
    const b = bancoFalso();
    const api = apiFalsa({ buscar: async () => resposta(r, { urlComprovante: null }) });
    await correr(clicar(b, api));
    expect(api.baixarPdf).not.toHaveBeenCalled();
    expect(b.certidao('trabalhista')).toMatchObject({
      status: 'pronta',
      ...campos,
      resumo: expect.stringMatching(/O PDF não abriu: baixe no site do órgão e anexe\.$/),
      documento_ids: [],
    });
  });

  describe('passou dos 20 minutos e o PDF tropeçou', () => {
    const semPdf = async (corpo: typeof LIMPA) => {
      const b = bancoFalso();
      b.ja({ created_at: haMinutos(21) });
      const api = apiFalsa({ buscar: async () => corpo });
      api.baixarPdf.mockResolvedValueOnce({ ok: false, definitivo: false, erro: 'HTTP 503' });
      expect(await recolher(b.sb, { operacaoId: OP }, api)).toBe(0);
      return { b, api };
    };

    it.each([
      ['limpa', LIMPA],
      ['para conferir', COM_DUVIDA],
    ])('%s: falha, e "Tentar de novo" busca o mesmo PDF sem pagar', async (_nome, corpo) => {
      const { b, api } = await semPdf(corpo);
      expect(b.certidao('trabalhista')).toMatchObject({
        status: 'falhou',
        resultado: null,
        erro: 'O PDF não veio. Tente de novo.',
      });
      await correr(clicar(b, api, ['trabalhista'], 'lote-2'));
      expect(api.pedir).not.toHaveBeenCalled();
      expect(b.certidao('trabalhista')?.status).toBe('pronta');
      expect(b.documentos()).toHaveLength(1);
    });

    it('pendência: vale mesmo sem o papel', async () => {
      const { b } = await semPdf(COM_PROCESSO);
      expect(b.certidao('trabalhista')).toMatchObject({
        status: 'pronta',
        resultado: 'pendencia',
        resumo: expect.not.stringContaining('503'),
      });
    });
  });

  it('o papel diz que deixou algo de fora: "nada consta" vira "conferir"', async () => {
    vi.useRealTimers();
    const doc = await PDFDocument.create();
    const texto =
      'JUSTIÇA DO TRABALHO. Certidão Negativa de Débitos Trabalhistas. Nome: Credora Teste. ' +
      'Certifica-se que a pessoa acima não consta como inadimplente. Expedição: 24/12/2026. ' +
      'Esta certidão não abrange os processos do sistema antigo. Validade: 22/06/2027.';
    doc.addPage().drawText(texto, {
      x: 40,
      y: 700,
      size: 10,
      font: await doc.embedFont(StandardFonts.Helvetica),
      maxWidth: 500,
    });
    const bytes = await doc.save();
    const b = bancoFalso();
    b.ja({ uid: 'pedido-trabalhista', lote: 'lote-1' });
    await recolher(
      b.sb,
      { operacaoId: OP },
      apiFalsa({ baixarPdf: async () => ({ ok: true, bytes }) }),
    );
    expect(b.certidao('trabalhista')).toMatchObject({
      status: 'pronta',
      resultado: 'conferir',
      resumo: 'Nada consta. O papel avisa: “não abrange os processos do sistema antigo”.',
      valida_ate: '2027-06-22',
    });
  });

  it('o servidor e a tela aberta recebem juntos: só um guarda', async () => {
    const b = bancoFalso();
    b.ja({});
    const api = apiFalsa({
      baixarPdf: async () => {
        await passar(1_000);
        return { ok: true, bytes: new Uint8Array([1]) };
      },
    });
    await correr(
      Promise.all([
        recolher(b.sb, { lote: 'lote-1' }, api),
        recolher(b.sb, { operacaoId: OP }, api),
      ]),
    );
    expect(api.baixarPdf).toHaveBeenCalledOnce();
    expect(b.documentos()).toHaveLength(1);
  });

  it('o nome do arquivo diz a certidão, o lugar e o dia', () => {
    expect(nomeDoArquivo('federal_civel', 'AL', '2026-12-24')).toBe(
      'certidao-civel-federal-trf5-2026-12-24.pdf',
    );
  });
});

describe('a espera', () => {
  it('formato que a plataforma não conhece: falha, nunca "limpa"', async () => {
    const b = bancoFalso();
    const api = apiFalsa({ buscar: async () => ({ tipo: 'pronta', corpo: { outro: 'formato' } }) });
    await correr(clicar(b, api));
    expect(b.certidao('trabalhista')).toMatchObject({ status: 'falhou', resultado: null });
    expect(b.documentos()).toEqual([]);
  });

  it('falha técnica do órgão não é cobrada', async () => {
    const b = bancoFalso();
    await correr(clicar(b, apiFalsa({ buscar: async () => FALHOU })));
    expect(b.certidao('trabalhista')).toMatchObject({
      status: 'falhou',
      erro: 'Fora do ar.',
      custo_brl: 0,
    });
  });

  it.each<[Consulta, string]>([
    ['tributos_estaduais', SEM_CADASTRO],
    ['trabalhista', 'O órgão não encontrou este CPF. Confira os dados do credor.'],
  ])('%s: o órgão não conhece o CPF: é cobrada e não reabre', async (consulta, erro) => {
    const b = bancoFalso();
    const api = apiFalsa({ buscar: async () => ({ tipo: 'nao_achou' }) });
    await correr(clicar(b, api, [consulta]));
    expect(b.certidao(consulta)).toMatchObject({
      status: 'falhou',
      erro,
      uid: null,
      custo_brl: CUSTO_CERTIDAO_BRL,
    });
    expect(b.documentos()).toEqual([]);
  });

  it('órgão lento: o servidor pede para continuar na volta seguinte', async () => {
    const b = bancoFalso();
    b.ja({});
    const api = apiFalsa({ buscar: async () => ESPERANDO });
    await correr(acompanharLote(b.sb, 'lote-1', 2, api));
    expect(vi.mocked(pedirContinuacao).mock.calls).toEqual([['lote-1', 3]]);
    expect(b.avisos()).toEqual([]);
  });

  it('o tempo de pedir conta nos 200 s da espera', async () => {
    const b = bancoFalso();
    const inicio = Date.now();
    let continuouEm = Infinity;
    vi.mocked(pedirContinuacao).mockImplementation(async () => {
      continuouEm = Date.now() - inicio;
    });
    const api = apiFalsa({
      pedir: async (c) => {
        await passar(40_000);
        return { tipo: 'aceito', uid: `pedido-${c}` };
      },
      buscar: async () => ESPERANDO,
    });
    await correr(clicar(b, api));
    expect(continuouEm).toBeGreaterThan(180_000);
    expect(continuouEm).toBeLessThanOrEqual(200_000);
  });

  // Os prazos máximos de directdata.ts: 40 s para pedir, 35 s para buscar, 45 s para o PDF.
  it.each([0, 10_000, 20_000, 30_000, 40_000])(
    'tudo lento, com pedido de %i ms: a continuação sai antes de o servidor cair',
    async (pedidoMs) => {
      const b = bancoFalso();
      const inicio = Date.now();
      let continuouEm = Infinity;
      vi.mocked(pedirContinuacao).mockImplementation(async () => {
        continuouEm = Date.now() - inicio;
      });
      const api = apiFalsa({
        pedir: async (c) => {
          await passar(pedidoMs);
          return { tipo: 'aceito', uid: `pedido-${c}` };
        },
        buscar: async () => {
          await passar(35_000);
          return LIMPA;
        },
        baixarPdf: async () => {
          await passar(45_000);
          return { ok: false, definitivo: false, erro: 'O PDF não baixou.' };
        },
      });
      await correr(clicar(b, api));
      expect(continuouEm).toBeLessThan(ULTIMA_CHANCE_MS);
    },
  );

  it('o banco falhou uma vez no meio: o servidor continua', async () => {
    const b = bancoFalso();
    b.ja({});
    const api = apiFalsa();
    api.buscar.mockResolvedValueOnce(ESPERANDO);
    const espera = acompanharLote(b.sb, 'lote-1', 0, api);
    await vi.advanceTimersByTimeAsync(1_000);
    b.falhas.push((o) => o === 'select');
    await correr(espera);
    expect(b.certidao('trabalhista')?.status).toBe('pronta');
    expect(b.avisos()).toHaveLength(1);
    expect(pedirContinuacao).not.toHaveBeenCalled();
  });

  it('o banco ficou fora até o fim do prazo: pede para continuar', async () => {
    const b = bancoFalso();
    b.ja({});
    b.fora.quando = (o) => o === 'select';
    await correr(acompanharLote(b.sb, 'lote-1', 0, apiFalsa()));
    expect(vi.mocked(pedirContinuacao).mock.calls).toEqual([['lote-1', 1]]);
  });

  it('terminou tudo: não pede continuação', async () => {
    await correr(clicar(bancoFalso(), apiFalsa()));
    expect(pedirContinuacao).not.toHaveBeenCalled();
  });

  it.each([
    ['órgão que nunca responde', ESPERANDO],
    ['fornecedor fora do ar', SEM_RESPOSTA],
  ])('%s: desiste sozinho dentro das voltas e avisa', async (_nome, volta) => {
    const b = bancoFalso();
    const api = apiFalsa({ buscar: async () => volta });
    vi.mocked(pedirContinuacao).mockImplementation(async (lote, volta) => {
      if (volta <= MAX_VOLTAS) await acompanharLote(b.sb, lote, volta, api);
    });
    await correr(clicar(b, api));
    expect(b.certidao('trabalhista')).toMatchObject({
      status: 'falhou',
      erro: 'O órgão não respondeu. Tente de novo.',
      custo_brl: CUSTO_CERTIDAO_BRL,
    });
    expect(api.pedir).toHaveBeenCalledOnce();
    expect(b.avisos()).toHaveLength(1);
  });

  it.each([
    ['o órgão ainda trabalha, 19 min', ESPERANDO, 19, 'esperando'],
    ['o órgão ainda trabalha, 21 min', ESPERANDO, 21, 'falhou'],
    ['o fornecedor não responde, 19 min', SEM_RESPOSTA, 19, 'esperando'],
    ['o fornecedor não responde, 21 min', SEM_RESPOSTA, 21, 'falhou'],
  ])('%s', async (_nome, volta, minutos, status) => {
    const b = bancoFalso();
    b.ja({ created_at: haMinutos(minutos) });
    const abertas = await recolher(
      b.sb,
      { operacaoId: OP },
      apiFalsa({ buscar: async () => volta }),
    );
    expect(b.certidao('trabalhista')).toMatchObject({ status, custo_brl: CUSTO_CERTIDAO_BRL });
    expect(abertas).toBe(status === 'esperando' ? 1 : 0);
  });

  it.each([
    ['falhou', FALHOU],
    ['ainda esperando', ESPERANDO],
    ['sem resposta', SEM_RESPOSTA],
  ])('resposta velha (%s) não derruba a que outro está guardando', async (_nome, velha) => {
    const b = bancoFalso();
    const l = b.ja({ created_at: haMinutos(180) });
    const api = apiFalsa({
      buscar: async () => {
        l.status = 'guardando';
        return velha;
      },
    });
    await recolher(b.sb, { operacaoId: OP }, api);
    expect(l).toMatchObject({ status: 'guardando', custo_brl: CUSTO_CERTIDAO_BRL });
    expect(b.avisos()).toEqual([]);
  });

  it.each([
    ['falhou', FALHOU],
    ['sem resposta', SEM_RESPOSTA],
  ])('resposta velha (%s) não derruba quem retomou uma guarda parada', async (_nome, velha) => {
    const b = bancoFalso();
    const parada = { status: 'guardando', verificada_em: haMinutos(170) };
    b.ja({ ...parada, created_at: haMinutos(180) });
    const guarda = apiFalsa({
      baixarPdf: async () => {
        await passar(10_000);
        return { ok: true, bytes: new Uint8Array([1]) };
      },
    });
    const atrasada = apiFalsa({
      buscar: async () => {
        await passar(5_000);
        return velha;
      },
    });
    await correr(
      Promise.all([guarda, atrasada].map((api) => recolher(b.sb, { operacaoId: OP }, api))),
    );
    expect(b.certidao('trabalhista')).toMatchObject({
      status: 'pronta',
      custo_brl: CUSTO_CERTIDAO_BRL,
      documento_ids: [b.documentos()[0].id],
    });
  });

  it('reserva parada há mais de 3 minutos: libera a certidão e conta como cobrada', async () => {
    const b = bancoFalso();
    const parada = { status: 'reservada', uid: null, custo_brl: 0 };
    b.ja({ ...parada, created_at: haMinutos(4) });
    b.ja({ ...parada, consulta: 'federal_criminal' });
    const api = apiFalsa();
    expect(await recolher(b.sb, { operacaoId: OP }, api)).toBe(1);
    expect(b.certidao('trabalhista')).toMatchObject({
      status: 'falhou',
      custo_brl: CUSTO_CERTIDAO_BRL,
    });
    expect(b.certidao('federal_criminal')?.status).toBe('reservada');
    expect(api.pedir).not.toHaveBeenCalled();
    expect(api.buscar).not.toHaveBeenCalled();
  });

  it('a tela aberta pula a certidão que o servidor olhou há pouco', async () => {
    const b = bancoFalso();
    b.ja({ verificada_em: new Date(Date.now() - 10_000).toISOString() });
    const api = apiFalsa();
    expect(await recolher(b.sb, { operacaoId: OP }, api, 20_000)).toBe(1);
    expect(api.buscar).not.toHaveBeenCalled();
  });
});

describe('o aviso no sino', () => {
  it('um só por clique, quando a última chega, com a conta certa', async () => {
    const b = bancoFalso();
    const chegaEm: Record<string, number> = { 'pedido-federal_civel': 3 * MINUTO };
    const inicio = Date.now();
    const api = apiFalsa({
      buscar: async (uid) => {
        if (Date.now() - inicio < (chegaEm[uid] ?? 0)) return ESPERANDO;
        return uid === 'pedido-federal_criminal' ? COM_PROCESSO : LIMPA;
      },
    });
    const clique = clicar(b, api, CONSULTAS);
    await vi.advanceTimersByTimeAsync(2 * MINUTO);
    expect(b.avisos()).toEqual([]);
    // A tela aberta continua a mesma espera e chega ao fim junto com o servidor.
    const tela = passar(MINUTO).then(() => recolher(b.sb, { operacaoId: OP }, api));
    await correr(Promise.all([clique, tela]));
    expect(b.avisos()).toHaveLength(1);
    expect(b.avisos()[0]).toMatchObject({
      destinatario: QUEM_CLICOU,
      tipo: 'certidoes_prontas',
      titulo: 'Credora Teste: certidões prontas, 1 com pendência',
      descricao: '4 limpas',
      link: `/operacoes/${OP}/documentos?bloco=certidoes&aviso=lote-1`,
    });
  });

  it.each<[string, Falha]>([
    ['contar as que faltam', (o) => o === 'select'],
    ['marcar como avisado', (o, _t, c) => o === 'update' && 'avisado_em' in c],
    ['gravar o aviso', (o, tabela) => o === 'insert' && tabela === 'notificacoes'],
  ])('o banco falhou ao %s: o aviso sai na volta seguinte', async (_nome, casa) => {
    const b = bancoFalso();
    b.ja({});
    const api = apiFalsa({
      // Só falha depois da resposta: aqui começa o fecho do clique.
      buscar: async () => {
        b.falhas.push(casa);
        return LIMPA;
      },
    });
    await correr(acompanharLote(b.sb, 'lote-1', 0, api));
    expect(b.falhas).toEqual([]);
    expect(b.avisos()).toHaveLength(1);
    expect(pedirContinuacao).not.toHaveBeenCalled();
  });

  it('o banco caiu por 10 segundos na hora do aviso: ele sai quando volta', async () => {
    const b = bancoFalso();
    let volta = 0;
    b.fora.quando = (o, tabela) => {
      if (!volta && o === 'insert' && tabela === 'notificacoes') volta = Date.now() + 10_000;
      return Date.now() < volta;
    };
    await correr(clicar(b, apiFalsa()));
    expect(b.avisos()).toHaveLength(1);
  });

  describe('o servidor caiu e a tela está aberta', () => {
    const abrir = (b: Banco, api = apiFalsa()) => recolher(b.sb, { operacaoId: OP }, api);
    const PRONTA = { status: 'pronta', resultado: 'limpa' };

    it('todas chegaram e o aviso não saiu: a tela avisa, uma vez só', async () => {
      const b = bancoFalso();
      b.ja(PRONTA);
      const api = apiFalsa();
      expect(await abrir(b, api)).toBe(0);
      expect(await abrir(b, api)).toBe(0);
      expect(b.avisos().map((a) => a.destinatario)).toEqual([QUEM_CLICOU]);
      expect(api.buscar).not.toHaveBeenCalled();
    });

    it('ainda falta uma do clique: não avisa', async () => {
      const b = bancoFalso();
      b.ja(PRONTA);
      b.ja({ consulta: 'federal_criminal' });
      expect(await abrir(b, apiFalsa({ buscar: async () => ESPERANDO }))).toBe(1);
      expect(b.avisos()).toEqual([]);
    });

    it('o aviso não foi gravado: conta como "ainda falta" e sai na próxima', async () => {
      const b = bancoFalso();
      const l = b.ja(PRONTA);
      b.falhas.push((o, tabela) => o === 'insert' && tabela === 'notificacoes');
      expect(await abrir(b)).toBe(1);
      expect(l.avisado_em).toBeNull();
      expect(await abrir(b)).toBe(0);
      expect(b.avisos()).toHaveLength(1);
    });

    it('clique já avisado: não mexe', async () => {
      const b = bancoFalso();
      b.ja({ ...PRONTA, avisado_em: haMinutos(5) });
      expect(await abrir(b)).toBe(0);
      expect(b.avisos()).toEqual([]);
    });
  });
});

describe('no cartório, com a compra aprovada', () => {
  const avisados = (b: Banco) => b.avisos().map((a) => a.destinatario);

  it.each([
    ['pendência', COM_PROCESSO],
    ['certidão para conferir', COM_DUVIDA],
  ])('%s: avisa também quem aprovou a compra', async (_nome, corpo) => {
    const b = bancoFalso();
    b.noCartorio();
    await correr(clicar(b, apiFalsa({ buscar: async () => corpo })));
    expect(avisados(b)).toEqual([QUEM_CLICOU, QUEM_APROVOU]);
  });

  it('a pendência chegou já no pagamento: também avisa quem aprovou', async () => {
    const b = bancoFalso();
    b.noCartorio();
    b.mudarEtapa('pagamento');
    b.ja({});
    await recolher(b.sb, { operacaoId: OP }, apiFalsa({ buscar: async () => COM_PROCESSO }));
    expect(avisados(b)).toEqual([QUEM_CLICOU, QUEM_APROVOU]);
  });

  it.each([
    ['igual à que ele viu antes de aprovar: só quem clicou', COM_PROCESSO, []],
    ['era limpa: ele fica sabendo', LIMPA, [QUEM_APROVOU]],
  ])('pendência renovada, %s', async (_nome, antes, tambem) => {
    const b = bancoFalso();
    const api = apiFalsa();
    api.buscar.mockResolvedValueOnce(antes).mockResolvedValue(COM_PROCESSO);
    vi.setSystemTime(new Date('2026-12-21T12:00:00-03:00'));
    await correr(clicar(b, api, ['trabalhista'], 'lote-1'));
    vi.setSystemTime(AGORA);
    b.noCartorio();
    await correr(clicar(b, api, ['trabalhista'], 'lote-2'));
    expect(avisados(b)).toEqual([QUEM_CLICOU, QUEM_CLICOU, ...tambem]);
  });

  describe('chegou ao cartório por "Mudar etapa", sem parecer da compra', () => {
    const comPendencia = () => apiFalsa({ buscar: async () => COM_PROCESSO });

    it('reaberta depois de um "não": a pendência que já existia avisa os admins', async () => {
      const b = bancoFalso();
      vi.setSystemTime(new Date('2026-12-21T12:00:00-03:00'));
      await correr(clicar(b, comPendencia(), ['trabalhista'], 'lote-1'));
      vi.setSystemTime(AGORA);
      b.noCartorio('reprovado');
      await correr(clicar(b, comPendencia(), ['trabalhista'], 'lote-2'));
      expect(avisados(b)).toEqual([QUEM_CLICOU, QUEM_CLICOU, ADMIN]);
    });

    it('avisa os admins ativos', async () => {
      const b = bancoFalso();
      b.mudarEtapa('cartorio');
      await correr(clicar(b, comPendencia()));
      expect(avisados(b)).toEqual([QUEM_CLICOU, ADMIN]);
    });

    it.each(['pareceres', 'operacao_cedente', 'usuarios'])(
      'o banco falhou ao ler %s: o aviso sai na volta seguinte, uma vez para cada',
      async (tabela) => {
        const b = bancoFalso();
        b.mudarEtapa('cartorio');
        b.falhas.push((_o, t) => t === tabela);
        await correr(clicar(b, comPendencia()));
        expect(b.falhas).toEqual([]);
        expect(avisados(b)).toEqual([QUEM_CLICOU, ADMIN]);
      },
    );
  });

  it('tudo limpo: avisa só quem clicou', async () => {
    const b = bancoFalso();
    b.noCartorio();
    await correr(clicar(b, apiFalsa()));
    expect(avisados(b)).toEqual([QUEM_CLICOU]);
  });

  it('quem aprovou é quem clicou: um aviso só', async () => {
    const b = bancoFalso();
    b.noCartorio();
    b.ja({ criado_por: QUEM_APROVOU });
    await recolher(b.sb, { operacaoId: OP }, apiFalsa({ buscar: async () => COM_PROCESSO }));
    expect(avisados(b)).toEqual([QUEM_APROVOU]);
  });

  it('pendência de volta na DD fiscal: a compra ainda vai ser decidida, avisa só quem clicou', async () => {
    const b = bancoFalso();
    b.noCartorio();
    b.mudarEtapa('due_diligence_fiscal');
    await correr(clicar(b, apiFalsa({ buscar: async () => COM_PROCESSO })));
    expect(avisados(b)).toEqual([QUEM_CLICOU]);
  });
});
