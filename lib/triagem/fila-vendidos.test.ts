import type { SupabaseClient } from '@supabase/supabase-js';
import { expect, it } from 'vitest';
import { candidatos, todosValeLigar, type Candidato } from './fila-leitura';

/**
 * O que o credor já vendeu não gasta leitura nem telefone, nem quando já tinha
 * sido lido antes da conferência. Banco de mentira: cada tabela devolve o que tem.
 */
const AGORA = Date.parse('2026-12-28T12:00:00Z');
const VENDIDO = '05000010120258029003';
const LIVRE = '05000020220258029003';

function banco(decisao: string, extra: Record<string, unknown> = {}) {
  const processo = (id: string, numero_processo: string) => ({
    id,
    numero_processo,
    numero_precatorio: null,
    qtd_rps: 1,
    red_flags: [],
    esfera: 'Estadual',
    tribunal: 'TJAL',
    ente_devedor_nome: 'Estado de Alagoas',
    cedente_nome_provavel: 'Maria Exemplo',
    nota: 50,
  });
  const leitura = (prospeccao_id: string) => ({
    id: `t-${prospeccao_id}`,
    prospeccao_id,
    decisao,
    erro: null,
    modelo: 'ia',
    custo_usd: 0,
    criado_por: null,
    esfera: 'estadual',
    devedor: 'Estado de Alagoas',
    created_at: '2026-12-01T12:00:00Z',
    ...extra,
  });
  const tabelas: Record<string, unknown[]> = {
    processo_triagens: [leitura('vendido'), leitura('livre')],
    prospeccao_precatorios: [processo('vendido', VENDIDO), processo('livre', LIVRE)],
    precatorio_vendas: [{ numero: VENDIDO, situacao: 'credor_vendeu', resumo: null }],
  };
  const from = (tabela: string) => {
    const resposta = { data: tabelas[tabela] ?? [], error: null };
    const q: unknown = new Proxy(
      {},
      {
        get: (_, m) =>
          m === 'then'
            ? (r: (v: unknown) => unknown) => Promise.resolve(resposta).then(r)
            : () => q,
      },
    );
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

async function daFila(sb: SupabaseClient, o: Parameters<typeof candidatos>[2]) {
  const achados: Candidato[] = [];
  for await (const c of candidatos(sb, AGORA, o)) achados.push(c);
  return achados.map((c) => [c.passada, c.id]);
}

it('esperava o tribunal: o vendido não paga consulta nem releitura', async () => {
  const sb = banco('CONFERIR', { quem_resolve: 'dados_do_tribunal' });
  expect(await daFila(sb, { vagasTribunal: { n: 3 } })).toEqual([['tribunal', 'livre']]);
});

it('acompanhar: a venda é publicação nova, e mesmo assim o vendido não é relido', async () => {
  const sb = banco('ACOMPANHAR');
  expect(await daFila(sb, { publicacaoNova: async () => true })).toEqual([['acompanhar', 'livre']]);
});

it('a busca de telefone pula o vendido', async () => {
  const sb = banco('BOM', { credor: 'Maria Exemplo' });
  expect((await todosValeLigar(sb)).map((p) => p.id)).toEqual(['livre']);
});

it('dívida dos Correios já lida: não paga telefone, consulta ao tribunal nem releitura', async () => {
  const devedor = 'Empresa Brasileira de Correios e Telégrafos (ECT)';
  const bons = banco('BOM', { credor: 'Maria Exemplo', devedor });
  expect(await todosValeLigar(bons)).toEqual([]);
  const conferir = banco('CONFERIR', { quem_resolve: 'dados_do_tribunal', devedor });
  expect(await daFila(conferir, { vagasTribunal: { n: 3 } })).toEqual([]);
  const acompanhar = banco('ACOMPANHAR', { devedor });
  expect(await daFila(acompanhar, { publicacaoNova: async () => true })).toEqual([]);
});

it('nome do Banco diferente do que a IA leu: fica fora da busca de telefone', async () => {
  const ids = async (credor: string) =>
    (await todosValeLigar(banco('BOM', { credor }))).map((p) => p.id);
  expect(await ids('Maria Exemplo')).toEqual(['livre']);
  expect(await ids('Rui Sales Mota')).toEqual([]);
  expect(await ids('')).toEqual([]);
});
