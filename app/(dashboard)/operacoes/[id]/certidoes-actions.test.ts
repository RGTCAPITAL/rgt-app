import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * O clique em "Puxar certidões": quem pode, o que precisa estar no cadastro e o
 * que é pedido. Daqui para a frente custa dinheiro, então toda recusa confere
 * que nada foi reservado. Banco simulado, dados inventados.
 */

type Reg = Record<string, unknown>;

const mundo = vi.hoisted(() => ({
  role: 'comercial',
  etapa: 'due_diligence_fiscal',
  cartorioEm: null as string | null,
  cpf: '123.456.789-09' as string | null,
  /** O CPF que o banco tem depois da reserva: alguém corrigiu no meio. */
  cpfDepois: null as string | null,
  soltos: [] as Record<string, unknown>[],
  nascimento: '1950-01-31' as string | null,
  uf: 'AL' as string | null,
  tipoPessoa: 'fisica',
  consultas: [] as Record<string, unknown>[],
  documentos: [] as Record<string, unknown>[],
  erroCertidoes: null as { code: string; message: string } | null,
  erroAoGravar: null as { message: string } | null,
  gravados: [] as Record<string, unknown>[],
  depois: [] as (() => unknown)[],
}));

const servidor = vi.hoisted(() => ({ from: null as unknown }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/server', () => ({ after: (t: () => unknown) => void mundo.depois.push(t) }));
vi.mock('@/lib/certidoes/puxar', () => ({
  reservar: vi.fn(async (_sb: unknown, p: { consultas: string[] }) => {
    if (mundo.cpfDepois) mundo.cpf = mundo.cpfDepois;
    return { ok: true, quantas: p.consultas.length };
  }),
  rodarLote: vi.fn(async () => undefined),
  recolher: vi.fn(async () => 0),
}));
vi.mock('@/lib/supabase/service', () => {
  const solta = (campos: Record<string, unknown>) => ({
    eq: () => ({ in: async () => void mundo.soltos.push(campos) }),
  });
  servidor.from = () => ({ update: solta });
  return { createServiceClient: () => servidor };
});
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'eu' } } }) },
    from: (tabela: string) => {
      const filtros: ((l: Reg) => boolean)[] = [];
      const respostas: Record<string, { data: unknown; error?: unknown }> = {
        operacoes: {
          data: {
            id: 'op-1',
            cedente_nome: 'Credora Teste',
            etapa_atual: mundo.etapa,
            cartorio_em: mundo.cartorioEm,
            dono_id: 'eu',
            juridico_id: null,
            responsavel_atual_id: null,
            tipo: 'precatorio',
            cedente_cpf: mundo.cpf,
            cedente_data_nascimento: mundo.nascimento,
          },
        },
        usuarios: { data: { ativo: true, perfil: { slug: mundo.role } } },
        documentos: { data: mundo.documentos },
        operacao_cedente: { data: { uf: mundo.uf, tipo_pessoa: mundo.tipoPessoa } },
        certidao_consultas: mundo.erroCertidoes
          ? { data: null, error: mundo.erroCertidoes }
          : { data: mundo.consultas },
      };
      const r = { error: null, ...respostas[tabela] };
      const q = {
        select: () => q,
        eq: () => q,
        is: (c: string, v: unknown) => {
          filtros.push((l) => (l[c] ?? null) === v);
          return q;
        },
        in: () => q,
        order: () => q,
        limit: () => q,
        returns: () => q,
        single: async () => r,
        maybeSingle: async () => r,
        upsert: async (linha: Reg) => {
          mundo.gravados.push({ tabela, ...linha });
          return { error: mundo.erroAoGravar };
        },
        then: (ok: (v: typeof r) => unknown, falha?: (e: unknown) => unknown) =>
          Promise.resolve(
            Array.isArray(r.data)
              ? { ...r, data: r.data.filter((l: Reg) => filtros.every((f) => f(l))) }
              : r,
          ).then(ok, falha),
      };
      return q;
    },
  }),
}));

import { recolher, reservar, rodarLote } from '@/lib/certidoes/puxar';
import { CONSULTAS } from '@/lib/certidoes/tipos';
import { acompanharCertidoes, puxarCertidoes } from './certidoes-actions';

const SEM_TABELA = { code: 'PGRST205', message: 'Could not find the table' };

/** Uma consulta terminada, com o PDF dela em Documentos. */
function jaPuxada(consulta: string, tipo: string, campos: Reg = {}) {
  const id = `doc-${consulta}`;
  mundo.documentos.push({ id, tipo, uploaded_at: '2026-12-20T12:00:00Z' });
  mundo.consultas.push({
    id: `consulta-${consulta}`,
    consulta,
    uf: 'AL',
    status: 'pronta',
    resultado: 'limpa',
    resumo: 'Nada consta.',
    detalhes: [],
    valida_ate: '2999-12-31',
    erro: null,
    documento_ids: [id],
    created_at: '2026-12-20T11:59:00Z',
    concluida_em: '2026-12-20T12:00:00Z',
    ...campos,
  });
}

const pedidas = () => vi.mocked(reservar).mock.calls[0]?.[1].consultas;
const rodarDepois = () => Promise.all(mundo.depois.map((t) => t()));

/** Recusou com esta frase e nada foi reservado nem pedido. */
async function recusa(r: ReturnType<typeof puxarCertidoes>, frase: RegExp) {
  expect(await r).toEqual({ ok: false, error: expect.stringMatching(frase) });
  expect(reservar).not.toHaveBeenCalled();
  expect(mundo.depois).toHaveLength(0);
}

beforeEach(() => {
  // Só a data: o resto do relógio segue normal.
  vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00-03:00'), toFake: ['Date'] });
  Object.assign(mundo, {
    role: 'comercial',
    etapa: 'due_diligence_fiscal',
    cartorioEm: null,
    cpf: '123.456.789-09',
    cpfDepois: null,
    soltos: [],
    nascimento: '1950-01-31',
    uf: 'AL',
    tipoPessoa: 'fisica',
    consultas: [],
    documentos: [],
    erroCertidoes: null,
    erroAoGravar: null,
    gravados: [],
    depois: [],
  });
  vi.stubEnv('DIRECTD_TOKEN', 'token-de-teste');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it('corrigiram o CPF bem no meio do clique: solta o que reservou e não pede', async () => {
  mundo.cpfDepois = '111.444.777-35';
  expect(await puxarCertidoes('op-1')).toEqual({
    ok: false,
    error: expect.stringMatching(/CPF do credor mudou/),
  });
  expect(mundo.soltos).toEqual([expect.objectContaining({ status: 'falhou', uid: null })]);
  expect(mundo.depois).toHaveLength(0);
});

describe('quem puxa e quando', () => {
  it.each(['comercial', 'gestao', 'admin'])('%s puxa na DD fiscal', async (role) => {
    mundo.role = role;
    expect(await puxarCertidoes('op-1')).toEqual({ ok: true, quantas: CONSULTAS.length });
  });

  it.each(['broker', 'juridico'])('%s não puxa', async (role) => {
    mundo.role = role;
    await recusa(puxarCertidoes('op-1'), /não está disponível/);
  });

  it.each(['aceite', 'due_diligence_juridica', 'analise_investimento', 'pagamento'])(
    'na etapa %s não puxa',
    async (etapa) => {
      mundo.etapa = etapa;
      await recusa(puxarCertidoes('op-1'), /não está disponível/);
    },
  );

  it('no cartório puxa', async () => {
    mundo.etapa = 'cartorio';
    expect((await puxarCertidoes('op-1')).ok).toBe(true);
  });

  it('sem a chave do fornecedor: diz que está desligada', async () => {
    vi.stubEnv('DIRECTD_TOKEN', '');
    await recusa(puxarCertidoes('op-1'), /desligada/);
  });

  it.each([
    ['banco ainda sem a migration 073', SEM_TABELA],
    ['a leitura falhou', { code: 'XX000', message: 'o banco piscou' }],
  ])('%s: não puxa', async (_nome, erro) => {
    mundo.erroCertidoes = erro;
    await recusa(puxarCertidoes('op-1'), /ainda não está pronta/);
  });
});

describe('o cadastro do credor', () => {
  it.each([null, '', '123.456.789-00'])('CPF %j: pede para arrumar', async (cpf) => {
    mundo.cpf = cpf;
    await recusa(puxarCertidoes('op-1'), /CPF/);
  });

  it.each([null, '2999-01-01'])('nascimento %j: pede para preencher', async (nascimento) => {
    mundo.nascimento = nascimento;
    await recusa(puxarCertidoes('op-1'), /data de nascimento/);
  });

  it('credor empresa: as certidões são à mão', async () => {
    mundo.tipoPessoa = 'juridica';
    await recusa(puxarCertidoes('op-1'), /empresa/);
  });

  it.each([undefined, '', 'XX'])('sem estado no cadastro e resposta %j: pergunta', async (uf) => {
    mundo.uf = null;
    await recusa(puxarCertidoes('op-1', { uf }), /Escolha o estado/);
    expect(mundo.gravados).toEqual([]);
  });

  it('o estado respondido na hora é usado e fica no cadastro', async () => {
    mundo.uf = null;
    expect((await puxarCertidoes('op-1', { uf: 'pe' })).ok).toBe(true);
    expect(mundo.gravados).toEqual([
      expect.objectContaining({
        tabela: 'operacao_cedente',
        operacao_id: 'op-1',
        uf: 'PE',
        atualizado_por: 'eu',
      }),
    ]);
    expect(vi.mocked(reservar).mock.calls[0][1].uf).toBe('PE');
  });

  it('o estado só vai para o cadastro depois da reserva', async () => {
    mundo.uf = null;
    vi.mocked(reservar).mockImplementationOnce(async () => {
      expect(mundo.gravados).toEqual([]);
      return { ok: false, error: 'Não deu para começar. Tente de novo.' };
    });
    expect((await puxarCertidoes('op-1', { uf: 'AC' })).ok).toBe(false);
    // A pessoa ainda pode trocar AC pelo estado certo.
    expect(mundo.gravados).toEqual([]);
  });

  it('não conseguiu gravar o estado: segue com o que já foi reservado', async () => {
    mundo.uf = null;
    mundo.erroAoGravar = { message: 'sem permissão' };
    expect(await puxarCertidoes('op-1', { uf: 'PE' })).toEqual({
      ok: true,
      quantas: CONSULTAS.length,
    });
    await rodarDepois();
    expect(vi.mocked(rodarLote).mock.calls[0][2].uf).toBe('PE');
  });

  it('a tela diz um estado e o cadastro diz outro: não pede nada', async () => {
    await recusa(puxarCertidoes('op-1', { uf: 'SP' }), /o credor mora em AL/);
    expect(mundo.gravados).toEqual([]);
  });

  it('a tela diz o mesmo estado do cadastro: puxa, sem regravar', async () => {
    expect((await puxarCertidoes('op-1', { uf: 'al' })).ok).toBe(true);
    expect(vi.mocked(reservar).mock.calls[0][1].uf).toBe('AL');
    expect(mundo.gravados).toEqual([]);
  });
});

describe('o que é pedido', () => {
  it('só as que faltam: a que está valendo e a anexada à mão ficam de fora', async () => {
    jaPuxada('trabalhista', 'certidao_trabalhista');
    mundo.documentos.push({ id: 'a-mao', tipo: 'certidao_criminal_federal', uploaded_at: '' });
    await puxarCertidoes('op-1');
    expect(pedidas()).toEqual(['federal_civel', 'tributos_federais', 'tributos_estaduais']);
  });

  it('puxar uma só pede só ela, mesmo com pendência', async () => {
    jaPuxada('trabalhista', 'certidao_trabalhista', { resultado: 'pendencia' });
    expect(await puxarCertidoes('op-1', { so: 'trabalhista' })).toEqual({ ok: true, quantas: 1 });
    expect(pedidas()).toEqual(['trabalhista']);
  });

  it('puxar uma só que ainda está valendo: não paga de novo', async () => {
    jaPuxada('trabalhista', 'certidao_trabalhista');
    await recusa(puxarCertidoes('op-1', { so: 'trabalhista' }), /ainda está valendo/);
  });

  it('a que saiu para outro estado é pedida de novo, no botão geral e sozinha', async () => {
    jaPuxada('tributos_estaduais', 'cnd_tributos_estaduais', { uf: 'AC' });
    jaPuxada('trabalhista', 'certidao_trabalhista', { uf: 'AC' }); // vale no país todo
    await puxarCertidoes('op-1');
    expect(pedidas()).toEqual([
      'federal_civel',
      'federal_criminal',
      'tributos_federais',
      'tributos_estaduais',
    ]);
    expect(await puxarCertidoes('op-1', { so: 'tributos_estaduais' })).toEqual({
      ok: true,
      quantas: 1,
    });
  });

  describe('cartório marcado para 10/01', () => {
    beforeEach(() => {
      mundo.etapa = 'cartorio';
      mundo.cartorioEm = '2999-01-10T13:00:00Z';
    });

    it('a que vale hoje e vence antes do dia: puxa de novo', async () => {
      jaPuxada('trabalhista', 'certidao_trabalhista', { valida_ate: '2999-01-09' });
      expect(await puxarCertidoes('op-1', { so: 'trabalhista' })).toEqual({ ok: true, quantas: 1 });
      expect(pedidas()).toEqual(['trabalhista']);
    });

    it('a que ainda vale no dia: não paga de novo', async () => {
      jaPuxada('trabalhista', 'certidao_trabalhista', { valida_ate: '2999-01-10' });
      await recusa(puxarCertidoes('op-1', { so: 'trabalhista' }), /ainda está valendo/);
    });

    // O órgão devolve a mesma certidão enquanto ela vale: pagar agora não muda nada.
    it('saiu ontem e vence antes do dia: manda esperar, sozinha e no botão geral', async () => {
      const ontem = '2026-12-23T12:00:00Z';
      jaPuxada('trabalhista', 'certidao_trabalhista', {
        valida_ate: '2999-01-09',
        created_at: ontem,
        concluida_em: ontem,
      });
      await recusa(
        puxarCertidoes('op-1', { so: 'trabalhista' }),
        /venceria antes do cartório\. Puxe de novo a partir de \d\d\/\d\d\/\d{4}\./,
      );
      await puxarCertidoes('op-1');
      expect(pedidas()).toEqual(CONSULTAS.filter((c) => c !== 'trabalhista'));
    });
  });

  it.each(['serasa', ''])('certidão desconhecida (%j): recusa', async (so) => {
    await recusa(puxarCertidoes('op-1', { so }), /desconhecida/);
  });

  it('todas anexadas: não falta nenhuma', async () => {
    mundo.documentos = [
      'certidao_civel_federal_1_grau',
      'certidao_civel_federal_2_grau',
      'certidao_criminal_federal',
      'certidao_trabalhista',
      'cnd_tributos_federais',
      'cnd_tributos_estaduais',
    ].map((tipo) => ({ id: tipo, tipo, uploaded_at: '' }));
    await recusa(puxarCertidoes('op-1'), /Não falta nenhuma/);
  });

  it('responde na hora e pede ao órgão depois, com os dados do credor', async () => {
    await puxarCertidoes('op-1');
    expect(rodarLote).not.toHaveBeenCalled();
    await rodarDepois();
    const { lote, userId } = vi.mocked(reservar).mock.calls[0][1];
    expect(userId).toBe('eu');
    expect(vi.mocked(rodarLote).mock.calls).toEqual([
      [servidor, lote, { cpf: '12345678909', nascimento: '1950-01-31', uf: 'AL' }],
    ]);
  });

  it('a reserva foi recusada: devolve o motivo e não pede', async () => {
    const motivo = { ok: false as const, error: 'Estas certidões já estão sendo puxadas.' };
    vi.mocked(reservar).mockResolvedValueOnce(motivo);
    expect(await puxarCertidoes('op-1')).toEqual(motivo);
    expect(mundo.depois).toHaveLength(0);
  });
});

describe('a tela aberta acompanha', () => {
  const linha = (status: string, avisado_em: string | null = null) =>
    mundo.consultas.push({ status, avisado_em });

  it('nada chegando e tudo avisado: não mexe em nada', async () => {
    linha('pronta', '2026-12-20T12:00:00Z');
    expect(await acompanharCertidoes('op-1')).toEqual({ ok: true, abertas: 0 });
    expect(mundo.depois).toHaveLength(0);
  });

  it('faltam certidões: continua a busca, sem atropelar o servidor', async () => {
    ['esperando', 'guardando', 'pronta', 'falhou'].forEach((s) => linha(s));
    expect(await acompanharCertidoes('op-1')).toEqual({ ok: true, abertas: 2 });
    await rodarDepois();
    expect(vi.mocked(recolher).mock.calls).toEqual([
      [servidor, { operacaoId: 'op-1' }, expect.anything(), 45_000],
    ]);
  });

  it('todas chegaram e o aviso não saiu: não falta nenhuma, mas o servidor fecha', async () => {
    linha('pronta');
    expect(await acompanharCertidoes('op-1')).toEqual({ ok: true, abertas: 0 });
    await rodarDepois();
    expect(recolher).toHaveBeenCalledOnce();
  });

  it('a busca falhou depois da resposta: vai para o log, sem derrubar', async () => {
    linha('esperando');
    vi.mocked(recolher).mockRejectedValueOnce(new Error('o banco piscou'));
    await acompanharCertidoes('op-1');
    await rodarDepois();
    expect(console.error).toHaveBeenCalledWith('[certidoes] acompanhar:', 'o banco piscou');
  });

  it('banco ainda sem a migration 073: responde que não sabe', async () => {
    mundo.erroCertidoes = SEM_TABELA;
    expect(await acompanharCertidoes('op-1')).toEqual({ ok: false });
    expect(mundo.depois).toHaveLength(0);
  });
});
