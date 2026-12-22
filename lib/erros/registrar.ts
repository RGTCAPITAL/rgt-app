/**
 * Registro dos erros da plataforma em produção (Fase 1a, 22/12/2026).
 *
 * Por quê: até aqui, quando algo quebrava em produção, ninguém ficava sabendo.
 * A pessoa via a tela de erro e seguia; o log da Vercel só serve a quem vai lá
 * procurar. Agora cada erro vira uma linha na tabela `erros_sistema` do próprio
 * Supabase, sem conta nova e sem custo. O aviso ao Mateo e o resumo do backup
 * leem dessa tabela.
 *
 * Quem chama:
 *   - `instrumentation.ts` (onRequestError): páginas, server actions, rotas e
 *     rotinas `/api/cron`;
 *   - `navegador-actions.ts`: erro que só aconteceu no navegador (tela de erro).
 *
 * Regras que este arquivo garante:
 *   - nunca lança exceção nem segura a resposta (espera no máximo 1 segundo);
 *   - erro ao registrar não é registrado (não entra em laço);
 *   - sem as variáveis do Supabase, ou fora de produção, não faz nada;
 *   - o texto guardado é curto e sem dado pessoal: o repositório é público e a
 *     LGPD vale para log também. Não mandamos stack (ela pode trazer dados).
 *
 * Roda no Node e no Edge: usa só `fetch` e conta de inteiros, sem `node:crypto`.
 * A tabela e a função `registrar_erro` vêm do SQL 070 (RGT-OS,
 * knowledge/fase-1a/070_erros_sistema.sql). Antes de ele ser aplicado, o
 * Supabase responde 404 e o registro fica em silêncio.
 */

export type OrigemErro = 'servidor' | 'navegador' | 'rotina';

/** Tamanho máximo do texto guardado. O resto do erro fica no log da Vercel. */
export const LIMITE_MENSAGEM = 500;
const LIMITE_ROTA = 200;
const LIMITE_DIGEST = 100;
/** Antes de mascarar: corta texto gigante (objeto inteiro virado JSON, por exemplo). */
const LIMITE_BRUTO = 2000;
/** O Supabase fica em São Paulo, como a Vercel: a chamada leva dezenas de ms. */
const TEMPO_MAXIMO_MS = 1000;

// ---------------------------------------------------------------------------
// Máscaras

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const CNPJ = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g;
const CPF = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
// (82) 99123-4567, 82 99123-4567, 99123-4567, 3333 4444.
const TELEFONE = /(?:\(\d{2}\)\s?|\b\d{2}\s)?\b9?\d{4}[-\s]\d{4}\b/g;
// Chave, token, JWT: 32 ou mais letras e números juntos, com pelo menos um de cada.
const TOKEN = /\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g;
// Número de processo, CPF e telefone sem pontuação, conta, protocolo.
const NUMERO_LONGO = /\d{6,}/g;

/**
 * Tira do texto o que pode identificar uma pessoa ou abrir uma porta:
 * e-mail, CPF, CNPJ, telefone, chave e qualquer número de 6 dígitos ou mais.
 * Id interno (uuid) também sai: não é dado pessoal, mas a máscara de número
 * deixaria o id pela metade, e pela metade ele não serve para nada.
 *
 * A ordem importa: o e-mail sai antes, porque pode ter número dentro; o CPF
 * com pontos sai antes do "número longo", que não o pegaria (3 dígitos por vez).
 */
export function mascarar(texto: string): string {
  return texto
    .replace(EMAIL, '[email]')
    .replace(UUID, '[id]')
    .replace(TOKEN, '[chave]')
    .replace(CNPJ, '[cnpj]')
    .replace(CPF, '[cpf]')
    .replace(TELEFONE, '[telefone]')
    .replace(NUMERO_LONGO, '#');
}

// ---------------------------------------------------------------------------
// Normalização: o mesmo defeito, em pastas e horários diferentes, vira uma
// linha só na tabela (a coluna `vezes` conta as repetições).

function ehIdentificador(segmento: string): boolean {
  return (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segmento) ||
    /^\d+$/.test(segmento) ||
    /\d{6,}/.test(segmento) ||
    /^[0-9a-f]{16,}$/i.test(segmento)
  );
}

/**
 * `/operacoes/3f2b…?aba=docs` vira `/operacoes/[id]`. Sai a busca (`?…`),
 * que pode ter nome ou CPF digitado, e sai qualquer id da pasta.
 */
export function normalizarRota(rota: string | null | undefined): string | null {
  if (!rota || typeof rota !== 'string') return null;
  let caminho = rota.trim();
  if (/^https?:\/\//i.test(caminho)) {
    try {
      caminho = new URL(caminho).pathname;
    } catch {
      return null;
    }
  }
  caminho = caminho.split(/[?#]/)[0] ?? '';
  caminho = caminho
    .split('/')
    .map((segmento) => (ehIdentificador(segmento) ? '[id]' : segmento))
    .join('/');
  if (!caminho.startsWith('/')) caminho = `/${caminho}`;
  return mascarar(caminho).slice(0, LIMITE_ROTA);
}

/**
 * Versão da mensagem só para comparar: sem número nenhum, sem id, sem
 * diferença de maiúscula e espaço. "Tempo esgotado após 3012 ms" e
 * "após 2987 ms" são o mesmo defeito.
 */
export function normalizarMensagem(mensagem: string): string {
  return mascarar(mensagem)
    .replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{8,}\b/gi, '#')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, LIMITE_MENSAGEM);
}

/**
 * Hash curto (16 letras) sem `crypto`, para rodar igual no Node e no Edge.
 * É o cyrb53 com as duas metades inteiras: serve para juntar repetições, não
 * para segurança.
 */
export function hashCurto(texto: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/** A "impressão digital" do erro: mesma rota + mesma mensagem = mesma linha. */
export function calcularImpressao(rota: string | null, mensagem: string): string {
  return hashCurto(`${normalizarRota(rota) ?? ''}\n${normalizarMensagem(mensagem)}`);
}

// ---------------------------------------------------------------------------
// Leitura do erro

/**
 * O texto do erro, sem stack. Objeto do Supabase (que nem sempre é `Error`)
 * entra pela `message`; o `details` fica de fora, porque costuma trazer o
 * valor da linha (ex.: "Key (cpf)=(…) already exists").
 */
export function textoDoErro(erro: unknown): string {
  if (typeof erro === 'string') return erro || '(sem mensagem)';
  if (erro instanceof Error) {
    const nome = erro.name && erro.name !== 'Error' ? `${erro.name}: ` : '';
    return `${nome}${erro.message || '(sem mensagem)'}`;
  }
  if (erro && typeof erro === 'object' && 'message' in erro) {
    const { message } = erro as { message: unknown };
    if (typeof message === 'string' && message) return message;
  }
  try {
    return JSON.stringify(erro) ?? String(erro);
  } catch {
    return String(erro);
  }
}

/** Mensagem pronta para guardar: cortada, mascarada e cortada de novo. */
export function mensagemSegura(erro: unknown): string {
  return mascarar(textoDoErro(erro).slice(0, LIMITE_BRUTO)).slice(0, LIMITE_MENSAGEM);
}

/** O `digest` do Next, que liga a linha da tabela ao log da Vercel. */
export function lerDigest(erro: unknown): string | null {
  if (!erro || typeof erro !== 'object' || !('digest' in erro)) return null;
  const { digest } = erro as { digest: unknown };
  if (typeof digest !== 'string' && typeof digest !== 'number') return null;
  const limpo = String(digest)
    .replace(/[^\w.:-]/g, '')
    .slice(0, LIMITE_DIGEST);
  return limpo || null;
}

/**
 * `redirect()`, `notFound()` e companhia funcionam lançando um "erro" de
 * controle. O Next já filtra quase todos antes do onRequestError; este filtro
 * é a segunda trava, para não registrar como defeito o que é caminho normal.
 */
const DIGESTS_DE_CONTROLE = [
  'NEXT_REDIRECT',
  'NEXT_HTTP_ERROR_FALLBACK',
  'NEXT_NOT_FOUND',
  'DYNAMIC_SERVER_USAGE',
  'BAILOUT_TO_CLIENT_SIDE_RENDERING',
];

export function ehErroDeControleDoNext(erro: unknown): boolean {
  if (!erro || typeof erro !== 'object' || !('digest' in erro)) return false;
  const { digest } = erro as { digest: unknown };
  return typeof digest === 'string' && DIGESTS_DE_CONTROLE.some((d) => digest.startsWith(d));
}

/** Rotinas agendadas (`/api/cron/...`) têm origem própria: o aviso diz "rotina". */
export function origemPelaRota(rota: string | null | undefined): OrigemErro {
  return rota && /(^|\/)api\/cron(\/|$)/.test(rota) ? 'rotina' : 'servidor';
}

// ---------------------------------------------------------------------------
// Limite de envios

/**
 * Conta envios por chave numa janela de tempo. Vive na memória de cada
 * instância da Vercel: não é exato, mas basta para que um defeito em laço
 * (uma página que quebra a cada segundo) não vire milhares de chamadas.
 */
export function criarLimite(maximo: number, janelaMs: number) {
  const contas = new Map<string, { inicio: number; n: number }>();
  return function permitir(chave: string, agora: number = Date.now()): boolean {
    const atual = contas.get(chave);
    if (!atual || agora - atual.inicio >= janelaMs) {
      // Não deixa o mapa crescer sem fim numa instância que vive muito.
      if (contas.size >= 1000) contas.clear();
      contas.set(chave, { inicio: agora, n: 1 });
      return true;
    }
    if (atual.n >= maximo) return false;
    atual.n += 1;
    return true;
  };
}

// ---------------------------------------------------------------------------
// Envio

export type DadosDoErro = {
  origem: OrigemErro;
  rota?: string | null;
  erro: unknown;
  digest?: string | null;
};

type Ambiente = {
  NODE_ENV?: string;
  NEXT_PHASE?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
};

type OpcoesRegistrador = {
  /** Para teste: troca o fetch de verdade. */
  fetch?: typeof fetch;
  /** Para teste: troca as variáveis de ambiente. */
  ambiente?: Ambiente;
  /** Para teste: relógio. */
  agora?: () => number;
  tempoMaximoMs?: number;
};

function ambienteReal(): Ambiente {
  // Leitura nome a nome: é assim que o Next encontra as variáveis no Edge.
  return {
    NODE_ENV: process.env.NODE_ENV,
    NEXT_PHASE: process.env.NEXT_PHASE,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
}

/**
 * Monta o registrador. O estado (pausa e limite) fica preso a cada um, para o
 * teste criar o seu sem interferir no de produção.
 */
export function criarRegistrador(opcoes: OpcoesRegistrador = {}) {
  const agora = opcoes.agora ?? Date.now;
  const tempoMaximoMs = opcoes.tempoMaximoMs ?? TEMPO_MAXIMO_MS;
  // No máximo 30 registros por minuto por instância. Repetição além disso só
  // deixa de somar em `vezes`; o defeito já está na tabela.
  const permitir = criarLimite(30, 60_000);
  // Quando o Supabase não responde ou ainda não tem a função, para de tentar
  // por um tempo: sem isso, cada erro de página esperaria o tempo máximo.
  let pausadoAte = 0;

  function pausar(ms: number, motivo: string) {
    pausadoAte = agora() + ms;
    // Vai para o log da Vercel. console não passa pelo onRequestError: sem laço.
    console.warn(`[erros] registro pausado por ${Math.round(ms / 1000)}s: ${motivo}`);
  }

  /** Devolve true se o Supabase guardou. Nunca lança. */
  return async function registrarErro(dados: DadosDoErro): Promise<boolean> {
    try {
      const amb = opcoes.ambiente ?? ambienteReal();
      // `next dev` e testes ficam de fora: erro de desenvolvimento não é aviso.
      if (amb.NODE_ENV !== 'production') return false;
      // Durante o `next build` não há usuário; o erro aparece no log da build.
      if (amb.NEXT_PHASE === 'phase-production-build') return false;
      const url = amb.NEXT_PUBLIC_SUPABASE_URL;
      const chave = amb.SUPABASE_SERVICE_ROLE_KEY;
      if (!url || !chave) return false;

      const instante = agora();
      if (instante < pausadoAte) return false;
      if (!permitir('todos', instante)) return false;

      const rota = normalizarRota(dados.rota);
      const textoCompleto = textoDoErro(dados.erro).slice(0, LIMITE_BRUTO);
      const corpo = {
        p_impressao: calcularImpressao(rota, textoCompleto),
        p_origem: dados.origem,
        p_rota: rota,
        p_mensagem: mensagemSegura(textoCompleto),
        p_digest: dados.digest ? lerDigest({ digest: dados.digest }) : null,
      };

      const cabecalhos: Record<string, string> = {
        'Content-Type': 'application/json',
        apikey: chave,
      };
      // Chave nova (sb_secret_…) não é JWT e não vai no Authorization; a antiga
      // vai nos dois. Mesma regra do supabase-js.
      if (!/^sb_(secret|publishable)_/.test(chave)) cabecalhos.Authorization = `Bearer ${chave}`;

      const controle = new AbortController();
      const relogio = setTimeout(() => controle.abort(), tempoMaximoMs);
      try {
        const resposta = await (opcoes.fetch ?? fetch)(
          `${url.replace(/\/+$/, '')}/rest/v1/rpc/registrar_erro`,
          {
            method: 'POST',
            headers: cabecalhos,
            body: JSON.stringify(corpo),
            signal: controle.signal,
            cache: 'no-store',
          },
        );
        // Libera a conexão: o corpo da resposta não interessa.
        resposta.body?.cancel().catch(() => {});
        if (resposta.ok) return true;
        // 404: o SQL 070 ainda não foi aplicado. 401/403: chave errada.
        // 5xx: Supabase com problema. 400 é deste erro só: não pausa.
        if (resposta.status === 404) pausar(10 * 60_000, 'função registrar_erro não existe (404)');
        else if (resposta.status === 401 || resposta.status === 403 || resposta.status >= 500) {
          pausar(60_000, `resposta ${resposta.status}`);
        }
        return false;
      } finally {
        clearTimeout(relogio);
      }
    } catch (e) {
      // Sem rede ou passou do tempo. Não registra este erro: seria um laço.
      try {
        pausar(60_000, e instanceof Error ? e.name : 'falha de rede');
      } catch {
        // console indisponível: nada a fazer.
      }
      return false;
    }
  };
}

/** O registrador da plataforma (um por instância do servidor). */
export const registrarErro = criarRegistrador();
