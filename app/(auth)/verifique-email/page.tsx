import Link from 'next/link';

export default async function VerifiqueEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email } = await searchParams;

  return (
    <div className="text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-green-100">
        <svg
          className="h-6 w-6 text-green-700"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
          />
        </svg>
      </div>
      <h1 className="text-2xl font-semibold">Verifique seu email</h1>
      <p className="mt-3 text-sm text-neutral-700">
        Enviamos um email de confirmação{' '}
        {email && (
          <>
            para <span className="font-mono text-neutral-900">{email}</span>
          </>
        )}
        .
      </p>
      <p className="mt-2 text-sm text-neutral-700">
        Clique no link do email para ativar sua conta e entrar.
      </p>
      <div className="mt-6 rounded-lg bg-neutral-50 p-4 text-sm text-neutral-700">
        Não achou o email? Confira a pasta de spam. O remetente é{' '}
        <span className="font-mono">no-reply@rgtcapital.com.br</span>.
      </div>
      <div className="mt-6">
        <Link href="/login" className="text-sm font-medium text-sky-700 hover:underline">
          Voltar pro login
        </Link>
      </div>
    </div>
  );
}
