import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Cancelar e reabrir, com o banco simulado em memória (dados inventados). O
 * histórico de etapas é gravado por gatilho no banco; aqui o teste imita.
 */
type Linha = Record<string, unknown>;
const banco = vi.hoisted(() => ({
  perfil: 'admin',
  operacoes: [] as Record<string, unknown>[],
  etapas_operacao: [] as Record<string, unknown>[],
  tarefas: [] as Record<string, unknown>[],
  /** Roda depois de ler a operação e antes de gravar: outra pessoa clicou. */
  noMeio: null as (() => void) | null,
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/fluxo/gravar', () => ({ atualizarOperacaoComo: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'eu' } } }) },
    from: consulta,
  }),
}));

function consulta(tabela: string) {
  const linhas = (): Linha[] =>
    tabela === 'usuarios'
      ? [{ id: 'eu', nome: 'Renato', perfil: { slug: banco.perfil } }]
      : ((banco as unknown as Record<string, Linha[]>)[tabela] ?? []);
  const filtros: ((l: Linha) => boolean)[] = [];
  let mudanca: Linha | null = null;
  let doMaisNovo = false;
  const rodar = () => {
    if (mudanca && tabela === 'operacoes') banco.noMeio?.();
    const alvo = linhas().filter((l) => filtros.every((f) => f(l)));
    for (const l of mudanca ? alvo : []) {
      const etapa = mudanca?.etapa_atual;
      if (tabela === 'operacoes' && etapa && etapa !== l.etapa_atual) {
        for (const h of banco.etapas_operacao) h.saiu_em ??= 'agora';
        banco.etapas_operacao.push({
          operacao_id: l.id,
          etapa,
          entrou_em: new Date().toISOString(),
          saiu_em: null,
          autorizado_por_id: 'eu',
        });
      }
      Object.assign(l, mudanca);
    }
    return doMaisNovo ? alvo.toReversed() : alvo;
  };
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => {
      // `perfil.slug`: a lista de admins já vem só com o Renato.
      if (!c.includes('.')) filtros.push((l) => c === 'ativo' || l[c] === v);
      return q;
    },
    is: (c: string, v: unknown) => (filtros.push((l) => (l[c] ?? null) === v), q),
    in: (c: string, v: unknown[]) => (filtros.push((l) => v.includes(l[c])), q),
    like: (c: string, v: string) => (
      filtros.push((l) => String(l[c]).startsWith(v.replace('%', ''))),
      q
    ),
    order: (_c: string, o?: { ascending: boolean }) => ((doMaisNovo = o?.ascending === false), q),
    limit: () => q,
    returns: () => q,
    update: (m: Linha) => ((mudanca = m), q),
    insert: async (l: Linha) => (linhas().push({ id: 'nova', status: 'pendente', ...l }), {}),
    single: async () => ({ data: rodar().map((l) => ({ ...l }))[0] ?? null, error: null }),
    maybeSingle: async () => ({ data: rodar()[0] ?? null, error: null }),
    then: (ok: (v: unknown) => unknown) =>
      Promise.resolve({ data: rodar().map((l) => ({ ...l })), error: null }).then(ok),
  };
  return q;
}

import { mudarEtapa, reabrirOperacao } from './actions';

const op = () => banco.operacoes[0]!;
const historico = () => banco.etapas_operacao.map((h) => h.etapa);
const abertas = () => banco.tarefas.filter((t) => t.status === 'pendente').map((t) => t.titulo);

/** Uma operação que parou em `etapas.at(-1)` depois de passar pelas outras. */
function montar(...etapas: string[]) {
  banco.operacoes = [
    {
      id: 'op',
      etapa_atual: etapas.at(-1),
      preco_aceito: true,
      preco_proposto: 100,
      cedente_nome: 'Credora Teste',
      juridico_id: 'adv',
      juridico: { ativo: true },
      responsavel_atual_id: null,
    },
  ];
  banco.etapas_operacao = etapas.map((etapa, i) => ({
    operacao_id: 'op',
    etapa,
    saiu_em: i < etapas.length - 1 ? 'antes' : null,
  }));
  banco.tarefas = [];
}

beforeEach(() => {
  banco.perfil = 'admin';
  banco.noMeio = null;
  montar('precificacao', 'aceite', 'due_diligence_juridica', 'cancelada');
  banco.tarefas = [
    { id: 't1', operacao_id: 'op', titulo: 'Avisar o credor: Credora Teste', status: 'pendente' },
    { id: 't2', operacao_id: 'op', titulo: 'Ligar para o cartório', status: 'pendente' },
  ];
});

describe('reabrirOperacao', () => {
  it('volta para a etapa em que estava, com o advogado, o aceite e o motivo no histórico', async () => {
    expect(await reabrirOperacao('op', '  a penhora foi retirada ')).toEqual({ ok: true });
    expect(op()).toMatchObject({
      etapa_atual: 'due_diligence_juridica',
      responsavel_atual_id: 'adv',
      juridico_id: 'adv',
      preco_aceito: true,
    });
    expect(banco.etapas_operacao.at(-1)).toMatchObject({
      etapa: 'due_diligence_juridica',
      observacao: 'Reaberta: a penhora foi retirada',
    });
    // Não é mais para avisar o credor; a tarefa criada à mão fica.
    expect(abertas()).toEqual(['Ligar para o cartório', 'Parecer jurídico: Credora Teste']);
  });

  it('compra não aprovada volta para quem decide a compra', async () => {
    montar('precificacao', 'aceite', 'due_diligence_fiscal', 'analise_investimento', 'cancelada');
    expect(await reabrirOperacao('op', 'o Renato mudou de ideia')).toEqual({ ok: true });
    expect(op()).toMatchObject({
      etapa_atual: 'analise_investimento',
      responsavel_atual_id: 'eu',
      preco_aceito: true,
    });
    expect(abertas()).toEqual(['Análise de investimento: Credora Teste']);
  });

  it('as tarefas que o cancelamento fechou voltam, com o prazo e quem tinha', async () => {
    montar('analise_investimento', 'cartorio');
    const marcado = {
      id: 't1',
      operacao_id: 'op',
      titulo: 'Cartório marcado: Credora Teste',
      status: 'pendente',
      prazo: '2027-01-10',
      destinatario_id: 'estagiaria',
    };
    banco.tarefas = [{ ...marcado }];
    expect((await mudarEtapa('op', 'cancelada', 'cliquei errado')).ok).toBe(true);
    expect(abertas()).toEqual([]);
    expect((await reabrirOperacao('op', 'cliquei errado')).ok).toBe(true);
    expect(op()).toMatchObject({ etapa_atual: 'cartorio', responsavel_atual_id: null });
    expect(banco.tarefas).toEqual([{ ...marcado, concluida_em: null, concluida_por_id: null }]);
  });

  it('estava com o estagiário, respondendo o jurídico: volta para o estagiário', async () => {
    montar('aceite', 'due_diligence_juridica');
    banco.tarefas = [
      { id: 't1', operacao_id: 'op', titulo: 'Pedido do jurídico: Credora', status: 'pendente' },
    ];
    await mudarEtapa('op', 'cancelada', 'cliquei errado');
    expect((await reabrirOperacao('op', 'cliquei errado')).ok).toBe(true);
    expect(op()).toMatchObject({ responsavel_atual_id: null, juridico_id: 'adv' });
    expect(abertas()).toEqual(['Pedido do jurídico: Credora']);
  });

  it('advogado com a conta desativada não recebe: a tela pede para escolher outro', async () => {
    op().juridico = { ativo: false };
    expect((await reabrirOperacao('op', 'x')).ok).toBe(true);
    expect(op()).toMatchObject({ responsavel_atual_id: null, juridico_id: null });
    expect(abertas()).toEqual(['Ligar para o cartório']);
  });

  it.each(['gestao', 'juridico', 'comercial', 'broker', ''])('%s não reabre', async (perfil) => {
    banco.perfil = perfil;
    expect(await reabrirOperacao('op', 'motivo')).toEqual({
      ok: false,
      error: 'Só um admin pode reabrir a operação.',
    });
    expect(op().etapa_atual).toBe('cancelada');
  });

  it('pede o motivo', async () => {
    expect((await reabrirOperacao('op', '   ')).ok).toBe(false);
    expect(op().etapa_atual).toBe('cancelada');
  });

  it('finalizada não reabre (já foi paga), nem a que está andando', async () => {
    for (const etapas of [
      ['pagamento', 'finalizada'],
      ['cancelada', 'due_diligence_fiscal'],
    ]) {
      montar(...etapas);
      expect((await reabrirOperacao('op', 'motivo')).ok, etapas.join()).toBe(false);
      expect(historico()).toEqual(etapas);
    }
  });

  it('dois admins ao mesmo tempo: o segundo não desfaz o que o primeiro fez', async () => {
    banco.noMeio = () => void (op().etapa_atual = 'due_diligence_fiscal');
    const r = await reabrirOperacao('op', 'motivo');
    expect(r).toEqual({ ok: false, error: expect.stringContaining('Atualize a página') });
    expect(op().etapa_atual).toBe('due_diligence_fiscal');
    expect(abertas()).toContain('Avisar o credor: Credora Teste');
  });
});

describe('mudarEtapa', () => {
  it('cancelar pede o motivo e guarda no histórico', async () => {
    montar('precificacao', 'aceite');
    expect(await mudarEtapa('op', 'cancelada', ' ')).toEqual({
      ok: false,
      error: 'Escreva o motivo do cancelamento.',
    });
    expect(op().etapa_atual).toBe('aceite');

    expect(await mudarEtapa('op', 'cancelada', 'o credor desistiu')).toEqual({ ok: true });
    expect(banco.etapas_operacao.at(-1)).toMatchObject({
      etapa: 'cancelada',
      observacao: 'o credor desistiu',
    });
  });

  it('nas outras mudanças a observação segue opcional, e a cancelada não sai por aqui', async () => {
    montar('precificacao', 'aceite');
    expect(await mudarEtapa('op', 'precificacao', '')).toEqual({ ok: true });
    // Voltou para o preço: o aceite do credor não vale mais.
    expect(op()).toMatchObject({ etapa_atual: 'precificacao', preco_aceito: null });

    montar('aceite', 'cancelada');
    expect((await mudarEtapa('op', 'aceite', 'motivo')).ok).toBe(false);
    expect(op().etapa_atual).toBe('cancelada');
  });
});
