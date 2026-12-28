import { beforeEach, describe, expect, it, vi } from 'vitest';
import { feitoHoje, TITULO_REGISTRO } from '@/lib/crm/registro-hoje';
import { hojeEmSaoPaulo } from '@/lib/datas';

/**
 * Os cliques de verdade (server actions) contra um banco de mentira em
 * memória, com os gatilhos que importam: status_desde, lead_atividades e
 * updated_at. O que se confere: Desfazer devolve o credor exatamente como
 * estava.
 */
type Linha = Record<string, unknown>;
const banco = { leads: [] as Linha[], tarefas: [] as Linha[], lead_atividades: [] as Linha[] };
let relogio = 0;
let usuario = 'eu';
let seq = 0;
const agoraIso = () => new Date((relogio += 250)).toISOString();

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => cliente() }));

function cliente() {
  return {
    auth: { getUser: async () => ({ data: { user: { id: usuario } } }) },
    from: (tabela: string) => consulta(tabela),
  };
}

function consulta(tabela: string) {
  const linhas = () => (banco as Record<string, Linha[]>)[tabela] ?? [];
  const filtros: ((l: Linha) => boolean)[] = [];
  let ordem: { coluna: string; desc: boolean } | null = null;
  let mudanca: Linha | null = null;
  let nova: Linha | null = null;
  const executar = () => {
    if (nova) {
      const quando = agoraIso();
      linhas().push({
        id: `t${++seq}`,
        prazo: null,
        concluida_em: null,
        concluida_por_id: null,
        ...nova,
        created_at: quando,
        updated_at: quando,
      });
      return [];
    }
    const alvo = linhas().filter((l) => filtros.every((f) => f(l)));
    if (ordem) {
      const { coluna, desc } = ordem;
      alvo.sort((a, b) => String(a[coluna]).localeCompare(String(b[coluna])) * (desc ? -1 : 1));
    }
    if (mudanca) {
      const quando = agoraIso();
      for (const l of alvo) {
        const antes = l.status;
        Object.assign(l, mudanca);
        if (tabela === 'tarefas') l.updated_at = quando;
        if (tabela === 'leads' && mudanca.status && antes !== l.status) {
          l.status_desde = quando;
          if (l.status !== 'perdido') l.motivo_perda_codigo = null;
          banco.lead_atividades.push({
            lead_id: l.id,
            tipo: 'etapa',
            de: antes,
            para: l.status,
            detalhe: l.motivo_perda ?? null,
            autor_id: usuario,
            created_at: quando,
          });
        }
      }
    }
    return alvo.map((l) =>
      tabela === 'leads'
        ? { ...l, retornos: banco.tarefas.filter((t) => t.lead_id === l.id).map((t) => ({ ...t })) }
        : { ...l },
    );
  };
  const q = {
    select: () => q,
    order: (coluna: string, o?: { ascending?: boolean }) => (
      (ordem = { coluna, desc: o?.ascending === false }),
      q
    ),
    limit: () => q,
    returns: () => q,
    eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
    neq: (c: string, v: unknown) => (filtros.push((l) => l[c] !== v), q),
    in: (c: string, v: unknown[]) => (filtros.push((l) => v.includes(l[c])), q),
    not: (c: string) => (filtros.push((l) => l[c] !== null), q),
    update: (m: Linha) => ((mudanca = m), q),
    insert: (n: Linha) => ((nova = n), q),
    maybeSingle: async () => ({ data: executar()[0] ?? null, error: null }),
    then: (ok: (r: { data: Linha[]; error: null }) => unknown) =>
      Promise.resolve({ data: executar(), error: null }).then(ok),
  };
  return q;
}

const { registrarResultado, desfazerRegistro } = await import('./actions');
const { mudarStatusLead } = await import('../crm/actions');

const HOJE = '2026-12-16';
const lead = () => banco.leads[0]!;
const abertas = () =>
  banco.tarefas
    .filter((t) => t.status === 'pendente')
    .map((t) => t.titulo as string)
    .sort();
const feito = () =>
  feitoHoje(
    {
      status: lead().status as string,
      status_desde: lead().status_desde as string,
      etapas: banco.lead_atividades as never,
      tarefas: banco.tarefas as never,
    },
    HOJE,
  );
const passar = (segundos: number) => (relogio += segundos * 1000);

function comecar(status: string, status_desde = '2026-12-07T12:00:00.000Z') {
  banco.leads = [
    {
      id: 'c1',
      status,
      status_desde,
      created_at: status_desde,
      motivo_perda: null,
      motivo_perda_codigo: null,
    },
  ];
  banco.tarefas = [];
  banco.lead_atividades = [];
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  relogio = Date.parse('2026-12-16T17:00:00Z'); // 14h em Brasília
  vi.setSystemTime(relogio);
  usuario = 'eu';
  seq = 0;
  expect(hojeEmSaoPaulo()).toBe(HOJE);
});

describe('registrar e desfazer', () => {
  it.each(['mandei', 'respondeu', 'nao_atende', 'nao_quer'] as const)(
    '%s: deixa marca e o Desfazer devolve o credor novo como estava',
    async (resposta) => {
      comecar('novo');
      expect(await registrarResultado('c1', resposta)).toMatchObject({ ok: true });
      expect(feito()).not.toBeNull();
      passar(120);
      expect(await desfazerRegistro('c1')).toEqual({ ok: true });
      expect(lead()).toMatchObject({ status: 'novo', status_desde: '2026-12-07T12:00:00.000Z' });
      expect(abertas()).toEqual([]);
      expect(feito()).toBeNull();
      // Nada mais para desfazer.
      expect(await desfazerRegistro('c1')).toMatchObject({ ok: false });
    },
  );

  it('o caso do teste: "Mandei" e logo "Não atende" deixa um retorno só; desfaz um de cada vez', async () => {
    comecar('novo');
    await registrarResultado('c1', 'mandei');
    passar(5);
    await registrarResultado('c1', 'nao_atende');
    expect(abertas()).toEqual([TITULO_REGISTRO.nao_atende]);
    expect(feito()?.texto).toBe('Não atendeu');

    passar(5);
    await desfazerRegistro('c1');
    expect(lead().status).toBe('em_contato');
    expect(abertas()).toEqual([TITULO_REGISTRO.mandei]);
    expect(feito()?.texto).toBe('Mensagem enviada');

    passar(5);
    await desfazerRegistro('c1');
    expect(lead().status).toBe('novo');
    expect(abertas()).toEqual([]);
    expect(feito()).toBeNull();
  });

  it('voltar para Novo arrastando no CRM dá o mesmo resultado que o Desfazer', async () => {
    comecar('novo');
    await registrarResultado('c1', 'mandei');
    await mudarStatusLead('c1', 'novo');
    expect(abertas()).toEqual([]);
    expect(feito()).toBeNull();
  });

  it('retorno vencido: responder cumpre, desfazer reabre', async () => {
    comecar('em_contato');
    banco.tarefas.push({
      id: 'velha',
      lead_id: 'c1',
      titulo: 'Ligar depois do almoço',
      prazo: HOJE,
      status: 'pendente',
      criado_por_id: 'eu',
      created_at: '2026-12-14T12:00:00.000Z',
      updated_at: '2026-12-14T12:00:00.000Z',
      concluida_em: null,
      concluida_por_id: null,
    });
    // A conclusão grava a hora do aplicativo; a do banco vai no updated_at.
    await registrarResultado('c1', 'respondeu');
    expect(abertas()).toEqual([]);
    expect(feito()?.texto).toBe('Respondeu');
    passar(30);
    await desfazerRegistro('c1');
    expect(abertas()).toEqual(['Ligar depois do almoço']);
    expect(lead().status_desde).toBe('2026-12-07T12:00:00.000Z');
  });

  it('Perdido por engano: volta para a etapa e a contagem de dias não recomeça', async () => {
    comecar('em_contato');
    await registrarResultado('c1', 'nao_quer', 'Número errado');
    expect(lead()).toMatchObject({ status: 'perdido', motivo_perda: 'Número errado' });
    passar(600);
    await desfazerRegistro('c1');
    expect(lead()).toMatchObject({
      status: 'em_contato',
      motivo_perda: null,
      status_desde: '2026-12-07T12:00:00.000Z',
    });
    // De novo, para garantir que a segunda volta não pega a data da primeira.
    await registrarResultado('c1', 'nao_quer');
    await desfazerRegistro('c1');
    expect(lead().status_desde).toBe('2026-12-07T12:00:00.000Z');
  });

  it('não desfaz o que outra pessoa registrou', async () => {
    comecar('novo');
    await registrarResultado('c1', 'mandei');
    usuario = 'gestao';
    expect(await desfazerRegistro('c1')).toMatchObject({ ok: false });
    expect(lead().status).toBe('em_contato');
  });

  it('mudou de etapa no CRM depois do clique: desfazer só tira o retorno', async () => {
    comecar('novo');
    await registrarResultado('c1', 'mandei');
    passar(300);
    await mudarStatusLead('c1', 'qualificado');
    await desfazerRegistro('c1');
    expect(lead().status).toBe('qualificado');
    expect(abertas()).toEqual([]);
  });

  it('credor que virou operação não volta por aqui', async () => {
    comecar('ganho');
    expect(await registrarResultado('c1', 'mandei')).toMatchObject({ ok: false });
    expect(await desfazerRegistro('c1')).toMatchObject({ ok: false });
    expect(lead().status).toBe('ganho');
    expect(banco.tarefas).toEqual([]);
  });

  it.each([
    ['nao_atende', 'em_contato', 'em_contato'],
    ['nao_atende', 'novo', 'novo'],
    ['nao_atende', 'proposta_enviada', 'proposta_enviada'],
    ['mandei', 'novo', 'em_contato'],
    ['mandei', 'proposta_enviada', 'proposta_enviada'],
    ['respondeu', 'qualificado', 'qualificado'],
  ] as const)(
    '"Não quer vender" por engano e depois %s, estando em %s: fica em %s; desfaz um de cada vez',
    async (certa, estava, fica) => {
      comecar(estava);
      await registrarResultado('c1', 'nao_quer', 'Número errado');
      passar(8);
      expect(await registrarResultado('c1', certa)).toMatchObject({ ok: true });
      expect(lead()).toMatchObject({ status: fica, motivo_perda: null });
      expect(feito()?.tipo).toBe(certa === 'mandei' ? 'mensagem' : certa);
      expect(abertas()).toEqual(certa === 'respondeu' ? [] : [TITULO_REGISTRO[certa]]);

      passar(8);
      await desfazerRegistro('c1');
      expect(lead()).toMatchObject({ status: 'perdido', motivo_perda: 'Número errado' });
      expect(abertas()).toEqual([]);
      passar(8);
      await desfazerRegistro('c1');
      expect(lead()).toMatchObject({
        status: estava,
        status_desde: '2026-12-07T12:00:00.000Z',
      });
      expect(feito()).toBeNull();
    },
  );

  it.each(['mandei', 'nao_quer'] as const)(
    'desfazer %s não esconde o "Não atende" de antes, que continua valendo',
    async (errado) => {
      comecar('novo');
      await registrarResultado('c1', 'nao_atende');
      passar(60);
      await registrarResultado('c1', errado);
      passar(5);
      await desfazerRegistro('c1');
      expect(lead().status).toBe('novo');
      expect(feito()?.texto).toBe('Não atendeu');
      expect(abertas()).toEqual([TITULO_REGISTRO.nao_atende]);
      // E ainda dá para desfazer esse também.
      await desfazerRegistro('c1');
      expect(feito()).toBeNull();
      expect(abertas()).toEqual([]);
    },
  );

  it('voltou para Novo no CRM, clicou e desfez: continua nos Novos', async () => {
    comecar('novo');
    await registrarResultado('c1', 'respondeu');
    passar(300);
    await mudarStatusLead('c1', 'novo');
    passar(300);
    await registrarResultado('c1', 'mandei');
    passar(5);
    await desfazerRegistro('c1');
    expect(lead().status).toBe('novo');
    expect(feito()).toBeNull();
  });

  it('desfazer não mexe na etapa que a pessoa mudou no CRM antes do clique', async () => {
    comecar('em_contato');
    await mudarStatusLead('c1', 'qualificado');
    passar(20);
    await registrarResultado('c1', 'respondeu');
    await desfazerRegistro('c1');
    expect(lead().status).toBe('qualificado');
  });

  it('reaberto de verdade outro dia: a contagem não recua para a primeira passagem', async () => {
    comecar('em_contato', '2026-12-15T12:00:00.000Z');
    const etapa = (de: string, para: string, created_at: string) => ({
      lead_id: 'c1',
      tipo: 'etapa',
      de,
      para,
      detalhe: null,
      autor_id: 'eu',
      created_at,
    });
    banco.lead_atividades = [
      etapa('novo', 'em_contato', '2026-12-08T12:00:00.000Z'),
      etapa('em_contato', 'perdido', '2026-12-10T12:00:00.000Z'),
      etapa('perdido', 'em_contato', '2026-12-15T12:00:00.000Z'),
    ];
    await registrarResultado('c1', 'nao_quer');
    await desfazerRegistro('c1');
    expect(lead().status_desde).toBe('2026-12-15T12:00:00.000Z');
  });

  it('mudou de etapa antes de existir histórico: não volta para a data de criação', async () => {
    comecar('em_contato', '2026-10-01T12:00:00.000Z');
    await registrarResultado('c1', 'nao_quer');
    await desfazerRegistro('c1');
    expect(lead().status_desde).toBe('2026-12-07T03:00:00.000Z');
  });

  it('devolve o código "ofício ainda não saiu" junto com o motivo', async () => {
    comecar('em_contato');
    await mudarStatusLead('c1', 'perdido', 'Sem ofício', 'sem_oficio');
    passar(60);
    await registrarResultado('c1', 'mandei');
    expect(lead().motivo_perda_codigo).toBeNull();
    await desfazerRegistro('c1');
    expect(lead()).toMatchObject({
      status: 'perdido',
      motivo_perda: 'Sem ofício',
      motivo_perda_codigo: 'sem_oficio',
    });
  });

  it('"Mandei" que demorou 9 segundos em produção ainda desfaz a etapa', async () => {
    comecar('novo');
    await registrarResultado('c1', 'mandei');
    const tarefa = banco.tarefas[0]!;
    tarefa.created_at = tarefa.updated_at = new Date((relogio += 9_000)).toISOString();
    passar(5);
    await desfazerRegistro('c1');
    expect(lead().status).toBe('novo');
  });
});

describe('mudar a etapa pelo CRM (arrastando ou pela ficha)', () => {
  it('traz de volta quem está em Perdido há dias e limpa o motivo', async () => {
    comecar('perdido');
    Object.assign(lead(), { motivo_perda: 'Não quer vender', motivo_perda_codigo: 'sem_oficio' });
    expect(await mudarStatusLead('c1', 'em_contato')).toEqual({ ok: true });
    expect(lead()).toMatchObject({
      status: 'em_contato',
      motivo_perda: null,
      motivo_perda_codigo: null,
    });
  });

  it('Perdido sem motivo é recusado e nada muda', async () => {
    comecar('em_contato');
    expect(await mudarStatusLead('c1', 'perdido', '  ')).toMatchObject({ ok: false });
    expect(lead().status).toBe('em_contato');
  });

  it('quem já virou operação não sai de Ganho por uma tela antiga', async () => {
    comecar('ganho');
    for (const [etapa, motivo] of [['novo'], ['perdido', 'desistiu']] as const) {
      expect(await mudarStatusLead('c1', etapa, motivo)).toEqual({
        ok: false,
        error: 'Este credor já virou operação. Continue por ela.',
      });
    }
    expect(lead().status).toBe('ganho');
    expect(banco.lead_atividades).toEqual([]);
  });

  it('credor de outra pasta: diz que não achou', async () => {
    comecar('novo');
    expect(await mudarStatusLead('outro', 'em_contato')).toEqual({
      ok: false,
      error: 'Credor não encontrado ou sem permissão.',
    });
  });

  it('trouxe de volta pelo CRM e clicou no Hoje logo depois: o Desfazer não devolve pra Perdido', async () => {
    comecar('perdido');
    await mudarStatusLead('c1', 'em_contato');
    passar(20);
    await registrarResultado('c1', 'nao_atende');
    await desfazerRegistro('c1');
    expect(lead().status).toBe('em_contato');
    expect(abertas()).toEqual([]);
  });
});
