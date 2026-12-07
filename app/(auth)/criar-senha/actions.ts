'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { traduzirErroAuth } from '@/lib/auth-errors';
import { paginaDoConvite, problemaNaSenha } from '@/lib/auth/conta';

/**
 * Primeiro acesso de quem foi convidado: valida o link do convite e grava a
 * senha, e a pessoa já entra no app.
 *
 * A senha é conferida ANTES de validar o link: o link só vale uma vez, e um
 * erro de digitação não pode queimar o convite.
 */
export async function criarSenha(formData: FormData) {
  const tokenHash = String(formData.get('token_hash') ?? '');
  const senha = String(formData.get('password') ?? '');
  const repetida = String(formData.get('password2') ?? '');

  if (!tokenHash) redirect('/criar-senha?usado=1');

  const problema = problemaNaSenha(senha, repetida);
  if (problema) redirect(`${paginaDoConvite(tokenHash)}&error=${encodeURIComponent(problema)}`);

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type: 'invite', token_hash: tokenHash });
  if (error) {
    // Já usado, vencido ou de outro projeto: pra pessoa é tudo "não vale mais".
    console.error('[criar-senha] verifyOtp', error.message);
    redirect('/criar-senha?usado=1');
  }

  const { error: erroSenha } = await supabase.auth.updateUser({ password: senha });
  if (erroSenha) {
    // O link já foi gasto e a pessoa já está logada: a tela de senha nova
    // funciona com essa sessão, então ela termina por lá em vez de ficar presa.
    console.error('[criar-senha] updateUser', erroSenha.message);
    redirect(`/redefinir-senha?error=${encodeURIComponent(traduzirErroAuth(erroSenha.message))}`);
  }

  revalidatePath('/', 'layout');
  redirect('/');
}
