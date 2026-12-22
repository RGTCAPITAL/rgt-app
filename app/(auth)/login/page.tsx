import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { signIn } from './actions';
import { LoginError } from './login-error';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string; email?: string }>;
}) {
  const { error, message, email } = await searchParams;

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Entrar</h1>
      <form action={signIn} className="space-y-4">
        <label className="block">
          <span className="text-sm font-medium text-neutral-700">Email</span>
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            defaultValue={email ?? ''}
            className="mt-1.5 w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900"
          />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-neutral-700">Senha</span>
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
            className="mt-1.5 w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900"
          />
        </label>
        <LoginError initialError={error ?? null} />
        {message && <p className="text-sm text-green-700">{message}</p>}
        <button type="submit" className={buttonVariants({ size: 'lg', className: 'w-full' })}>
          Entrar
        </button>
      </form>
      <div className="mt-6 space-y-3 text-center text-sm">
        <div>
          <Link href="/esqueci-senha" className="font-medium text-sky-700 hover:underline">
            Esqueci minha senha
          </Link>
        </div>
        <div className="text-neutral-700">O acesso é por convite. Fale com um admin da RGT.</div>
      </div>
    </div>
  );
}
