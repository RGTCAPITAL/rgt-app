import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * ATENÇÃO: testes de integração. Rodam contra o banco de PRODUÇÃO, porque
 * ainda não existe banco de teste. Comando: `npm run test:integracao`.
 *
 * O que acontece na produção quando roda:
 *  - antes da suíte, 4 contas de teste (admin, gestão, jurídico, broker) são
 *    criadas no login do Supabase e apagadas no fim (contas-teste.setup.ts).
 *    Se a suíte morrer no meio, elas ficam até a próxima rodada;
 *  - rls.integration.test.ts grava algumas linhas marcadas com __rls_test__ e
 *    apaga no final;
 *  - os testes do DJEN chamam a API pública do CNJ (de graça, mas lenta).
 *    DJEN_LIVE=off pula;
 *  - extrair-oficio.integration.test.ts faz uma chamada PAGA à Anthropic se
 *    ANTHROPIC_API_KEY e OFICIO_TESTE_PDF estiverem definidas.
 *
 * Use só quando precisar conferir as travas do banco (RLS e gatilhos) depois
 * de mexer nelas. Não roda no `npm test`, no pre-push nem no CI.
 */
export default defineConfig(({ mode }) => {
  // O prefixo vazio carrega todas as variáveis do .env.local, não só as VITE_*.
  const env = loadEnv(mode ?? 'test', process.cwd(), '');

  console.warn(
    '\n⚠️  test:integracao usa o banco de PRODUÇÃO: cria e apaga 4 contas de teste ' +
      'e linhas marcadas com __rls_test__.\n',
  );

  return {
    resolve: {
      alias: {
        // Mesmo alias do tsconfig ("@/*": "./*").
        '@': fileURLToPath(new URL('./', import.meta.url)),
      },
    },
    test: {
      include: ['**/*.integration.test.ts'],
      env,
      // Testes de integração falam com o banco: o default de 5s não dá.
      testTimeout: 30_000,
      hookTimeout: 30_000,
      // Cria as contas dos testes de RLS antes da suíte e apaga depois.
      globalSetup: ['./lib/__tests__/helpers/contas-teste.setup.ts'],
    },
  };
});
