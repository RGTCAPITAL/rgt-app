import { recebeCredor } from '@/lib/auth/perfis';

/** O motivo do Distribuir desligado e do cartão de pastas vazio, sempre com a mesma frase. */
export const SEM_QUEM_RECEBA =
  'Nenhum estagiário ativo para receber credor. O admin convida em Usuários.';

type Conta = { id: string; ativo: boolean; perfil: { slug: string } | null };

export function podeReceber(conta: Conta): boolean {
  return conta.ativo && recebeCredor(conta.perfil?.slug);
}

/**
 * Todo dono escolhido pode receber credor? Dono que não está em `contas`
 * (apagado, ou id inventado) também recusa: a janela pode estar aberta desde
 * antes de a conta mudar de perfil ou ser desativada.
 */
export function todosRecebem(donos: readonly string[], contas: readonly Conta[]): boolean {
  const recebem = new Set(contas.filter(podeReceber).map((c) => c.id));
  return donos.length > 0 && donos.every((d) => recebem.has(d));
}
