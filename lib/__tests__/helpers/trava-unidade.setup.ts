/**
 * Trava do `npm test` (config padrão, só testes de unidade). Roda antes de
 * cada arquivo de teste, antes de qualquer import dele.
 *
 * O `npm test` já não carrega o .env.local e deixa de fora os
 * *.integration.test.ts. Esta trava cobre o resto: alguém apontar a config
 * padrão para um teste de integração, ou ter as chaves exportadas no próprio
 * terminal. Em qualquer desses casos, nada sai daqui para o banco de produção
 * nem para API paga:
 *
 *  1. Tira as chaves do ambiente. Sem elas, os testes de integração se pulam
 *     sozinhos (`podeRodarIntegracao` fica falso) e nenhum cliente consegue
 *     entrar no Supabase, na Anthropic ou nas fontes de contato.
 *  2. Troca o `fetch` por um que recusa endereço de fora da máquina. Teste de
 *     unidade que precisa de resposta de API usa `vi.stubGlobal('fetch', ...)`
 *     ou `vi.mock`, e isso continua valendo porque substitui este fetch.
 */

const CHAVES = [
  // Banco (Supabase)
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'TEST_USER_PASSWORD',
  // APIs pagas
  'ANTHROPIC_API_KEY',
  'OFICIO_TESTE_PDF',
  'JUDIT_API_KEY',
  'JUDIT_API_KEY_TESTE',
  'JUDIT_TESTE_KEY',
  'DIRECTD_TOKEN',
  'CREDILINK_USUARIO',
  'CREDILINK_SENHA',
  'CREDILINK_SIGLA',
  // WhatsApp e segredos das rotinas
  'WHATSAPP_TOKEN',
  'WHATSAPP_APP_SECRET',
  'CRON_SECRET',
  'LEADS_WEBHOOK_SECRET',
];

for (const chave of CHAVES) delete process.env[chave];

// Os testes do DJEN ao vivo só rodam quando isto não é 'off'.
process.env.DJEN_LIVE = 'off';

const LOCAIS = new Set(['localhost', '127.0.0.1', '[::1]']);

function enderecoDe(entrada: RequestInfo | URL): URL | null {
  const texto =
    typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
  try {
    return new URL(texto);
  } catch {
    return null; // endereço relativo: não sai da máquina
  }
}

const fetchOriginal = globalThis.fetch;

globalThis.fetch = (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = enderecoDe(entrada);
  const local = !url || url.protocol === 'data:' || LOCAIS.has(url.hostname);
  if (!local) {
    return Promise.reject(
      new Error(
        `Teste de unidade tentou acessar ${url.host} pela rede. ` +
          `Simule a resposta com vi.stubGlobal('fetch', ...) ou, se o teste precisa ` +
          `mesmo da API, mova para um *.integration.test.ts (npm run test:integracao).`,
      ),
    );
  }
  return fetchOriginal(entrada, init);
};
