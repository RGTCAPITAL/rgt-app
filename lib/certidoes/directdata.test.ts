import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { baixarPdf, buscar, enderecoConfiavel, pedir, type DadosDoCredor } from './directdata';
import { CONSULTAS, SO_NO_SITE } from './tipos';

/** Fetch falso: nada sai da máquina e nada é cobrado. CPF inventado. */
const CREDORA: DadosDoCredor = { cpf: '52998224725', nascimento: '1950-03-09', uf: 'AL' };
const PDF = 'https://apiv3.directd.com.br/api/Historico?ConsultaUid=uid-teste&Extensao=PDF';

const rede = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const responde = (status: number, corpo: unknown = null) =>
  rede.mockImplementation(async () => Response.json(corpo, { status }));
const meta = (resultado: string, consultaUid = 'uid-teste') => ({
  metaDados: { resultado, consultaUid },
  retorno: null,
});
const cai = () => rede.mockRejectedValue(new TypeError('fetch failed'));

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  rede.mockReset();
  vi.stubEnv('DIRECTD_TOKEN', 'token-de-teste');
  vi.stubGlobal('fetch', rede);
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('pedir: o que vai em cada certidão', () => {
  const COMUNS = { CPF: '52998224725', GERARCOMPROVANTE: 'Habilitar', Async: 'habilitar' };

  it.each([
    ['federal_civel', 'TribunalRegionalFederal', { REGIAO: 'TRF5', TIPO: 'Cível' }],
    ['federal_criminal', 'TribunalRegionalFederal', { REGIAO: 'TRF5', TIPO: 'Criminal' }],
    ['trabalhista', 'TSTCertidaoNegativaDebitosTrabalhistas', {}],
    ['tributos_federais', 'CertidaoConjuntaDebitosPessoaFisica', { DATANASCIMENTO: '09/03/1950' }],
    ['tributos_estaduais', 'CertidaoNegativaDebitos', { UF: 'AL' }],
  ] as const)('%s', async (consulta, api, campos) => {
    responde(201, meta('Em Processamento'));
    await pedir(consulta, CREDORA);
    const url = new URL(rede.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe(`https://apiv3.directd.com.br/api/${api}`);
    expect(Object.fromEntries(url.searchParams)).toEqual({ ...COMUNS, ...campos });
  });

  it('o tribunal acompanha o estado do credor', async () => {
    responde(201, meta('Em Processamento'));
    await pedir('federal_civel', { ...CREDORA, uf: 'SP' });
    expect(new URL(rede.mock.calls[0][0]).searchParams.get('REGIAO')).toBe('TRF3');
  });

  it('a chave vai no cabeçalho, nunca no endereço', async () => {
    responde(201, meta('Em Processamento'));
    await pedir('trabalhista', CREDORA);
    const [url, init] = rede.mock.calls[0];
    expect(url).not.toContain('token-de-teste');
    expect(init.headers).toEqual({ Authorization: 'Bearer token-de-teste' });
  });
});

describe('pedir: o que a resposta quer dizer', () => {
  it('201 com número: aceito', async () => {
    responde(201, meta('Em Processamento'));
    expect(await pedir('trabalhista', CREDORA)).toEqual({ tipo: 'aceito', uid: 'uid-teste' });
  });

  it('201 sem número: pode ter cobrado, então é incerto', async () => {
    responde(201, { metaDados: {} });
    expect((await pedir('trabalhista', CREDORA)).tipo).toBe('incerto');
  });

  it('201 com o corpo cortado: incerto', async () => {
    rede.mockResolvedValue(new Response('{"metaDados":', { status: 201 }));
    expect((await pedir('trabalhista', CREDORA)).tipo).toBe('incerto');
  });

  it('400: recusado, mesmo vindo com número; manda conferir os dados', async () => {
    responde(400, meta('Documento Entrada Inválida'));
    expect(await pedir('trabalhista', CREDORA)).toEqual({
      tipo: 'recusado',
      erro: expect.stringContaining('Confira o CPF'),
    });
  });

  it.each([401, 403])('%i: recusado por falta de acesso, para a gestão resolver', async (s) => {
    responde(s);
    expect(await pedir('trabalhista', CREDORA)).toEqual({
      tipo: 'recusado',
      erro: expect.stringContaining('Avise a gestão'),
    });
  });

  it('500: recusado, serviço fora do ar', async () => {
    responde(500);
    expect(await pedir('trabalhista', CREDORA)).toEqual({
      tipo: 'recusado',
      erro: expect.stringContaining('fora do ar'),
    });
  });

  it('queda de rede: incerto, sem lançar', async () => {
    cai();
    expect((await pedir('trabalhista', CREDORA)).tipo).toBe('incerto');
  });

  it.each([400, 403, 500])('%i: um pedido só, nunca repete sozinho', async (s) => {
    responde(s);
    await pedir('trabalhista', CREDORA);
    expect(rede).toHaveBeenCalledOnce();
  });

  it('queda de rede também não repete sozinha', async () => {
    cai();
    await pedir('trabalhista', CREDORA);
    expect(rede).toHaveBeenCalledOnce();
  });

  it('o log não leva CPF, nascimento nem endereço', async () => {
    for (const consulta of CONSULTAS) {
      responde(500);
      await pedir(consulta, CREDORA);
      rede.mockRejectedValue(new TypeError(`falhou em https://x?CPF=${CREDORA.cpf}`));
      await pedir(consulta, CREDORA);
    }
    expect(log).toHaveBeenCalledTimes(10);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/52998224725|1950|https?:/);
  });
});

describe('buscar a resposta', () => {
  it('pergunta pelo número do pedido', async () => {
    responde(202);
    await buscar('uid-teste');
    const url = new URL(rede.mock.calls[0][0]);
    expect(url.pathname).toBe('/api/Historico/ObterRetornoConsultaAsync');
    expect(url.searchParams.get('ConsultaUid')).toBe('uid-teste');
  });

  it('202: ainda esperando', async () => {
    responde(202, meta('Em Processamento'));
    expect(await buscar('uid-teste')).toEqual({ tipo: 'esperando' });
  });

  it('200 dizendo "Em Processamento": ainda esperando', async () => {
    responde(200, meta('Em Processamento'));
    expect(await buscar('uid-teste')).toEqual({ tipo: 'esperando' });
  });

  it.each(['Sucesso', 'Sucesso Com Ressalvas'])('200 "%s": pronta, com o corpo', async (r) => {
    responde(200, meta(r));
    expect(await buscar('uid-teste')).toEqual({ tipo: 'pronta', corpo: meta(r) });
  });

  it('500 com a falha do órgão: falhou', async () => {
    responde(500, meta('Falha Ao Realizar Consulta'));
    expect(await buscar('uid-teste')).toEqual({
      tipo: 'falhou',
      erro: 'O órgão não respondeu. Tente de novo.',
    });
  });

  it('503 com manutenção: falhou, dizendo que é o site do órgão', async () => {
    responde(503, meta('Consulta Em Manutenção'));
    expect(await buscar('uid-teste')).toEqual({
      tipo: 'falhou',
      erro: expect.stringContaining('em manutenção'),
    });
  });

  it('manutenção que não volta (impostos de Minas): só no site do órgão', async () => {
    const corpo = meta('Consulta Em Manutenção');
    responde(503, { ...corpo, metaDados: { ...corpo.metaDados, mensagem: 'Descontinuada' } });
    expect(await buscar('uid-teste')).toEqual({ tipo: 'falhou', erro: SO_NO_SITE });
    expect(await pedir('tributos_estaduais', { ...CREDORA, uf: 'MG' })).toEqual({
      tipo: 'recusado',
      erro: SO_NO_SITE,
    });
  });

  it.each(['Documento Entidade Não Encontrada', 'Não Encontrado', 'Documento não foi encontrado'])(
    '"%s": o órgão não conhece o CPF',
    async (resultado) => {
      responde(404, meta(resultado));
      expect(await buscar('uid-teste')).toEqual({ tipo: 'nao_achou' });
    },
  );

  it.each([200, 401, 500, 503])('%i sem o formato deles não é resposta do órgão', async (s) => {
    rede.mockResolvedValue(new Response('<html>erro</html>', { status: s }));
    expect(await buscar('uid-teste')).toEqual({ tipo: 'sem_resposta' });
  });

  it('500 dizendo "Sucesso" não é resposta pronta', async () => {
    responde(500, meta('Sucesso'));
    expect((await buscar('uid-teste')).tipo).not.toBe('pronta');
  });

  it('queda de rede: não diz nada sobre o órgão, e a resposta já foi paga', async () => {
    cai();
    expect(await buscar('uid-teste')).toEqual({ tipo: 'sem_resposta' });
  });

  it('espera mais que os 15 s que a Direct Data segura quando o órgão falhou', async () => {
    const prazo = vi.spyOn(AbortSignal, 'timeout');
    responde(202);
    await buscar('uid-teste');
    expect(prazo.mock.calls[0][0]).toBeGreaterThan(20_000);
  });
});

describe('baixar o PDF', () => {
  const bytes = (t: string) => new TextEncoder().encode(t);

  it('PDF do próprio fornecedor: devolve os bytes, sem mandar a chave', async () => {
    rede.mockResolvedValue(new Response(bytes('%PDF-1.7 teste')));
    expect(await baixarPdf(PDF)).toEqual({ ok: true, bytes: bytes('%PDF-1.7 teste') });
    expect(rede.mock.calls[0][1].headers).toBeUndefined();
  });

  it('junta os pedaços na ordem', async () => {
    const partes = ['%PD', 'F-1.7', ' fim'].map(bytes);
    rede.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            for (const p of partes) c.enqueue(p);
            c.close();
          },
        }),
      ),
    );
    expect(await baixarPdf(PDF)).toEqual({ ok: true, bytes: bytes('%PDF-1.7 fim') });
  });

  it.each([
    ['outro site', 'https://exemplo.test/certidao.pdf'],
    ['nome parecido', 'https://apiv3.directd.com.br.exemplo.test/a.pdf'],
    ['usuário no endereço', 'https://apiv3.directd.com.br@exemplo.test/a.pdf'],
    ['usuário no host certo', 'https://alguem@apiv3.directd.com.br/a.pdf'],
    ['outra porta', 'https://apiv3.directd.com.br:8443/a.pdf'],
    ['sem https', 'http://apiv3.directd.com.br/a.pdf'],
    ['não é endereço', 'certidao.pdf'],
  ])('%s: nem tenta baixar', async (_, url) => {
    expect(enderecoConfiavel(url)).toBe(false);
    expect(await baixarPdf(url)).toMatchObject({ ok: false, definitivo: true });
    expect(rede).not.toHaveBeenCalled();
  });

  it('não segue redirecionamento para outro lugar', async () => {
    rede.mockResolvedValue(new Response(bytes('%PDF-1.7')));
    await baixarPdf(PDF);
    expect(rede.mock.calls[0][1].redirect).toBe('error');
  });

  it('grande demais: para no meio do download e não tenta de novo', async () => {
    const umMega = new Uint8Array(1024 * 1024);
    const cancelou = vi.fn();
    rede.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          pull: (c) => c.enqueue(umMega),
          cancel: cancelou,
        }),
      ),
    );
    expect(await baixarPdf(PDF)).toEqual({
      ok: false,
      definitivo: true,
      erro: 'O PDF passou de 20 MB.',
    });
    expect(cancelou).toHaveBeenCalledOnce();
  });

  it.each([
    ['página de erro', '<html>erro</html>'],
    ['imagem', '\u0089PNG'],
    ['vazio', ''],
  ])('%s no lugar do PDF: recusa e tenta depois', async (_, corpo) => {
    rede.mockResolvedValue(new Response(bytes(corpo)));
    expect(await baixarPdf(PDF)).toEqual({
      ok: false,
      definitivo: false,
      erro: 'O arquivo que veio não é um PDF.',
    });
  });

  it('erro do servidor ou queda de rede: tenta depois, sem lançar', async () => {
    responde(500);
    expect(await baixarPdf(PDF)).toMatchObject({ ok: false, definitivo: false });
    cai();
    expect(await baixarPdf(PDF)).toMatchObject({ ok: false, definitivo: false });
  });
});
