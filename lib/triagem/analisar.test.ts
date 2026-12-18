import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DecisaoIA } from './schema';

// A IA e o Diário são dublês: nada aqui gasta nem sai da máquina.
const criar = vi.fn();
vi.mock('@/lib/ia/client', () => ({ getCliente: () => ({ messages: { create: criar } }) }));
vi.mock('@/lib/djen/client', () => ({ buscarPorCnj: async () => [] }));

const { analisarProcesso } = await import('./analisar');

// Números fictícios (repo público).
const CNJ = '00000010120268020001';
const ORIGEM = '00000020220268020001';

const decisao: DecisaoIA = {
  decisao: 'CONFERIR',
  confianca: 'media',
  motivo_em_uma_frase: 'Falta ver o processo de origem.',
  fase: 'expedido',
  pago_em_parte: false,
  tipo: 'precatorio',
  credor: 'Pessoa de Teste',
  outros_credores: [],
  devedor: 'Estado de Alagoas',
  esfera: 'estadual',
  duvidas: [],
  provas: [],
  pendencias: [],
  quem_resolve: 'dados_do_tribunal',
  gancho_para_ligacao: '',
  valor_do_credor: 0,
};

let id = 0;
const ler = (numero = CNJ) => ({ name: 'ler_publicacoes', input: { numero } });
const consultar = (numero = CNJ) => ({ name: 'consultar_tribunal', input: { numero } });
const decidir = () => ({ name: 'registrar_decisao', input: decisao });
const resposta = (...pedidos: { name: string; input: unknown }[]) => ({
  stop_reason: 'tool_use',
  content: pedidos.map((p) => ({ type: 'tool_use', id: `t${++id}`, ...p })),
  usage: { input_tokens: 1_000, output_tokens: 100 },
});
const roteiro = (...respostas: ReturnType<typeof resposta>[]) => {
  for (const r of respostas) criar.mockResolvedValueOnce(r);
};
const tribunal = vi.fn(async () => 'Dados do tribunal: CPF [oculto], devedor Estado de Alagoas.');
const analisar = () => analisarProcesso(CNJ, '2026-12-17', tribunal);

beforeEach(() => {
  criar.mockReset();
  tribunal.mockClear();
  process.env.ANTHROPIC_API_KEY = 'teste';
});

describe('decidir só depois de ler o que chegou', () => {
  it('decisão junto com um pedido de leitura: lê primeiro e pede a decisão de novo, qualquer que seja a ordem', async () => {
    roteiro(resposta(ler()), resposta(decidir(), ler(ORIGEM)), resposta(decidir()));
    const r = await analisar();
    expect(r.ok).toBe(true);
    expect(criar).toHaveBeenCalledTimes(3);
    // As respostas voltam na ordem dos pedidos, e a decisão volta recusada.
    const conversa = criar.mock.calls[2][0].messages;
    const pedidos = conversa[3].content.map((b: { id: string }) => b.id);
    const respostas = conversa[4].content;
    expect(respostas.map((b: { tool_use_id: string }) => b.tool_use_id)).toEqual(pedidos);
    expect(respostas[0]).toMatchObject({ is_error: true });
  });

  it('na última volta a decisão fica como veio, em vez de perder a leitura', async () => {
    roteiro(...Array.from({ length: 7 }, () => resposta(ler())), resposta(ler(ORIGEM), decidir()));
    const r = await analisar();
    expect(r.ok).toBe(true);
    expect(criar).toHaveBeenCalledTimes(8);
  });

  it('dados do tribunal e decisão na mesma resposta: pede a decisão de novo, e aí ela viu os dados', async () => {
    roteiro(resposta(ler()), resposta(consultar(), decidir()), resposta(decidir()));
    const r = await analisar();
    expect(r.ok && r.resultado.tribunal).toEqual({ numero: CNJ, viu_dados: true });
    expect(tribunal).toHaveBeenCalledTimes(1);
  });

  it('na última volta não paga a consulta: não haveria como ler os dados', async () => {
    roteiro(...Array.from({ length: 7 }, () => resposta(ler())), resposta(decidir(), consultar()));
    const r = await analisar();
    expect(tribunal).not.toHaveBeenCalled();
    expect(r.ok && r.resultado.tribunal).toEqual({ numero: CNJ, viu_dados: false });
  });

  it('a Judit demorou e não sobra tempo pra outra chamada: grava que não viu os dados', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      tribunal.mockImplementationOnce(async () => {
        vi.setSystemTime(Date.now() + 150_000);
        return 'Dados do tribunal.';
      });
      roteiro(resposta(ler()), resposta(consultar(), decidir()));
      const r = await analisarProcesso(CNJ, '2026-12-17', tribunal, {
        fimEm: Date.now() + 200_000,
      });
      expect(criar).toHaveBeenCalledTimes(2);
      expect(r.ok && r.resultado.tribunal).toEqual({ numero: CNJ, viu_dados: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it('BOM com dúvida na última volta: fica como veio e o freio manda conferir', async () => {
    const duvida = {
      ...decisao,
      decisao: 'BOM' as const,
      pendencias: ['Se o crédito foi cedido, não serve.'],
    };
    roteiro(
      ...Array.from({ length: 7 }, () => resposta(ler())),
      resposta({ name: 'registrar_decisao', input: duvida }),
    );
    const r = await analisar();
    expect(r.ok && r.resultado.decisao).toBe('CONFERIR');
  });

  it('decisão devolvida e a leitura acaba sem outra: vale a devolvida, rebaixada (não bloqueia)', async () => {
    const duvida = {
      ...decisao,
      decisao: 'BOM' as const,
      pendencias: ['Se o crédito foi cedido, não serve.'],
    };
    roteiro(
      ...Array.from({ length: 6 }, () => resposta(ler())),
      resposta({ name: 'registrar_decisao', input: duvida }),
      resposta(ler(ORIGEM)),
    );
    const r = await analisar();
    expect(r.ok && r.resultado.decisao).toBe('CONFERIR');
  });

  it('avisa a IA quando a próxima é a última chamada', async () => {
    roteiro(...Array.from({ length: 7 }, () => resposta(ler())), resposta(decidir()));
    await analisar();
    const conversa: { role: string; content: { type: string; text?: string }[] }[] =
      criar.mock.calls[7][0].messages;
    const ultima = conversa.filter((m) => m.role === 'user').at(-1)!.content;
    expect(ultima[ultima.length - 1]).toMatchObject({ type: 'text' });
    expect(ultima[ultima.length - 1].text).toMatch(/última chamada/);
  });

  it('BOM com dúvida com folga: pede pra resolver a dúvida uma vez', async () => {
    const duvida = {
      ...decisao,
      decisao: 'BOM' as const,
      pendencias: ['Se o crédito foi cedido, não serve.'],
    };
    roteiro(
      resposta(ler()),
      resposta({ name: 'registrar_decisao', input: duvida }),
      resposta(decidir()),
    );
    expect((await analisar()).ok).toBe(true);
    expect(criar).toHaveBeenCalledTimes(3);
  });
});
