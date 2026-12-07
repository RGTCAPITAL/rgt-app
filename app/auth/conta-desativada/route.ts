import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { CONTA_DESATIVADA } from '@/lib/auth/conta';

/**
 * Pra onde o layout manda quem está logado com a conta desativada: encerra a
 * sessão e mostra o aviso no login.
 *
 * É GET (vem de um redirect), então confere de novo antes de deslogar: um link
 * pra cá numa página qualquer não pode servir pra derrubar a sessão de quem
 * está ativo.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    const { data: conta } = await supabase
      .from('usuarios')
      .select('ativo')
      .eq('id', user.id)
      .maybeSingle<{ ativo: boolean }>();
    if (conta?.ativo !== false) return NextResponse.redirect(new URL('/', request.url));
    await supabase.auth.signOut();
  }

  return NextResponse.redirect(
    new URL(`/login?error=${encodeURIComponent(CONTA_DESATIVADA)}`, request.url),
  );
}
