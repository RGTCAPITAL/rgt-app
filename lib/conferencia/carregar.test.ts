import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  carregarConferencia,
  carregarItens,
  comVendas,
  conferenciaDisponivel,
  listarConferencias,
  semVendidos,
} from './carregar';

/** Cliente falso: anota cada chamada como "metodo(args)" e devolve respostas em ordem. */
type Resposta = { data?: unknown; error?: { code: string; message: string }; count?: number };

function clienteFalso(respostas: Resposta[], resumo: unknown[] = []) {
  const chamadas: string[] = [];
  const consulta = (): unknown =>
    new Proxy(
      {},
      {
        get: (_, metodo: string) => {
          if (metodo === 'then') {
            const r = { data: null, error: null, count: null, ...respostas.shift() };
            return (ok: (v: unknown) => unknown) => Promise.resolve(r).then(ok);
          }
          return (...args: unknown[]) => {
            chamadas.push(`${metodo}(${args.map((a) => JSON.stringify(a)).join(', ')})`);
            return consulta();
          };
        },
      },
    );
  const sb = {
    from: () => consulta(),
    rpc: async () => ({ data: resumo, error: null }),
  } as unknown as SupabaseClient;
  return { sb, chamadas };
}

const ID = '11111111-1111-4111-8111-111111111111';
const LINHA = {
  id: ID,
  nome: 'Lista de teste',
  status: 'pronta',
  created_at: '2026-12-28T12:00:00Z',
  concluida_em: '2026-12-28T15:00:00Z',
  autor: { nome: 'Carla Exemplo' },
};

afterEach(() => vi.restoreAllMocks());

describe('conferenciaDisponivel', () => {
  it('com a tabela: sim', async () => {
    expect(await conferenciaDisponivel(clienteFalso([{ data: [] }]).sb)).toBe(true);
  });

  it('antes da migration: não, e sem barulho no log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sb } = clienteFalso([{ error: { code: 'PGRST205', message: 'sem tabela' } }]);
    expect(await conferenciaDisponivel(sb)).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });

  it('o banco falhou: não oferece o que pode não existir, e registra', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sb } = clienteFalso([{ error: { code: '57014', message: 'demorou' } }]);
    expect(await conferenciaDisponivel(sb)).toBe(false);
    expect(log).toHaveBeenCalled();
  });
});

describe('resumo da conferência', () => {
  const resumo = [
    {
      conferencia_id: ID,
      situacao: 'livre',
      qtd: 2,
      soma: 100000.1,
      qtd_mandar: 1,
      soma_mandar: 100,
    },
    { conferencia_id: ID, situacao: 'erro', qtd: 1, soma: 0.2, qtd_mandar: 0, soma_mandar: 0 },
  ];

  it('soma as situações sem perder centavo', async () => {
    const { sb } = clienteFalso([{ data: LINHA }], resumo);
    expect(await carregarConferencia(sb, ID)).toEqual({
      id: ID,
      nome: 'Lista de teste',
      status: 'pronta',
      criadaEm: LINHA.created_at,
      concluidaEm: LINHA.concluida_em,
      criadaPor: 'Carla Exemplo',
      total: { qtd: 3, soma: 100000.3 },
      porSituacao: {
        livre: { qtd: 2, soma: 100000.1, mandar: { qtd: 1, soma: 100 } },
        erro: { qtd: 1, soma: 0.2, mandar: { qtd: 0, soma: 0 } },
      },
    });
  });

  it('endereço que não é id: nem pergunta ao banco', async () => {
    const { sb, chamadas } = clienteFalso([]);
    expect(await carregarConferencia(sb, 'nova')).toBeNull();
    expect(chamadas).toEqual([]);
  });

  it('a lista deixa de fora a que ainda está subindo', async () => {
    const { sb, chamadas } = clienteFalso([{ data: [LINHA] }], resumo);
    expect(await listarConferencias(sb)).toHaveLength(1);
    expect(chamadas).toContain('neq("status", "montando")');
    expect(chamadas).toContain('limit(30)');
  });
});

describe('carregarItens', () => {
  const buscar = async (f: Partial<Parameters<typeof carregarItens>[2]>) => {
    const { sb, chamadas } = clienteFalso([{ data: [], count: 0 }]);
    await carregarItens(sb, ID, { pagina: 1, porPagina: 50, ...f });
    return chamadas;
  };

  it('situação e andamento são colunas diferentes', async () => {
    expect(await buscar({ situacao: 'credor_vendeu' })).toContain(
      'eq("situacao", "credor_vendeu")',
    );
    expect(await buscar({ situacao: 'erro' })).toContain('eq("status", "erro")');
    expect(await buscar({ situacao: 'pendente' })).toContain('eq("status", "pendente")');
  });

  it('número com máscara procura no precatório e no processo de origem', async () => {
    expect(await buscar({ q: '9999999-01.2025' })).toContain(
      'or("numero.like.*9999999012025*,origem.like.*9999999012025*")',
    );
  });

  it('nome: vírgula, parêntese, % e _ não chegam ao filtro', async () => {
    expect(await buscar({ q: 'maria (exemplo), %_' })).toContain(
      'ilike("credor", "%maria%exemplo%")',
    );
    expect((await buscar({ q: '%_,()' })).join()).not.toMatch(/ilike|or\(/);
  });

  it('maior valor primeiro, sem valor no fim, e a ordem da planilha desempata', async () => {
    const chamadas = await buscar({ pagina: 3 });
    expect(chamadas.slice(-4, -1)).toEqual([
      'order("valor", {"ascending":false,"nullsFirst":false})',
      'order("ordem")',
      'range(100, 149)',
    ]);
  });

  it('página depois da última: vazia, com o total certo', async () => {
    const { sb } = clienteFalso([
      { error: { code: 'PGRST103', message: 'fora' } },
      { data: [], count: 30 },
    ]);
    expect(await carregarItens(sb, ID, { pagina: 9, porPagina: 20 })).toEqual({
      itens: [],
      total: 30,
    });
  });
});

describe('venda no Banco de processos', () => {
  const precatorio = '05000010120258029003';
  const outro = '05000020220258029003';
  const origem = '07000010120218020001';
  const linhas = [
    // Pelo próprio número; pela lista antiga, com dígito grudado no fim; e a que
    // tem vários precatórios, que não dá para dizer de qual é a venda.
    { id: 'a', numero_processo: precatorio },
    { id: 'b', numero_processo: origem, numero_precatorio: `${outro}/01`, qtd_rps: 1 },
    { id: 'c', numero_processo: origem, numero_precatorio: precatorio, qtd_rps: 2 },
  ];
  const venda = (numero: string, situacao: string) => ({
    numero,
    situacao,
    resumo: null,
    conferida_em: '2026-12-28T15:00:00Z',
  });
  const vendas = [venda(precatorio, 'credor_vendeu'), venda(outro, 'so_advogado')];

  it('cada linha com a venda do precatório dela', async () => {
    const r = await comVendas(clienteFalso([{ data: vendas }]).sb, linhas);
    expect(r.map((l) => ('venda_situacao' in l ? l.venda_situacao : null))).toEqual([
      'credor_vendeu',
      'so_advogado',
      null,
    ]);
  });

  it('tira só o que o credor vendeu', async () => {
    const r = await semVendidos(clienteFalso([{ data: vendas }]).sb, linhas);
    expect(r).toEqual([linhas[1], linhas[2]]);
  });

  it('sem a tabela, tudo segue como antes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sb } = clienteFalso([{ error: { code: 'PGRST205', message: 'sem tabela' } }]);
    expect(await semVendidos(sb, linhas)).toEqual(linhas);
  });
});
