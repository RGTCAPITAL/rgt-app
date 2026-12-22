import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { resetPassword } from './actions';

export default async function EsqueciSenhaPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { error, message } = await searchParams;

  return (
    <div>
      <h1 className="mb-2 text-2xl font-semibold">Esqueci minha senha</h1>
      <p className="mb-6 text-sm text-neutral-700">
        Enviamos um link para você criar uma senha nova.
      </p>
      <form action={resetPassword} className="space-y-4">
        <label className="block">
          <span className="text-sm font-medium text-neutral-700">Email</span>
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            className="mt-1.5 w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900"
          />
        </label>
        {error && <p className="text-sm font-medium text-red-700">{error}</p>}
        {message && <p className="text-sm text-green-700">{message}</p>}
        <button type="submit" className={buttonVariants({ size: 'lg', className: 'w-full' })}>
          Enviar link por email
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
