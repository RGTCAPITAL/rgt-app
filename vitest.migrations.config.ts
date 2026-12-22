import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * `npm run test:migrations`: confere se as migrations do git são as mesmas
 * que estão aplicadas no banco de produção (lib/__tests__/migrations.integration.test.ts).
 * Rode depois de aplicar uma migration, antes de dar a tarefa por concluída.
 *
 * Só LÊ a produção: chama a função migrations_aplicadas (migration 029), que é
 * um SELECT na lista de migrations. Não há globalSetup aqui, então nenhuma
 * conta de teste é criada.
 */

// O teste se pula sozinho se faltar qualquer uma destas (podeRodarIntegracao
// em clientes-teste.ts). Pulado parece verde, então aqui a falta vira erro.
const NECESSARIAS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'TEST_USER_PASSWORD',
];

export default defineConfig(({ mode }) => {
  const todas = loadEnv(mode ?? 'test', process.cwd(), '');
  const faltando = NECESSARIAS.filter((nome) => !todas[nome]);
  if (faltando.length > 0) {
    throw new Error(
      `test:migrations precisa destas variáveis no .env.local: ${faltando.join(', ')}`,
    );
  }
  // Só as variáveis do banco chegam ao teste; as chaves de API ficam de fora.
  const env = Object.fromEntries(NECESSARIAS.map((nome) => [nome, todas[nome]]));

  return {
    resolve: {
      alias: {
        // Mesmo alias do tsconfig ("@/*": "./*").
        '@': fileURLToPath(new URL('./', import.meta.url)),
      },
    },
    test: {
      include: ['lib/__tests__/migrations.integration.test.ts'],
      env,
      testTimeout: 30_000,
    },
  };
});
