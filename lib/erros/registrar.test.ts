import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LIMITE_MENSAGEM,
  calcularImpressao,
  criarLimite,
  criarRegistrador,
  ehErroDeControleDoNext,
  hashCurto,
  lerDigest,
  mascarar,
  mensagemSegura,
  normalizarMensagem,
  normalizarRota,
  origemPelaRota,
  textoDoErro,
} from './registrar';

// Tudo aqui é inventado. Nenhum teste fala com o Supabase: o fetch é falso ou
// vai para um servidor local criado no próprio teste.

const UUID = '3f2b8c1e-9a7d-4e21-b6f0-0c5d2e7a9b14';

describe('mascarar', () => {
  it('tira e-mail, CPF, CNPJ e telefone', () => {
    expect(mascarar('usuário fulano.tal@exemplo.com.br não achado')).toBe(
      'usuário [email] não achado',
    );
    expect(mascarar('CPF 111.222.333-44 inválido')).toBe('CPF [cpf] inválido');
    expect(mascarar('CNPJ 11.222.333/0001-44')).toBe('CNPJ [cnpj]');
    expect(mascarar('ligar (82) 90000-0000 ou 82 90000-0000')).toBe(
      'ligar [telefone] ou [telefone]',
    );
    expect(mascarar('fixo 3333-4444')).toBe('fixo [telefone]');
  });

  it('troca qualquer número de 6 dígitos ou mais por #', () => {
    expect(mascarar('cpf 11122233344 e telefone 5582900000000')).toBe('cpf # e telefone #');
    expect(mascarar('processo 0001234-56.2020.8.02.0001')).toBe('processo #-56.2020.8.02.0001');
  });

  it('não deixa id nem chave pela metade', () => {
    expect(mascarar(`operação ${UUID} sumiu`)).toBe('operação [id] sumiu');
    const chave = 'a1'.repeat(20);
    expect(mascarar(`chave ${chave} recusada`)).toBe('chave [chave] recusada');
  });

  it('não mexe em texto comum, data e código curto', () => {
    const texto = 'Cannot read properties of undefined (reading map) em 2026-12-22, erro 500';
    expect(mascarar(texto)).toBe(texto);
    // Nome de coluna comprido, sem número, não é chave.
    expect(mascarar('coluna prospeccao_update_operacionais_do_parceiro')).toBe(
      'coluna prospeccao_update_operacionais_do_parceiro',
    );
  });
});

describe('normalizarRota', () => {
  it('tira id e busca da pasta', () => {
    expect(normalizarRota(`/operacoes/${UUID}?aba=docs&q=fulano`)).toBe('/operacoes/[id]');
    expect(normalizarRota('/equipe/12345#topo')).toBe('/equipe/[id]');
    expect(normalizarRota('/processos/00012345620208020001')).toBe('/processos/[id]');
  });

  it('aceita endereço completo e caminho sem barra', () => {
    expect(normalizarRota(`https://exemplo.com/operacoes/${UUID}`)).toBe('/operacoes/[id]');
    expect(normalizarRota('api/cron/indices')).toBe('/api/cron/indices');
  });

  it('mantém o caminho do arquivo que o Next manda', () => {
    expect(normalizarRota('/(dashboard)/operacoes/[id]')).toBe('/(dashboard)/operacoes/[id]');
  });

  it('vazio vira nulo', () => {
    expect(normalizarRota('')).toBeNull();
    expect(normalizarRota(null)).toBeNull();
    expect(normalizarRota(undefined)).toBeNull();
  });
});

describe('normalizarMensagem e impressão', () => {
  it('o mesmo defeito com números diferentes vira a mesma impressão', () => {
    expect(normalizarMensagem('Tempo esgotado após 3012 ms')).toBe('tempo esgotado após # ms');
    expect(calcularImpressao('/operacoes/[id]', 'Tempo esgotado após 3012 ms')).toBe(
      calcularImpressao('/operacoes/[id]', 'tempo  esgotado após 2987 ms'),
    );
  });

  it('o mesmo defeito em pastas diferentes vira a mesma impressão', () => {
    const outro = '9c1d2e3f-0a1b-4c2d-8e3f-112233445566';
    expect(calcularImpressao(`/operacoes/${UUID}`, `operação ${UUID} sem dono`)).toBe(
      calcularImpressao(`/operacoes/${outro}`, `operação ${outro} sem dono`),
    );
  });

  it('rota ou mensagem diferente vira impressão diferente', () => {
    const base = calcularImpressao('/crm', 'falhou');
    expect(calcularImpressao('/operacoes', 'falhou')).not.toBe(base);
    expect(calcularImpressao('/crm', 'quebrou')).not.toBe(base);
  });

  it('hash curto: 16 letras, sempre o mesmo para o mesmo texto', () => {
    expect(hashCurto('abc')).toMatch(/^[0-9a-f]{16}$/);
    expect(hashCurto('abc')).toBe(hashCurto('abc'));
    expect(hashCurto('abc')).not.toBe(hashCurto('abd'));
    expect(hashCurto('')).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('textoDoErro e mensagemSegura', () => {
  it('Error comum: só a mensagem; outro tipo leva o nome na frente', () => {
    expect(textoDoErro(new Error('falhou'))).toBe('falhou');
    expect(textoDoErro(new TypeError('x is undefined'))).toBe('TypeError: x is undefined');
  });

  it('nunca leva a stack', () => {
    const e = new Error('falhou');
    expect(textoDoErro(e)).not.toContain('at ');
    expect(mensagemSegura(e)).toBe('falhou');
  });

  it('objeto do Supabase entra pela message, sem o details', () => {
    const erroBanco = {
      message: 'duplicate key value violates unique constraint',
      details: 'Key (cpf)=(11122233344) already exists.',
      code: '23505',
    };
    expect(textoDoErro(erroBanco)).toBe('duplicate key value violates unique constraint');
  });

  it('texto, objeto qualquer e objeto circular não quebram', () => {
    expect(textoDoErro('deu ruim')).toBe('deu ruim');
    expect(textoDoErro('')).toBe('(sem mensagem)');
    expect(textoDoErro({ a: 1 })).toBe('{"a":1}');
    const circular: Record<string, unknown> = {};
    circular.eu = circular;
    expect(textoDoErro(circular)).toBe('[object Object]');
    expect(textoDoErro(undefined)).toBe('undefined');
  });

  it('corta em 500 e mascara', () => {
    const longa = `cliente fulano@exemplo.com ${'x'.repeat(5000)}`;
    const segura = mensagemSegura(new Error(longa));
    expect(segura.length).toBe(LIMITE_MENSAGEM);
    expect(segura.startsWith('cliente [email] ')).toBe(true);
  });
});

describe('digest, erro de controle e origem', () => {
  it('lê o digest e limpa o que não é código', () => {
    expect(lerDigest(Object.assign(new Error('x'), { digest: '2738465' }))).toBe('2738465');
    expect(lerDigest({ digest: 'abc<script>' })).toBe('abcscript');
    expect(lerDigest(new Error('sem digest'))).toBeNull();
    expect(lerDigest(null)).toBeNull();
  });

  it('redirect e notFound não são defeito', () => {
    expect(ehErroDeControleDoNext({ digest: 'NEXT_REDIRECT;replace;/login;307;' })).toBe(true);
    expect(ehErroDeControleDoNext({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })).toBe(true);
    expect(ehErroDeControleDoNext({ digest: '2738465' })).toBe(false);
    expect(ehErroDeControleDoNext(new Error('x'))).toBe(false);
  });

  it('rota de cron é rotina; o resto é servidor', () => {
    expect(origemPelaRota('/api/cron/indices')).toBe('rotina');
    expect(origemPelaRota('/api/cron')).toBe('rotina');
    expect(origemPelaRota('/api/cronometro')).toBe('servidor');
    expect(origemPelaRota('/operacoes/[id]')).toBe('servidor');
    expect(origemPelaRota(null)).toBe('servidor');
  });
});

describe('criarLimite', () => {
  it('deixa passar até o máximo e libera na janela seguinte', () => {
    const permitir = criarLimite(2, 1000);
    expect(permitir('a', 0)).toBe(true);
    expect(permitir('a', 10)).toBe(true);
    expect(permitir('a', 20)).toBe(false);
    expect(permitir('b', 20)).toBe(true); // cada chave conta separado
    expect(permitir('a', 1000)).toBe(true);
  });
});

// ---------------------------------------------------------------------------

const AMBIENTE = {
  NODE_ENV: 'production',
  NEXT_PUBLIC_SUPABASE_URL: 'https://projeto-falso.supabase.co/',
  SUPABASE_SERVICE_ROLE_KEY: 'chave-de-teste',
};

function respostaFalsa(status: number) {
  return vi.fn(async () => new Response(status === 204 ? null : '{}', { status }));
}

describe('criarRegistrador', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('sem as variáveis, fora de produção ou na build: não chama nada', async () => {
    const f = respostaFalsa(204);
    const casos = [
      {},
      { ...AMBIENTE, SUPABASE_SERVICE_ROLE_KEY: undefined },
      { ...AMBIENTE, NODE_ENV: 'development' },
      { ...AMBIENTE, NODE_ENV: 'test' },
      { ...AMBIENTE, NEXT_PHASE: 'phase-production-build' },
    ];
    for (const ambiente of casos) {
      const registrar = criarRegistrador({ fetch: f, ambiente });
      expect(await registrar({ origem: 'servidor', erro: new Error('x') })).toBe(false);
    }
    expect(f).not.toHaveBeenCalled();
  });

  it('manda para a função registrar_erro, já mascarado', async () => {
    const f = respostaFalsa(204);
    const registrar = criarRegistrador({ fetch: f, ambiente: AMBIENTE });
    const ok = await registrar({
      origem: 'servidor',
      rota: `/operacoes/${UUID}?q=fulano`,
      erro: new Error('credor fulano@exemplo.com com CPF 111.222.333-44 não achado'),
      digest: '2738465',
    });
    expect(ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://projeto-falso.supabase.co/rest/v1/rpc/registrar_erro');
    expect(init.method).toBe('POST');
    const cab = init.headers as Record<string, string>;
    expect(cab.apikey).toBe('chave-de-teste');
    expect(cab.Authorization).toBe('Bearer chave-de-teste');
    const corpo = JSON.parse(String(init.body));
    expect(corpo).toEqual({
      p_impressao: expect.stringMatching(/^[0-9a-f]{16}$/),
      p_origem: 'servidor',
      p_rota: '/operacoes/[id]',
      p_mensagem: 'credor [email] com CPF [cpf] não achado',
      p_digest: '2738465',
    });
  });

  it('chave nova (sb_secret_) vai só no apikey, como no supabase-js', async () => {
    const f = respostaFalsa(204);
    const registrar = criarRegistrador({
      fetch: f,
      ambiente: { ...AMBIENTE, SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_falsa' },
    });
    await registrar({ origem: 'rotina', rota: '/api/cron/indices', erro: 'x' });
    const cab = (f.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<
      string,
      string
    >;
    expect(cab.apikey).toBe('sb_secret_falsa');
    expect(cab.Authorization).toBeUndefined();
  });

  it('404 (SQL 070 ainda não aplicado): devolve false, não lança e para por 10 min', async () => {
    let agora = 0;
    const f = respostaFalsa(404);
    const registrar = criarRegistrador({ fetch: f, ambiente: AMBIENTE, agora: () => agora });
    expect(await registrar({ origem: 'servidor', erro: 'a' })).toBe(false);
    agora = 9 * 60_000;
    expect(await registrar({ origem: 'servidor', erro: 'b' })).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
    agora = 10 * 60_000;
    await registrar({ origem: 'servidor', erro: 'c' });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('400 é problema só daquele erro: não para os próximos', async () => {
    const f = respostaFalsa(400);
    const registrar = criarRegistrador({ fetch: f, ambiente: AMBIENTE, agora: () => 0 });
    await registrar({ origem: 'servidor', erro: 'a' });
    await registrar({ origem: 'servidor', erro: 'b' });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('sem rede: devolve false, não lança e para por 1 min', async () => {
    let agora = 0;
    const f = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const registrar = criarRegistrador({ fetch: f, ambiente: AMBIENTE, agora: () => agora });
    expect(await registrar({ origem: 'servidor', erro: 'a' })).toBe(false);
    agora = 30_000;
    await registrar({ origem: 'servidor', erro: 'b' });
    expect(f).toHaveBeenCalledTimes(1);
    agora = 60_000;
    await registrar({ origem: 'servidor', erro: 'c' });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('Supabase lento: desiste no tempo máximo, sem segurar a resposta', async () => {
    const f = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_, rejeitar) => {
          init?.signal?.addEventListener('abort', () =>
            rejeitar(new DOMException('abortado', 'AbortError')),
          );
        }),
    );
    const registrar = criarRegistrador({ fetch: f, ambiente: AMBIENTE, tempoMaximoMs: 50 });
    const inicio = Date.now();
    expect(await registrar({ origem: 'servidor', erro: 'a' })).toBe(false);
    expect(Date.now() - inicio).toBeLessThan(1000);
  });

  it('no máximo 30 por minuto', async () => {
    let agora = 0;
    const f = respostaFalsa(204);
    const registrar = criarRegistrador({ fetch: f, ambiente: AMBIENTE, agora: () => agora });
    for (let i = 0; i < 40; i++) await registrar({ origem: 'servidor', erro: `erro ${i}` });
    expect(f).toHaveBeenCalledTimes(30);
    agora = 60_000;
    await registrar({ origem: 'servidor', erro: 'depois' });
    expect(f).toHaveBeenCalledTimes(31);
  });
});

// Com o fetch de verdade, contra um servidor local que responde como o
// Supabase responde hoje, antes do SQL 070 (PGRST202, 404).
describe('registrarErro com fetch de verdade', () => {
  let servidor: Server;
  let endereco = '';
  const pedidos: { url?: string; corpo: string }[] = [];

  beforeAll(async () => {
    servidor = createServer((req, res) => {
      let corpo = '';
      req.on('data', (parte) => (corpo += parte));
      req.on('end', () => {
        pedidos.push({ url: req.url, corpo });
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: 'PGRST202',
            message: 'Could not find the function public.registrar_erro in the schema cache',
          }),
        );
      });
    });
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    endereco = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((ok) => servidor.close(() => ok())));

  it('404 de verdade: devolve false sem lançar', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const registrar = criarRegistrador({
      ambiente: { ...AMBIENTE, NEXT_PUBLIC_SUPABASE_URL: endereco },
    });
    await expect(
      registrar({ origem: 'servidor', rota: '/crm', erro: new Error('teste') }),
    ).resolves.toBe(false);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].url).toBe('/rest/v1/rpc/registrar_erro');
    expect(JSON.parse(pedidos[0].corpo).p_mensagem).toBe('teste');
  });

  it('servidor desligado: devolve false sem lançar', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const registrar = criarRegistrador({
      ambiente: { ...AMBIENTE, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9' },
    });
    await expect(registrar({ origem: 'servidor', erro: 'x' })).resolves.toBe(false);
  });
});
