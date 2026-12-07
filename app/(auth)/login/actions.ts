'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { traduzirErroAuth } from '@/lib/auth-errors';
import { CONTA_DESATIVADA } from '@/lib/auth/conta';

export async function signIn(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const emailParam = encodeURIComponent(email);

  if (!email || !password) {
    redirect(`/login?error=${encodeURIComponent('Preencha email e senha')}&email=${emailParam}`);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    // Rate-limit e "email not confirmed" vão traduzidos; resto cai no genérico por segurança
    const lower = error.message.toLowerCase();
    const usuario_amigavel =
      lower.includes('email not confirmed') || lower.includes('rate') || lower.includes('after')
        ? traduzirErroAuth(error.message)
        : 'Email ou senha inválidos';
    redirect(`/login?error=${encodeURIComponent(usuario_amigavel)}&email=${emailParam}`);
  }

  // Senha certa não basta: conta desativada não entra (migration 063). Sem
  // isto a pessoa entrava e via o app vazio, sem entender o porquê.
  const { data: conta } = await supabase
    .from('usuarios')
    .select('ativo')
    .eq('id', data.user.id)
    .maybeSingle<{ ativo: boolean }>();
  if (conta?.ativo === false) {
    await supabase.auth.signOut();
    redirect(`/login?error=${encodeURIComponent(CONTA_DESATIVADA)}&email=${emailParam}`);
  }

  revalidatePath('/', 'layout');
  redirect('/');
}
