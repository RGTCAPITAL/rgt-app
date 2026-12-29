import Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INSTRUCOES_CADASTRO } from './instrucoes';
import { custoMaximo, lerDocumento, MODELO_CADASTRO, SEM_RESPOSTA } from './ler-documento';
import { ERRO_FOTO, ERRO_PDF, type ArquivoPreparado } from './preparar-arquivo';
import { TIPOS_VISTOS, type LeituraIA } from './schema';

/** Cliente de mentira: nenhum destes testes chama a IA. */
const stream = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ia/client', () => ({ getCliente: () => ({ messages: { stream } }) }));

const FOTO: ArquivoPreparado = {
  bloco: { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } },
  escaneado: false,
  tokens: 4_784,
};
const PDF: ArquivoPreparado = {
  bloco: {
    type: 'document',
    source: { type: 'base64', media_type: 'application/pdf', data: 'AAAA' },
  },
  escaneado: false,
  tokens: 4_568,
};

const LEITURA: LeituraIA = {
  tipo: 'rg',
  legivel: true,
  lado: 'frente',
  ano_emissao: '2019',
  anotacoes: [],
  pessoas: [
    {
      id: 'p1',
      papel: 'titular',
      nomes: ['Ana Teste Exemplo'],
      trecho: 'CPF 529.982.247-25',
      cpf: '529.982.247-25',
    },
  ],
  itens: [],
  enderecos: [],
  contas: [],
};

/** Faz a próxima chamada terminar com esta resposta, ou com este erro. */
function responder(fim: { parada?: string; texto?: string } | Error, comecou = true): void {
  stream.mockImplementationOnce(() => {
    let aoComecar = () => {};
    return {
      request_id: 'req_teste',
      on: (_: string, f: () => void) => (aoComecar = f),
      finalMessage: async () => {
        if (comecou) aoComecar();
        if (fim instanceof Error) throw fim;
        return {
          stop_reason: fim.parada ?? 'end_turn',
          usage: { input_tokens: 10_000, output_tokens: 1_000 },
          content: [
            { type: 'thinking', thinking: '', signature: '' },
            { type: 'text', text: fim.texto ?? JSON.stringify(LEITURA) },
          ],
        };
      },
    };
  });
}
const erroApi = (status: number, mensagem: string) =>
  Anthropic.APIError.generate(
    status,
    { type: 'error', error: { type: 'erro', message: mensagem } },
    undefined,
    new Headers({ 'request-id': 'req_erro' }),
  );

let registro: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  registro = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  stream.mockReset();
});

describe('o pedido', () => {
  it('leva um arquivo só, antes do texto, e não conta quem é o credor', async () => {
    responder({});
    await lerDocumento('doc-1', FOTO);
    const [pedido, opcoes] = stream.mock.calls[0];
    expect(pedido.model).toBe('claude-opus-5-6');
    expect(pedido.system).toBe(INSTRUCOES_CADASTRO);
    expect(pedido.messages).toHaveLength(1);
    expect(pedido.messages[0].content.map((b: { type: string }) => b.type)).toEqual([
      'image',
      'text',
    ]);
    expect(pedido.output_config.effort).toBe('medium');
    expect(JSON.stringify(pedido)).not.toContain('doc-1');
    expect(opcoes.maxRetries).toBe(0);
  });

  it('o esquema só usa o que a IA aceita', async () => {
    responder({});
    await lerDocumento('doc-1', FOTO);
    const { format } = stream.mock.calls[0][0].output_config;
    expect(Object.keys(format).sort()).toEqual(['schema', 'type']);

    const ACEITAS = [
      'type',
      'properties',
      'required',
      'additionalProperties',
      'items',
      'enum',
      'description',
    ];
    let objetos = 0;
    const conferir = (no: Record<string, unknown>): void => {
      for (const chave of Object.keys(no)) expect(ACEITAS).toContain(chave);
      if (no.type === 'array') {
        const cada = no.items as Record<string, unknown>;
        conferir(cada);
        // Lista que termina em texto livre pode parar no primeiro item.
        const campos = Object.values((cada.properties ?? {}) as Record<string, { enum?: unknown }>);
        if (campos.length > 0) expect(campos.at(-1)?.enum).toBeDefined();
      }
      if (no.type !== 'object') return;
      objetos++;
      const campos = no.properties as Record<string, Record<string, unknown>>;
      expect(no.additionalProperties).toBe(false);
      expect(no.required).toEqual(Object.keys(campos));
      Object.values(campos).forEach(conferir);
    };
    conferir(format.schema);
    expect(objetos).toBe(6);
    // As listas fechadas têm de chegar como lista, e não como texto na descrição.
    expect(format.schema.properties.tipo.enum).toEqual(TIPOS_VISTOS);
    const { campo, confianca } = format.schema.properties.itens.items.properties;
    expect(campo.enum).toContain('filiacao');
    expect(confianca.enum).toEqual(['alta', 'media', 'baixa']);
  });
});

describe('a resposta', () => {
  it('devolve a leitura com o que ela gastou', async () => {
    responder({});
    const r = await lerDocumento('doc-1', FOTO);
    expect(r).toMatchObject({
      ok: true,
      resultado: LEITURA,
      tokensEntrada: 10_000,
      tokensSaida: 1_000,
    });
    expect(r.custoUsd).toBeCloseTo(0.06);
    expect(r.ms).toBeGreaterThanOrEqual(0);
  });

  it('o outro modelo custa metade', async () => {
    responder({});
    const r = await lerDocumento('doc-1', FOTO, 'claude-sonnet-5-6');
    expect(stream.mock.calls[0][0].model).toBe('claude-sonnet-5-6');
    expect(r.custoUsd).toBeCloseTo(0.03);
    expect(custoMaximo(FOTO, 'claude-sonnet-5-6')).toBeCloseTo(custoMaximo(FOTO) / 2);
  });

  it('o custo máximo cobre o arquivo, as instruções e a resposta inteira', () => {
    const semArquivo = custoMaximo({ ...FOTO, tokens: 0 });
    expect(custoMaximo(FOTO) - semArquivo).toBeCloseTo((4_784 * 4) / 1e6);
    expect(semArquivo).toBeGreaterThan((6_000 * 20) / 1e6);
    expect(custoMaximo(FOTO)).toBeLessThan(0.25);
    expect(MODELO_CADASTRO).toBe('claude-opus-5-6');
  });

  it.each(['max_tokens', 'schema_enforcement_failed', 'model_context_window_exceeded'])(
    'parou por %s: não usa o que veio, mas conta o gasto',
    async (parada) => {
      responder({ parada });
      const r = await lerDocumento('doc-1', FOTO);
      expect(r).toMatchObject({ ok: false, erro: SEM_RESPOSTA, tokensSaida: 1_000 });
      expect(r.custoUsd).toBeCloseTo(0.06);
    },
  );

  it('a IA recusou: manda para outra foto ou para a mão', async () => {
    responder({ parada: 'refusal', texto: '' });
    const r = await lerDocumento('doc-1', FOTO);
    expect(r).toMatchObject({
      ok: false,
      erro: 'A IA não leu este arquivo. Envie outra foto ou preencha à mão.',
    });
  });

  it.each(['', '{"tipo":"rg"', '{"tipo":"rg"}', JSON.stringify({ ...LEITURA, extra: 1 })])(
    'resposta fora do formato não passa: %s',
    async (texto) => {
      responder({ texto });
      expect(await lerDocumento('doc-1', FOTO)).toMatchObject({ ok: false, erro: SEM_RESPOSTA });
    },
  );
});

describe('quando dá errado', () => {
  it('a API recusou o arquivo: o erro é do arquivo, e nada foi cobrado', async () => {
    responder(erroApi(400, 'The PDF specified is password protected.'), false);
    expect(await lerDocumento('doc-1', PDF)).toMatchObject({
      ok: false,
      erro: ERRO_PDF,
      custoUsd: 0,
    });
    responder(erroApi(400, 'Could not process image'), false);
    expect(await lerDocumento('doc-1', FOTO)).toMatchObject({ ok: false, erro: ERRO_FOTO });
  });

  it('conta sem saldo não é culpa do arquivo', async () => {
    responder(erroApi(400, 'Your credit balance is too low'), false);
    expect(await lerDocumento('doc-1', PDF)).toMatchObject({ ok: false, erro: SEM_RESPOSTA });
  });

  it.each([429, 500, 529])('erro %s antes de começar: não conta gasto', async (status) => {
    responder(erroApi(status, 'ocupada'), false);
    expect(await lerDocumento('doc-1', FOTO)).toMatchObject({
      ok: false,
      erro: SEM_RESPOSTA,
      custoUsd: 0,
    });
  });

  it('a conexão caiu antes do primeiro sinal: só não conta se o pedido nem saiu', async () => {
    const semConexao = (code: string) =>
      new Anthropic.APIConnectionError({ cause: Object.assign(new Error(code), { code }) });
    responder(semConexao('ECONNRESET'), false);
    expect((await lerDocumento('doc-1', FOTO)).custoUsd).toBe(custoMaximo(FOTO));
    responder(semConexao('ENOTFOUND'), false);
    expect((await lerDocumento('doc-1', FOTO)).custoUsd).toBe(0);
  });

  it('caiu no meio da resposta: conta o pior custo', async () => {
    responder(new Error('caiu'), true);
    const r = await lerDocumento('doc-1', FOTO);
    expect(r).toMatchObject({ ok: false, erro: SEM_RESPOSTA, custoUsd: custoMaximo(FOTO) });
  });

  it('passou do prazo: conta o pior custo, mesmo sem ter começado', async () => {
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    responder(new Anthropic.APIUserAbortError(), false);
    const r = await lerDocumento('doc-1', FOTO);
    expect(r).toMatchObject({ ok: false, erro: SEM_RESPOSTA, custoUsd: custoMaximo(FOTO) });
  });

  it('o registro do sistema leva só o código, o motivo e o número do pedido', async () => {
    const segredo = 'Ana Teste Exemplo 529.982.247-25 conta 56789-0';
    responder({ texto: segredo });
    await lerDocumento('doc-1', FOTO);
    responder({ parada: 'max_tokens', texto: segredo });
    await lerDocumento('doc-2', FOTO);
    responder(erroApi(400, `image: ${segredo}`), false);
    await lerDocumento('doc-3', FOTO);
    responder(new Error(segredo));
    await lerDocumento('doc-4', FOTO);
    expect(registro.mock.calls.map((c: unknown[]) => c.slice(1))).toEqual([
      ['doc-1', 'fora do formato', 'req_teste'],
      ['doc-2', 'max_tokens', 'req_teste'],
      ['doc-3', 'arquivo recusado (400)', 'req_erro'],
      ['doc-4', 'queda', 'sem pedido'],
    ]);
  });
});
