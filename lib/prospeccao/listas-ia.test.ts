import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import { telefoneParaLigar, type BuscaGravada } from '@/lib/contato/telefone-para-ligar';
import {
  cabeNoValor,
  contarListas,
  lerListasIA,
  ordenarItens,
  separarListas,
  type ItemIA,
  type LeituraDoBanco,
} from './listas-ia';

const NUM = '00000000120268020001';

function leitura(
  id: string,
  mudar: Partial<Omit<LeituraDoBanco, 'processo'>> & {
    processo?: Partial<LeituraDoBanco['processo']>;
  } = {},
): LeituraDoBanco {
  return {
    prospeccao_id: id,
    decisao: 'BOM',
    created_at: '2026-12-18T10:00:00Z',
    confianca: 'alta',
    esfera: 'federal',
    devedor: 'União Federal',
    valor: '0',
    credor: 'Fulano de Tal',
    ...mudar,
    processo: {
      numero_processo: id,
      status: 'enriquecido',
      cedente_nome_provavel: 'FULANO DE TAL',
      red_flags: [],
      valor_face: null,
      ...mudar.processo,
    },
  };
}

function busca(mudar: Record<string, unknown> = {}, resultado: Record<string, unknown> = {}) {
  return {
    busca_por: 'cpf',
    encontrado: true,
    resultado: {
      obito: 'nao',
      telefones: [
        { numero: '82333300000', doCredor: false, whatsapp: true },
        { numero: '82999990001', doCredor: true, whatsapp: true },
      ],
      ...resultado,
    },
    ...mudar,
  } as unknown as BuscaGravada;
}

const separar = (
  leituras: LeituraDoBanco[],
  buscas: Record<string, BuscaGravada> = {},
  jaNoCrm: string[] = [],
) => separarListas(leituras, new Map(Object.entries(buscas)), new Set(jaNoCrm));

describe('telefoneParaLigar', () => {
  it('o primeiro número do próprio credor, não o de parente', () => {
    expect(telefoneParaLigar(busca()).telefone?.numero).toBe('82999990001');
  });
  it('sem telefone confiável, diz por quê', () => {
    const falta = (b?: BuscaGravada) => telefoneParaLigar(b).falta;
    expect(falta()).toMatch(/Ainda não buscamos/);
    expect(falta(busca({ encontrado: false, resultado: null }))).toMatch(/não encontrado/);
    expect(falta(busca({ busca_por: 'nome' }))).toMatch(/só pelo nome/);
    expect(falta(busca({}, { obito: 'sim' }))).toMatch(/falecido/);
    expect(falta(busca({}, { telefones: [{ numero: '1', doCredor: false }] }))).toMatch(/parente/);
  });
});

describe('separarListas', () => {
  it('"Vale ligar" com telefone fica pronto; sem telefone, separado', () => {
    const itens = separar([leitura('a'), leitura('b')], { a: busca() });
    expect(itens.map((i) => [i.id, i.visao])).toEqual([
      ['a', 'prontos'],
      ['b', 'sem-telefone'],
    ]);
    expect(itens[0]).toMatchObject({
      telefone: '82999990001',
      whatsapp: true,
      faltaTelefone: null,
    });
    expect(itens[1].faltaTelefone).toMatch(/Ainda não buscamos/);
  });

  it('"vale ligar" antigo com outro credor (ou nenhum) na leitura: vai pra "Com dúvida"', () => {
    const itens = separar(
      [leitura('a', { credor: 'Marta de Souza Lima' }), leitura('b', { credor: null })],
      { a: busca(), b: busca() },
    );
    expect(itens.map((i) => i.visao)).toEqual(['ia-conferir', 'ia-conferir']);
    expect(itens[0].trava).toMatch(/Marta de Souza Lima/);
  });

  it('as outras decisões vão pra consulta, mesmo com telefone', () => {
    const itens = separar(
      [
        leitura('a', { decisao: 'CONFERIR' }),
        leitura('b', { decisao: 'ACOMPANHAR' }),
        leitura('c', { decisao: 'DESCARTAR' }),
      ],
      { a: busca(), b: busca(), c: busca() },
    );
    expect(itens.map((i) => i.visao)).toEqual(['ia-conferir', 'acompanhar', 'nao-serve']);
    expect(contarListas(itens)).toEqual({
      prontos: 0,
      'sem-telefone': 0,
      'ia-conferir': 1,
      acompanhar: 1,
      'nao-serve': 1,
    });
  });

  it('Correios e CASAL não são compra: saem do "Vale ligar" mesmo já aprovados', () => {
    const correios = 'Empresa Brasileira de Correios e Telégrafos (ECT), empresa pública federal';
    const itens = separar(
      [
        leitura('a', { devedor: correios }),
        leitura('b', { devedor: correios, decisao: 'CONFERIR' }),
        leitura('c', { devedor: 'Companhia de Saneamento de Alagoas', esfera: 'estadual' }),
        leitura('d'),
      ],
      { a: busca(), c: busca(), d: busca() },
    );
    expect(itens.map((i) => i.visao)).toEqual(['nao-serve', 'nao-serve', 'nao-serve', 'prontos']);
    expect(itens[0].trava).toBe('Dívida dos Correios: hoje a RGT não compra.');
    expect(itens[2].trava).toBe('Dívida da CASAL: a RGT não compra.');
  });

  it('vale a última leitura, venha na ordem que vier', () => {
    const velha = leitura('a', { created_at: '2026-12-17T10:00:00Z' });
    const nova = leitura('a', { decisao: 'DESCARTAR' });
    for (const ordem of [
      [velha, nova],
      [nova, velha],
    ])
      expect(separar(ordem, { a: busca() }).map((i) => i.visao)).toEqual(['nao-serve']);
  });

  it('o mesmo processo em duas linhas do Banco entra uma vez só', () => {
    const a = leitura('a', { processo: { numero_processo: NUM } });
    const b = leitura('b', {
      created_at: '2026-12-18T12:00:00Z',
      processo: { numero_processo: '0000000-01.2026.8.02.0001' },
    });
    expect(separar([a, b], { a: busca(), b: busca() }).map((i) => i.id)).toEqual(['b']);
  });

  it('quem já foi distribuído ou descartado sai, também pela outra linha', () => {
    expect(separar([leitura('a', { processo: { status: 'lead_criado' } })])).toEqual([]);
    expect(separar([leitura('a', { processo: { status: 'descartado' } })])).toEqual([]);
    const a = leitura('a', { processo: { numero_processo: NUM } });
    expect(separar([a], { a: busca() }, [NUM])).toEqual([]);
  });

  it('outro estado e município não ocupam o jurídico, diga a IA o que disser', () => {
    const outro = { esfera: 'estadual', devedor: 'Estado do Rio Grande do Sul' };
    const itens = separar([
      leitura('a', { decisao: 'CONFERIR', ...outro }),
      leitura('b', { decisao: 'ACOMPANHAR', ...outro }),
      leitura('c', { decisao: 'BOM', esfera: 'municipal', devedor: 'Município de Teste' }),
      leitura('d', { decisao: 'CONFERIR', esfera: 'estadual', devedor: 'Estado de Alagoas' }),
    ]);
    expect(itens.map((i) => i.visao)).toEqual([
      'nao-serve',
      'nao-serve',
      'nao-serve',
      'ia-conferir',
    ]);
  });

  it('bom com alerta grave, sem nome ou de outro estado não fica pronto', () => {
    const itens = separar(
      [
        leitura('a', { processo: { red_flags: ['1a'] } }),
        leitura('b', { processo: { cedente_nome_provavel: '  ' } }),
        leitura('c', { esfera: 'estadual', devedor: 'Estado da Bahia' }),
        leitura('d', { esfera: 'estadual', devedor: 'Estado de Alagoas' }),
      ],
      { a: busca(), b: busca(), c: busca(), d: busca() },
    );
    expect(itens.map((i) => i.visao)).toEqual([
      'ia-conferir',
      'ia-conferir',
      'nao-serve',
      'prontos',
    ]);
    expect(itens.slice(0, 3).every((i) => i.trava)).toBe(true);
    expect(itens[3].trava).toBeNull();
  });

  it('valor: o do cadastro; sem ele, o citado no texto; zero não é valor', () => {
    const [a, b, c] = separar([
      leitura('a', { valor: '90000', processo: { valor_face: 120000 } }),
      leitura('b', { valor: '90000.5' }),
      leitura('c'),
    ]);
    expect([a.valor, a.valorDoTexto]).toEqual([120000, false]);
    expect([b.valor, b.valorDoTexto]).toEqual([90000.5, true]);
    expect([c.valor, c.valorDoTexto]).toEqual([null, false]);
  });
});

const item = (id: string, m: Partial<ItemIA> = {}): ItemIA => ({
  id,
  visao: 'prontos',
  telefone: '82999990001',
  whatsapp: false,
  faltaTelefone: null,
  valor: null,
  valorDoTexto: false,
  trava: null,
  confianca: 'media',
  lidoEm: '2026-12-18T10:00:00Z',
  ...m,
});

describe('ordem e filtro de valor', () => {
  it('maior valor primeiro; sem valor, confiança, WhatsApp e mais novo', () => {
    const itens = [
      item('velho', { lidoEm: '2026-12-17T10:00:00Z' }),
      item('novo'),
      item('zap', { whatsapp: true }),
      item('alta', { confianca: 'alta' }),
      item('100', { valor: 100_000 }),
      item('300', { valor: 300_000 }),
    ];
    const ids = (o: Parameters<typeof ordenarItens>[1]) => ordenarItens(itens, o).map((i) => i.id);
    expect(ids('melhores')).toEqual(['300', '100', 'alta', 'zap', 'novo', 'velho']);
    expect(ids('recentes').at(-1)).toBe('velho');
  });

  it('filtra pelo valor que a tela mostra', () => {
    const f = { faixa: [] as string[], vmin: null, vmax: null };
    expect(cabeNoValor({ valor: null }, f)).toBe(true);
    expect(cabeNoValor({ valor: null }, { ...f, faixa: ['sem'] })).toBe(true);
    expect(cabeNoValor({ valor: 100_000 }, { ...f, faixa: ['ate100'] })).toBe(false);
    expect(cabeNoValor({ valor: 100_000 }, { ...f, faixa: ['ate100', '100-250'] })).toBe(true);
    expect(cabeNoValor({ valor: null }, { ...f, vmin: 1 })).toBe(false);
    expect(cabeNoValor({ valor: 50 }, { ...f, vmax: 49 })).toBe(false);
  });
});

describe('lerListasIA', () => {
  /** Consulta falsa: qualquer encadeamento devolve a resposta da tabela. */
  const banco = (porTabela: Record<string, { data: unknown; error: unknown }>) =>
    ({
      from: (t: string) => {
        const q: unknown = new Proxy(() => {}, {
          get: (_, k) => (k === 'then' ? (ok: (v: unknown) => void) => ok(porTabela[t]) : () => q),
        });
        return q;
      },
    }) as unknown as SupabaseClient;

  it('a busca mais nova que deu certo é a que vale', async () => {
    const itens = await lerListasIA(
      banco({
        processo_triagens: { data: [leitura('a')], error: null },
        contato_buscas: {
          data: [
            { prospeccao_id: 'a', ...busca() },
            { prospeccao_id: 'a', ...busca({ encontrado: false, resultado: null }) },
          ],
          error: null,
        },
        prospeccao_precatorios: { data: [], error: null },
      }),
    );
    expect(itens[0].visao).toBe('prontos');
  });

  it('erro do banco sobe, não vira lista vazia', async () => {
    await expect(
      lerListasIA(banco({ processo_triagens: { data: null, error: { message: 'caiu' } } })),
    ).rejects.toThrow(/caiu/);
  });
});
