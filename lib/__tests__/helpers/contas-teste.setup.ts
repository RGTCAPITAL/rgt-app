/**
 * Contas dos testes de RLS: nascem quando a suíte começa e morrem quando ela
 * termina (globalSetup do vitest, roda uma vez por `npm test`).
 *
 * Antes elas ficavam paradas no banco de produção e apareciam na Equipe, no
 * CRM e na lista de quem recebe processo. Em 07/12/2026 o Mateo limpou as
 * contas da plataforma e pediu que só gente de verdade ficasse lá.
 *
 * Se a suíte morrer no meio, a conta fica; a próxima rodada reaproveita e
 * apaga no fim.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';
import { PERFIS_TESTE, type PerfilTeste } from './clientes-teste';

const NOME: Record<PerfilTeste, string> = {
  admin: 'Teste automático · Admin',
  gestao: 'Teste automático · Gestão',
  juridico: 'Teste automático · Jurídico',
  broker: 'Teste automático · Broker',
};

function servico(): SupabaseClient | null {
  // O globalSetup roda fora dos workers: o `test.env` do vitest.config não
  // chega aqui, então o .env.local é lido de novo.
  const env = loadEnv('test', process.cwd(), '');
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY || !env.TEST_USER_PASSWORD) {
    return null; // os testes de integração se pulam sozinhos
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function contasExistentes(db: SupabaseClient): Promise<Map<string, string>> {
  const { data, error } = await db.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw new Error(`Não consegui listar as contas: ${error.message}`);
  const emails = new Set<string>(Object.values(PERFIS_TESTE));
  return new Map(
    data.users.filter((u) => u.email && emails.has(u.email)).map((u) => [u.email!, u.id]),
  );
}

export async function setup(): Promise<void> {
  const db = servico();
  if (!db) return;
  const senha = loadEnv('test', process.cwd(), '').TEST_USER_PASSWORD;
  const existentes = await contasExistentes(db);

  for (const [perfil, email] of Object.entries(PERFIS_TESTE) as [PerfilTeste, string][]) {
    if (existentes.has(email)) continue;
    // A conta nasce desativada (migration 069); ativar_convidado dá o perfil,
    // igual ao convite do admin.
    const { data, error } = await db.auth.admin.createUser({
      email,
      password: senha,
      email_confirm: true,
      user_metadata: { nome: NOME[perfil] },
    });
    if (error) throw new Error(`Não consegui criar a conta de teste ${perfil}: ${error.message}`);
    const { error: erroAtivar } = await db.rpc('ativar_convidado', {
      p_user: data.user.id,
      p_perfil: perfil,
    });
    if (erroAtivar)
      throw new Error(`Não consegui ativar a conta de teste ${perfil}: ${erroAtivar.message}`);
  }
}

export async function teardown(): Promise<void> {
  const db = servico();
  if (!db) return;
  for (const [email, id] of await contasExistentes(db)) {
    const { error } = await db.auth.admin.deleteUser(id);
    if (error) console.warn(`Conta de teste ${email} ficou no banco: ${error.message}`);
  }
}
