import { describe, expect, it } from 'vitest';
import { montarFila, proximoDepois, restantes, type CredorHoje } from './fila-hoje';

const HOJE = '2026-12-16';

function credor(p: Partial<CredorHoje> & { id: string }): CredorHoje {
  return {
    nome: `Credor ${p.id}`,
    status: 'novo',
    status_desde: '2026-12-16T17:00:00Z',
    telefone: '82999990000',
    valor_processo: null,
    valor_proposta_indicativa: null,
    distribuido_para: HOJE,
    retornos: [],
    etapaHojeEm: null,
    ...p,
  };
}

const ids = (xs: { credor: { id: string } }[]) => xs.map((x) => x.credor.id);

describe('montarFila', () => {
  it('novos: com telefone primeiro, maior valor primeiro, sem valor depois', () => {
    const f = montarFila(
      [
        credor({ id: 'sem-fone', telefone: null, valor_processo: 900000 }),
        credor({ id: 'pequeno', valor_processo: 1000.5 }),
        credor({ id: 'sem-valor' }),
        credor({ id: 'grande', valor_processo: 247119.02 }),
        credor({ id: 'proposta', valor_processo: 10, valor_proposta_indicativa: 5000 }),
      ],
      HOJE,
    );
    expect(ids(f.novos)).toEqual(['grande', 'proposta', 'pequeno', 'sem-valor', 'sem-fone']);
    expect(f.novos[0]!.motivo).toMatch(/maior valor/);
    expect(f.novos.at(-1)!.selo).toBe('sem telefone');
    expect(f.novos.at(-1)!.seloAlerta).toBe(true);
  });

  it('pasta de estagiário real: 16 novos sem valor, todos entram, ordem pelo nome', () => {
    const lista = Array.from({ length: 16 }, (_, i) =>
      credor({ id: String(i).padStart(2, '0'), nome: `Pessoa ${String(16 - i).padStart(2, '0')}` }),
    );
    const f = montarFila(lista, HOJE);
    expect(f.total).toBe(16);
    expect(f.novos).toHaveLength(16);
    expect(f.novos[0]!.credor.nome).toBe('Pessoa 01');
    expect(f.novos[0]!.motivo).toMatch(/sem valor/);
  });

  it('pasta vazia', () => {
    const f = montarFila([], HOJE);
    expect(f.total).toBe(0);
    expect(f.pendentes).toEqual([]);
  });

  it('distribuído pra amanhã não entra; de ontem entra', () => {
    const f = montarFila(
      [
        credor({ id: 'amanha', distribuido_para: '2026-12-17' }),
        credor({ id: 'ontem', distribuido_para: '2026-12-15' }),
      ],
      HOJE,
    );
    expect(ids(f.novos)).toEqual(['ontem']);
    expect(f.novos[0]!.motivo).toMatch(/desde 15\/12/);
  });

  it('retorno combinado pra hoje ou atrasado vai pro Agora, o mais antigo primeiro', () => {
    const ret = (prazo: string, criado_por_id: string | null = 'u1') => ({
      id: `t-${prazo}`,
      titulo: 'Retornar ligação',
      prazo,
      criado_por_id,
      created_at: '2026-12-10T12:00:00Z',
    });
    const f = montarFila(
      [
        credor({ id: 'hoje', status: 'em_contato', retornos: [ret(HOJE)] }),
        credor({ id: 'atrasado', status: 'em_contato', retornos: [ret('2026-12-14')] }),
        // Tarefa de regra (sem autor) não é retorno combinado.
        credor({
          id: 'regra',
          status: 'em_contato',
          status_desde: '2026-12-15T12:00:00Z',
          retornos: [ret(HOJE, null)],
        }),
        credor({
          id: 'futuro',
          status: 'em_contato',
          status_desde: '2026-12-01T12:00:00Z',
          retornos: [ret('2026-12-20')],
        }),
      ],
      HOJE,
    );
    expect(ids(f.agora)).toEqual(['atrasado', 'hoje']);
    expect(f.agora[0]!.selo).toBe('atrasado desde 14/12');
    // Parado há 1 dia e retorno futuro: nenhum dos dois é trabalho de hoje.
    expect(f.retomar).toEqual([]);
  });

  it('retomar: parados há 3 dias ou mais, o mais parado primeiro', () => {
    const f = montarFila(
      [
        credor({ id: 'recente', status: 'em_contato', status_desde: '2026-12-15T12:00:00Z' }),
        credor({ id: 'quatro', status: 'proposta_enviada', status_desde: '2026-12-12T12:00:00Z' }),
        credor({ id: 'nove', status: 'em_contato', status_desde: '2026-12-07T12:00:00Z' }),
      ],
      HOJE,
    );
    expect(ids(f.retomar)).toEqual(['nove', 'quatro']);
    expect(f.retomar[0]!.selo).toBe('parado 9 dias');
    expect(f.retomar[1]!.selo).toBe('lembrar proposta');
  });

  it('feitos hoje: mudou de etapa ou marcou retorno hoje; ganho/perdido antigos somem', () => {
    const f = montarFila(
      [
        credor({ id: 'mandou', status: 'em_contato', etapaHojeEm: '2026-12-16T17:12:00Z' }),
        credor({ id: 'perdeu', status: 'perdido', etapaHojeEm: '2026-12-16T17:20:00Z' }),
        credor({
          id: 'nao-atende',
          retornos: [
            {
              id: 't',
              titulo: 'Tentar de novo',
              prazo: '2026-12-17',
              criado_por_id: 'u1',
              created_at: '2026-12-16T17:30:00Z',
            },
          ],
        }),
        credor({ id: 'perdido-velho', status: 'perdido', status_desde: '2026-11-01T12:00:00Z' }),
        credor({ id: 'novo' }),
      ],
      HOJE,
    );
    expect(ids(f.feitos)).toEqual(['perdeu', 'mandou', 'nao-atende']);
    expect(ids(f.pendentes)).toEqual(['novo']);
    expect(f.total).toBe(4);
    expect(restantes(f)).toBe(1);
  });

  it('retorno marcado ontem à noite (UTC já hoje) não conta como feito hoje', () => {
    const f = montarFila(
      [
        credor({
          id: 'x',
          retornos: [
            {
              id: 't',
              titulo: 'Ligar',
              prazo: '2026-12-18',
              criado_por_id: 'u1',
              created_at: '2026-12-16T01:00:00Z',
            },
          ],
        }),
      ],
      HOJE,
    );
    expect(f.feitos).toEqual([]);
  });
});

describe('proximoDepois', () => {
  const p = ['a', 'b', 'c'].map((id) => ({ credor: { id } }));
  it('vai pro seguinte, volta pro primeiro no fim', () => {
    expect(proximoDepois(p, 'a')).toBe('b');
    expect(proximoDepois(p, 'c')).toBe('a');
    expect(proximoDepois(p, 'zzz')).toBe('a');
    expect(proximoDepois([{ credor: { id: 'a' } }], 'a')).toBeNull();
  });
});
