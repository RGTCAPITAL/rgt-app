import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/server';
import { updatePassword } from './actions';

export default async function RedefinirSenhaPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { error, message } = await searchParams;

  // Falha na chegada, não no POST.
  //
  // Sem esta checagem a página renderizava o formulário pra qualquer visitante,
  // inclusive com link expirado ou sem token nenhum. A pessoa digitava a senha
  // nova, clicava em salvar, e só então o updateUser estourava "Auth session
  // missing" — em inglês, numa tela em português. Era isso que fazia o bug do
  // redirectTo parecer um problema de email que não chega.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <div>
        <h1 className="mb-2 text-2xl font-semibold">Link inválido ou expirado</h1>
        <p className="mb-6 text-sm text-neutral-700">
          O link já foi usado, venceu ou foi aberto em outro navegador.
        </p>
        <Link href="/esqueci-senha" className={buttonVariants({ size: 'lg', className: 'w-full' })}>
          Pedir um link novo
        </Link>
        <div className="mt-6 text-center text-sm">
          <Link href="/login" className="font-medium text-sky-700 hover:underline">
            Voltar pro login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-2 text-2xl font-semibold">Nova senha</h1>
      <p className="mb-6 text-sm text-neutral-700">Escolha uma senha nova para sua conta.</p>
      <form action={updatePassword} className="space-y-4">
        <label className="block">
          <span className="text-sm font-medium text-neutral-700">Nova senha</span>
          <input
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            className="mt-1.5 w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900"
          />
          <span className="mt-1.5 block text-sm text-neutral-500">Mínimo 8 caracteres</span>
        </label>
        {error && <p className="text-sm font-medium text-red-700">{error}</p>}
        {message && <p className="text-sm text-green-700">{message}</p>}
        <button type="submit" className={buttonVariants({ size: 'lg', className: 'w-full' })}>
          Salvar nova senha
        </button>
      </form>
      <div className="mt-6 text-center text-sm">
        <Link href="/login" className="font-medium text-sky-700 hover:underline">
          Voltar pro login
        </Link>
      </div>
    </div>
  );
}
