import { describe, expect, it } from 'vitest';
import { montarFila, proximoDepois, restantes, type CredorHoje } from './fila-hoje';
import { TITULO_REGISTRO, type EtapaRegistrada, type TarefaRegistrada } from './registro-hoje';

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
    etapasHoje: [],
    tarefas: [],
    operacao: null,
    ...p,
  };
}

const etapa = (de: string, para: string, created_at: string): EtapaRegistrada => ({
  de,
  para,
  autor_id: 'u1',
  created_at,
});

const tarefa = (p: Partial<TarefaRegistrada> & { created_at: string }): TarefaRegistrada => ({
  id: 't',
  titulo: TITULO_REGISTRO.nao_atende,
  prazo: '2026-12-17',
  status: 'pendente',
  criado_por_id: 'u1',
  updated_at: p.created_at,
  concluida_em: null,
  concluida_por_id: null,
  ...p,
});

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

  it('trabalhados hoje: diz o que foi feito, o último em cima; ganho/perdido antigos somem', () => {
    const f = montarFila(
      [
        credor({
          id: 'mandou',
          status: 'em_contato',
          status_desde: '2026-12-16T17:12:00Z',
          etapasHoje: [etapa('novo', 'em_contato', '2026-12-16T17:12:00Z')],
          tarefas: [tarefa({ titulo: TITULO_REGISTRO.mandei, created_at: '2026-12-16T17:12:01Z' })],
        }),
        credor({
          id: 'perdeu',
          status: 'perdido',
          status_desde: '2026-12-16T17:20:00Z',
          etapasHoje: [etapa('novo', 'perdido', '2026-12-16T17:20:00Z')],
        }),
        credor({
          id: 'nao-atende',
          tarefas: [tarefa({ created_at: '2026-12-16T17:30:00Z' })],
        }),
        credor({ id: 'perdido-velho', status: 'perdido', status_desde: '2026-11-01T12:00:00Z' }),
        credor({ id: 'novo' }),
      ],
      HOJE,
    );
    expect(ids(f.feitos)).toEqual(['nao-atende', 'perdeu', 'mandou']);
    expect(f.feitos.map((x) => x.feito!.texto)).toEqual([
      'Não atendeu',
      'Foi para Perdido',
      'Mensagem enviada',
    ]);
    expect(ids(f.pendentes)).toEqual(['novo']);
    expect(f.total).toBe(4);
    expect(restantes(f)).toBe(1);
  });

  it('voltou pra Novo no CRM: volta pros Novos, mesmo com retorno marcado antes (achado 5)', () => {
    const f = montarFila(
      [
        credor({
          id: 'voltou',
          status: 'novo',
          status_desde: '2026-12-16T18:21:00Z',
          etapasHoje: [
            etapa('novo', 'em_contato', '2026-12-16T18:19:00Z'),
            etapa('em_contato', 'novo', '2026-12-16T18:21:00Z'),
          ],
          tarefas: [tarefa({ created_at: '2026-12-16T18:20:00Z' })],
        }),
      ],
      HOJE,
    );
    expect(ids(f.novos)).toEqual(['voltou']);
    expect(f.feitos).toEqual([]);
  });

  it('operação esperando a pessoa aparece à parte e não entra na conta do dia', () => {
    const op = (id: string, espera: boolean): CredorHoje =>
      credor({
        id,
        status: 'ganho',
        status_desde: '2026-12-10T12:00:00Z',
        operacao: {
          id: `op-${id}`,
          etapa: 'due_diligence_juridica',
          precoAceito: true,
          espera: espera ? { titulo: 'Responder o jurídico', detalhe: 'Falta a folha.' } : null,
        },
      });
    const f = montarFila([op('minha', true), op('com-advogado', false), credor({ id: 'n' })], HOJE);
    expect(ids(f.operacoes)).toEqual(['minha']);
    expect(f.operacoes[0]!.motivo).toBe('Falta a folha.');
    expect(ids(f.pendentes)).toEqual(['n']);
    expect(f.total).toBe(1);
  });

  it('retorno marcado hoje para hoje é o que falta, não trabalho feito', () => {
    const retorno = {
      id: 'r',
      titulo: 'Ligar às 17h',
      prazo: HOJE,
      criado_por_id: 'u1',
      created_at: '2026-12-16T18:00:00Z',
    };
    const marcado = tarefa({ ...retorno });
    const f = montarFila(
      [
        credor({ id: 'novo', retornos: [retorno], tarefas: [marcado] }),
        // Respondeu e pediu para ligar mais tarde, no mesmo dia.
        credor({
          id: 'respondeu',
          status: 'em_contato',
          retornos: [retorno],
          tarefas: [
            tarefa({
              titulo: TITULO_REGISTRO.respondeu,
              prazo: null,
              status: 'concluida',
              created_at: '2026-12-16T17:00:00Z',
            }),
            marcado,
          ],
        }),
      ],
      HOJE,
    );
    expect(ids(f.agora).sort()).toEqual(['novo', 'respondeu']);
    expect(f.feitos).toEqual([]);
  });

  it('retomar conta do último registro, não só da etapa', () => {
    const conversa = (id: string, respondeuEm: string | null): CredorHoje =>
      credor({
        id,
        status: 'em_contato',
        status_desde: '2026-12-08T12:00:00Z',
        tarefas: respondeuEm
          ? [
              tarefa({
                titulo: TITULO_REGISTRO.respondeu,
                prazo: null,
                status: 'concluida',
                created_at: respondeuEm,
              }),
            ]
          : [],
      });
    const f = montarFila(
      [
        conversa('sem-registro', null),
        conversa('ontem', '2026-12-15T17:00:00Z'),
        conversa('ha-4', '2026-12-12T17:00:00Z'),
      ],
      HOJE,
    );
    expect(f.retomar.map((i) => [i.credor.id, i.selo])).toEqual([
      ['sem-registro', 'parado 8 dias'],
      ['ha-4', 'parado 4 dias'],
    ]);
  });

  it('retorno marcado ontem à noite (UTC já hoje) não conta como feito hoje', () => {
    const f = montarFila(
      [
        credor({
          id: 'x',
          tarefas: [tarefa({ titulo: 'Ligar', created_at: '2026-12-16T01:00:00Z' })],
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
