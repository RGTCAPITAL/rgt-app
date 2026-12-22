import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

/**
 * Config padrão: `npm test`, `npm run check`, o pre-push e o CI do GitHub.
 *
 * Só testes de unidade. Nada aqui fala com o banco ou com API paga, porque:
 *  - não há globalSetup (o que cria contas de teste fica na config de
 *    integração);
 *  - o .env.local não é carregado, então nenhuma chave chega aos testes;
 *  - os *.integration.test.ts ficam de fora;
 *  - a trava (trava-unidade.setup.ts) apaga chaves que venham do terminal e
 *    recusa acesso à rede, para o caso de alguém forçar um teste de
 *    integração por aqui.
 *
 * Testes que usam o banco de produção: `npm run test:integracao`
 * (vitest.integracao-producao.config.ts). Conferir migrations do git contra o
 * banco: `npm run test:migrations` (vitest.migrations.config.ts).
 */
export default defineConfig({
  resolve: {
    alias: {
      // Mesmo alias do tsconfig ("@/*": "./*"). Sem isso o vitest só consegue
      // testar arquivo que usa import relativo — e o código de produção usa @/.
      '@': fileURLToPath(new URL('./', import.meta.url)),
    },
  },
  test: {
    exclude: [...configDefaults.exclude, '**/*.integration.test.ts'],
    setupFiles: ['./lib/__tests__/helpers/trava-unidade.setup.ts'],
  },
});
