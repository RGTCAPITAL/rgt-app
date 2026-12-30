import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./buscar', () => ({
  buscarContato: vi.fn(),
  contatoConfigurado: () => true,
  cpfNaJudit: vi.fn(),
  cpfNoTexto: vi.fn(),
  fonteDoContato: () => 'credilink',
  textoDoDiario: vi.fn(async () => null),
}));

import { buscarSoContato, contatoDosBons, semContatoNaFonte } from './automatico';
import { buscarContato } from './buscar';

const buscar = vi.mocked(buscarContato);
const bom = (n: string) => ({ id: `id${n}`, numero: n, credor: 'ANA SOUZA LIMA' });
const COMECO = '2026-12-18T20:00:00.000Z';

type Linha = { prospeccao_id: string; fonte: string; erro: string | null; created_at: string };
/** Banco de mentira que respeita o filtro da fonte. */
function banco(linhas: Linha[], erro: string | null = null) {
  let fonte = '';
  const c = {
    select: () => c,
    eq: (_: string, v: string) => ((fonte = v), c),
    in: () => c,
    gte: () => c,
    order: () => c,
    returns: async () =>
      erro
        ? { data: null, error: { message: erro } }
        : { data: linhas.filter((l) => l.fonte === fonte), error: null },
  };
  return { from: () => c } as never;
}

describe('semContatoNaFonte', () => {
  it('quem só foi buscado na outra fonte volta pra lista', async () => {
    const sb = banco([
      { prospeccao_id: 'id1', fonte: 'directdata', erro: null, created_at: COMECO },
      { prospeccao_id: 'id2', fonte: 'credilink', erro: null, created_at: COMECO },
    ]);
    expect(await semContatoNaFonte(sb, [bom('1'), bom('2')], null)).toEqual([bom('1')]);
  });

  it('falha antiga tenta de novo; falha desta sessão não', async () => {
    const sb = banco([
      {
        prospeccao_id: 'id1',
        fonte: 'credilink',
        erro: 'sem_cpf',
        created_at: '2026-12-18T19:00:00+00:00',
      },
      {
        prospeccao_id: 'id2',
        fonte: 'credilink',
        erro: 'sem_cpf',
        created_at: '2026-12-18T20:01:00+00:00',
      },
    ]);
    expect(await semContatoNaFonte(sb, [bom('1'), bom('2')], COMECO)).toEqual([bom('1')]);
  });

  it('sem conseguir ler as buscas, não segue', async () => {
    await expect(semContatoNaFonte(banco([], 'fora'), [bom('1')], null)).rejects.toThrow('fora');
  });
});

describe('contatoDosBons', () => {
  /** O mesmo processo em duas linhas do Banco; `lidos` diz o credor que a IA achou em cada uma. */
  const duasLinhas = (nomes: Record<string, string>, lidos: Record<string, string>) => {
    const tabela = (nome: string) => {
      let id = '';
      const c: Record<string, unknown> = {};
      for (const m of ['select', 'not', 'is', 'gte', 'order']) c[m] = () => c;
      c.eq = (campo: string, v: string) => ((id = campo === 'prospeccao_id' ? v : id), c);
      const linhas = Object.entries(nomes).map(([i, cedente_nome_provavel]) => ({
        id: i,
        numero_processo: '1',
        cedente_nome_provavel,
      }));
      c.limit = () => c;
      c.returns = async () => ({ data: linhas, error: null });
      c.maybeSingle = async () =>
        nome === 'processo_triagens'
          ? { data: lidos[id] ? { credor: lidos[id] } : null, error: null }
          : { data: linhas[0], error: null };
      c.then = (r: (v: unknown) => void) => r({ count: 0, data: [], error: null });
      return c;
    };
    return { from: tabela } as never;
  };
  beforeEach(() => buscar.mockReset());

  it('busca o credor da linha que foi lida, não o da mais nova', async () => {
    buscar.mockResolvedValue({ ok: true } as never);
    const sb = duasLinhas(
      { nova: 'RUI SALES MOTA', lida: 'MARTA DE SOUZA LIMA' },
      { lida: 'Marta de Souza Lima' },
    );
    await contatoDosBons(sb, ['1']);
    expect(buscar).toHaveBeenCalledTimes(1);
    expect(buscar.mock.calls[0][1]).toMatchObject({
      prospeccaoId: 'lida',
      nome: 'MARTA DE SOUZA LIMA',
    });
  });

  it('nenhuma linha tem leitura para comparar: não gasta', async () => {
    const r = await contatoDosBons(duasLinhas({ nova: 'RUI SALES MOTA' }, {}), ['1']);
    expect(buscar).not.toHaveBeenCalled();
    expect(r[0].motivo).toMatch(/conferir o nome/);
  });
});

describe('buscarSoContato', () => {
  const achou = { ok: true, buscaPor: 'cpf', cpfOrigem: 'diario', encontrado: true } as never;
  /** A última leitura do processo, com o credor que a IA achou. */
  const leitura = (credor: string | null, erro: string | null = null) => {
    const c = {
      select: () => c,
      eq: () => c,
      not: () => c,
      order: () => c,
      limit: () => c,
      maybeSingle: async () =>
        erro ? { data: null, error: { message: erro } } : { data: { credor }, error: null },
    };
    return { from: () => c } as never;
  };
  const sb = leitura('Ana Souza Lima');
  beforeEach(() => buscar.mockReset());

  it('a leitura achou outro credor: não gasta busca, e diz por quê', async () => {
    const r = await buscarSoContato(leitura('Rui Sales Mota'), [bom('1')], {
      pagarJudit: true,
      acabouOTempo: () => false,
    });
    expect(buscar).not.toHaveBeenCalled();
    expect(r.contatos[0]).toMatchObject({ encontrado: false, erro: null });
    expect(r.contatos[0].motivo).toMatch(/não é o credor que a leitura achou/);
  });

  it('sem conseguir comparar o nome, também não gasta', async () => {
    const r = await buscarSoContato(leitura(null, 'fora'), [bom('1')], {
      pagarJudit: true,
      acabouOTempo: () => false,
    });
    expect(buscar).not.toHaveBeenCalled();
    expect(r.contatos[0].motivo).toMatch(/conferir o nome/);
  });

  it('busca todos e repassa se pode pagar a Judit', async () => {
    buscar.mockResolvedValue(achou);
    const r = await buscarSoContato(sb, [bom('1'), bom('2')], {
      pagarJudit: false,
      acabouOTempo: () => false,
    });
    expect(r.parou).toBe('acabou');
    expect(r.contatos.map((c) => c.numero)).toEqual(['1', '2']);
    expect(buscar.mock.calls[0][1]).toMatchObject({ prospeccaoId: 'id1', pagarJudit: false });
  });

  it('para depois de três falhas seguidas', async () => {
    buscar.mockResolvedValue({ ok: false, erro: 'sem saldo' });
    const r = await buscarSoContato(sb, ['1', '2', '3', '4', '5'].map(bom), {
      pagarJudit: true,
      acabouOTempo: () => false,
    });
    expect(r.parou).toBe('erros');
    expect(buscar).toHaveBeenCalledTimes(3);
  });

  it('Judit sem saldo: para na primeira', async () => {
    buscar.mockResolvedValue({ ok: false, erro: 'sem CPF', semSaldo: true });
    const r = await buscarSoContato(sb, ['1', '2', '3'].map(bom), {
      pagarJudit: true,
      acabouOTempo: () => false,
    });
    expect(r.parou).toBe('sem_saldo');
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  it('acabou o tempo: não começa outra', async () => {
    const r = await buscarSoContato(sb, [bom('1')], { pagarJudit: true, acabouOTempo: () => true });
    expect(r).toEqual({ contatos: [], parou: 'tempo' });
    expect(buscar).not.toHaveBeenCalled();
  });
});
