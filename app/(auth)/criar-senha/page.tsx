import Link from 'next/link';
import { SENHA_MINIMA } from '@/lib/auth/conta';
import { criarSenha } from './actions';

const CAMPO =
  'mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900';

/**
 * Onde cai o link do e-mail de convite (via /auth/callback, que só repassa).
 *
 * Abrir a página não gasta o link: ele só é validado no botão. Por isso dá
 * pra abrir o e-mail quantas vezes quiser até criar a senha.
 */
export default async function CriarSenhaPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; error?: string; usado?: string }>;
}) {
  const { token_hash, error, usado } = await searchParams;

  if (!token_hash || usado) {
    return (
      <div>
        <h1 className="mb-2 text-xl font-semibold">Esse convite não vale mais</h1>
        <p className="mb-6 text-sm text-neutral-600">
          O link já foi usado ou venceu (ele vale por 24 horas). Se você já criou sua senha, é só
          entrar. Se ainda não criou, peça um convite novo a um admin da RGT.
        </p>
        <Link
          href="/login"
          className="bg-primary text-primary-foreground hover:bg-primary/85 block w-full rounded-md py-2.5 text-center text-sm font-medium"
        >
          Entrar
        </Link>
        <div className="mt-6 text-center text-sm text-neutral-600">
          <Link href="/esqueci-senha" className="font-medium text-neutral-900 hover:underline">
            Esqueci minha senha
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-2 text-xl font-semibold">Bem-vindo à Plataforma RGT</h1>
      <p className="mb-6 text-sm text-neutral-600">Crie sua senha pra entrar.</p>
      <form action={criarSenha} className="space-y-4">
        <input type="hidden" name="token_hash" value={token_hash} />
        <label className="block">
          <span className="text-sm font-medium text-neutral-700">Senha</span>
          <input
            name="password"
            type="password"
            required
            minLength={SENHA_MINIMA}
            autoComplete="new-password"
            className={CAMPO}
          />
          <span className="mt-1 block text-xs text-neutral-500">
            Mínimo {SENHA_MINIMA} caracteres
          </span>
        </label>
        <label className="block">
          <span className="text-sm font-medium text-neutral-700">Repita a senha</span>
          <input
            name="password2"
            type="password"
            required
            minLength={SENHA_MINIMA}
            autoComplete="new-password"
            className={CAMPO}
          />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button
          type="submit"
          className="bg-primary text-primary-foreground hover:bg-primary/85 w-full rounded-md py-2.5 text-sm font-medium"
        >
          Criar senha e entrar
        </button>
      </form>
    </div>
  );
}
