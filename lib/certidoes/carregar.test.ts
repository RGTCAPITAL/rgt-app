import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { certidoesDaOperacao, dadosParaPuxar, ufValida } from './carregar';

/**
 * O que é lido do banco para saber em que pé está cada certidão e se dá para
 * puxar. Supabase falso, relógio parado e dados inventados.
 */

type Resposta = { data: unknown; error?: { code: string; message: string } };

/** Cada tabela devolve sempre a mesma resposta, com qualquer filtro. */
function sbFake(tabelas: Record<string, Resposta>) {
  const from = (tabela: string) => {
    const r = { error: null, ...(tabelas[tabela] ?? { data: null }) };
    const q: Record<string, unknown> = {
      maybeSingle: async () => r,
      then: (ok: (v: unknown) => unknown) => Promise.resolve(r).then(ok),
    };
    for (const op of ['select', 'eq', 'order', 'limit', 'returns']) q[op] = () => q;
    return q;
  };
  // O tipo real é SupabaseClient; aqui só from() é exercido.
  return { from } as never;
}

const HOJE = '2026-12-24';
beforeEach(() => {
  // 22h30 em Maceió: em Londres já é dia 25.
  vi.useFakeTimers({ now: new Date('2026-12-25T01:30:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('certidoesDaOperacao', () => {
  /** Impostos do estado, limpa, puxada para AL. */
  const consulta = (valida_ate: string, dia: string) => ({
    id: 'c-1',
    consulta: 'tributos_estaduais',
    uf: 'AL',
    status: 'pronta',
    resultado: 'limpa',
    resumo: 'Nada consta.',
    detalhes: [],
    valida_ate,
    erro: null,
    documento_ids: ['pdf-1'],
    created_at: `${dia}T10:00:00Z`,
    concluida_em: `${dia}T10:03:00Z`,
    criado_por: 'u-1',
  });
  const pdf = { id: 'pdf-1', tipo: 'cnd_tributos_estaduais', uploaded_at: '2026-12-01T10:03:00Z' };
  const banco = ({
    validaAte = '2027-02-22',
    etapa = 'due_diligence_fiscal',
    cartorio = null as string | null,
    uf = 'AL' as string | null,
    puxadaEm = '2026-12-01',
  }) => ({
    certidao_consultas: { data: [consulta(validaAte, puxadaEm)] },
    documentos: { data: [pdf] },
    operacoes: { data: { etapa_atual: etapa, cartorio_em: cartorio } },
    operacao_cedente: { data: { uf } },
  });
  const certidao = async (p: Parameters<typeof banco>[0]) => {
    const r = await certidoesDaOperacao(sbFake(banco(p)), 'op-1');
    return r.ok ? r.certidoes.find((c) => c.consulta === 'tributos_estaduais') : undefined;
  };
  const estado = async (p: Parameters<typeof banco>[0]) => (await certidao(p))?.estado;

  it('fora do cartório vale o dia de hoje no Brasil', async () => {
    expect(await estado({ validaAte: HOJE })).toBe('limpa');
    expect(await estado({ validaAte: '2026-12-23' })).toBe('vencida');
  });

  describe('o papel anexado à mão', () => {
    const serasa = { id: 's-1', tipo: 'serasa', uploaded_at: '2026-12-02T10:00:00Z' };
    const lidas = (papeis: Resposta) =>
      certidoesDaOperacao(
        sbFake({ ...banco({}), documentos: { data: [serasa] }, documento_papeis: papeis }),
        'op-1',
      );

    it('o que a plataforma viu chega à tela, com a validade contada no dia de hoje', async () => {
      const papel = { documento_id: 's-1', lido: true, avisos: ['X.'], valida_ate: '2026-12-23' };
      const avisos = ['X.', 'Venceu em 23/12/2026.'];
      expect(await lidas({ data: [papel] })).toMatchObject({
        ok: true,
        papeis: { 's-1': { lido: true, avisos, validaAte: '2026-12-23' } },
        conferir: [{ chave: 'serasa', avisos }],
      });
    });

    it('sem a tabela, ou com ela fora do ar, o resto da tela continua', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const semAviso = { ok: true, papeis: {}, conferir: [{ chave: 'serasa', avisos: [] }] };
      const erro = (code: string) => ({ data: null, error: { code, message: 'x' } });
      expect(await lidas(erro('PGRST205'))).toMatchObject(semAviso);
      expect(log).not.toHaveBeenCalled();
      expect(await lidas(erro('XX000'))).toMatchObject(semAviso);
      expect(log).toHaveBeenCalledOnce();
    });
  });

  it('no cartório vale o dia marcado, no relógio daqui', async () => {
    // 22h30 do dia 10 em Maceió: em Londres já é dia 11.
    const noDia10 = { etapa: 'cartorio', cartorio: '2027-01-11T01:30:00Z' };
    expect(await estado({ ...noDia10, validaAte: '2027-01-10' })).toBe('limpa');
    expect(await estado({ ...noDia10, validaAte: '2027-01-09' })).toBe('vencida');
  });

  it('a que acabou de sair e vence antes do cartório espera; a antiga, não', async () => {
    const noDia10 = {
      etapa: 'cartorio',
      cartorio: '2027-01-11T01:30:00Z',
      validaAte: '2027-01-09',
    };
    // Aqui ainda é dia 24: a do dia 22 saiu há 2 dias, a do dia 21 há 3.
    for (const [puxadaEm, esperar] of [
      ['2026-12-22', true],
      ['2026-12-21', false],
    ] as const)
      expect(await certidao({ ...noDia10, puxadaEm })).toMatchObject({
        estado: 'vencida',
        esperar,
      });
  });

  it('data de cartório em outra etapa não conta', async () => {
    const cartorio = '2027-01-11T01:30:00Z';
    expect(await estado({ etapa: 'pagamento', cartorio, validaAte: HOJE })).toBe('limpa');
  });

  it('cartório sem data, ou com a data já passada: vale hoje', async () => {
    for (const cartorio of [null, '2026-12-10T14:00:00Z']) {
      expect(await estado({ etapa: 'cartorio', cartorio, validaAte: '2026-12-20' })).toBe(
        'vencida',
      );
      expect(await estado({ etapa: 'cartorio', cartorio, validaAte: HOJE })).toBe('limpa');
    }
  });

  it('o estado do cadastro é lido com espaço ou minúscula', async () => {
    expect(await estado({ uf: ' al ' })).toBe('limpa');
    expect(await estado({ uf: ' sp ' })).toBe('outro_estado');
  });

  it.each([null, '', 'XX', 'ALAGOAS'])(
    'estado "%s": trata como não preenchido, e a do estado fica para conferir',
    async (uf) => {
      expect(await certidao({ uf })).toMatchObject({
        estado: 'conferir',
        motivo: 'Falta no cadastro o estado do credor.',
      });
    },
  );

  it('operação sem nada: as cinco vazias', async () => {
    const r = await certidoesDaOperacao(sbFake({}), 'op-1');
    expect(r.ok && r.certidoes.map((c) => c.estado)).toEqual(Array(5).fill('vazia'));
  });

  describe('não deu para ler', () => {
    const com = (tabela: string, code: string) =>
      sbFake({ ...banco({}), [tabela]: { data: null, error: { code, message: 'erro' } } });

    it.each(['PGRST205', '42P01'])('%s: a tabela ainda não existe, sem alarme', async (code) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(await certidoesDaOperacao(com('certidao_consultas', code), 'op-1')).toEqual({
        ok: false,
        semTabela: true,
      });
      expect(log).not.toHaveBeenCalled();
    });

    it.each(['certidao_consultas', 'documentos', 'operacoes', 'operacao_cedente'])(
      'outro erro em %s: não é falta de tabela, e vai para o log',
      async (tabela) => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(await certidoesDaOperacao(com(tabela, '57014'), 'op-1')).toEqual({
          ok: false,
          semTabela: false,
        });
        expect(log).toHaveBeenCalledOnce();
      },
    );
  });
});

it('ufValida: só a sigla de um estado', () => {
  expect(['AL', ' al ', 'Sp'].map(ufValida)).toEqual(['AL', 'AL', 'SP']);
  expect(['', 'XX', 'Alagoas', null, undefined].map(ufValida)).toEqual(Array(5).fill(null));
});

describe('dadosParaPuxar', () => {
  const OP = { cedente_cpf: '529.982.247-25', cedente_data_nascimento: '1950-03-09' };
  const CEDENTE = { uf: 'AL', tipo_pessoa: 'fisica' };
  const ler = (op: Partial<typeof OP> | null = {}, cedente: object | null = {}) =>
    dadosParaPuxar(
      sbFake({
        operacoes: { data: op && { ...OP, ...op } },
        operacao_cedente: { data: cedente && { ...CEDENTE, ...cedente } },
      }),
      'op-1',
    );

  it('cadastro completo: CPF só com números e nada impede', async () => {
    expect(await ler()).toEqual({
      credor: { cpf: '52998224725', nascimento: '1950-03-09' },
      uf: 'AL',
      impede: null,
    });
  });

  it('sem o estado não impede: a tela pergunta', async () => {
    expect(await ler({}, { uf: null })).toMatchObject({ uf: null, impede: null });
    expect(await ler({}, null)).toMatchObject({ uf: null, impede: null });
  });

  it('o estado com espaço ou minúscula é lido', async () => {
    expect((await ler({}, { uf: ' al ' })).uf).toBe('AL');
  });

  it('empresa: as certidões são à mão', async () => {
    expect((await ler({}, { tipo_pessoa: 'juridica' })).impede).toMatch(/é uma empresa/);
  });

  it.each(['', '529.982.247-24', '111.111.111-11', '5299822472'])(
    'CPF "%s" está errado',
    async (cedente_cpf) => {
      expect((await ler({ cedente_cpf })).impede).toMatch(/CPF do credor está errado/);
    },
  );

  // "Hoje" no Brasil ainda é 24; nascimento tem que ser antes.
  it.each(['', '09/03/1950', '0195-03-09', '2095-03-09', HOJE])(
    'nascimento "%s": pede para preencher',
    async (cedente_data_nascimento) => {
      expect((await ler({ cedente_data_nascimento })).impede).toMatch(/data de nascimento/);
    },
  );

  it('operação que não existe não libera o pedido', async () => {
    expect((await ler(null)).impede).not.toBeNull();
  });
});
