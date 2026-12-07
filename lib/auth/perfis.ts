/**
 * Perfis da plataforma e o que cada um enxerga. Puro (sem Supabase): serve
 * pro menu, que roda no navegador, e pras páginas e actions no servidor.
 *
 * A barreira de verdade é a RLS do banco; aqui é a mesma regra pra tela não
 * oferecer o que o banco vai negar.
 */

export type Role = 'admin' | 'gestao' | 'juridico' | 'broker' | 'comercial';

/**
 * Quem só enxerga o que é seu (credores da própria pasta, conversas deles,
 * operações que cadastrou): o Broker/Parceiro, de fora, e o Comercial, o
 * estagiário de vendas (migration 062).
 */
export function veSoOSeu(role: string | null | undefined): boolean {
  return role === 'broker' || role === 'comercial';
}

/**
 * Quem abre o Banco de processos. O Comercial não: "meu estagiário não vai
 * ter acesso a isso" (Renato, 03/12/2026). O jurídico só lê (Robson).
 */
export const VE_BANCO: readonly Role[] = ['admin', 'gestao', 'broker', 'juridico'];

export function veBanco(role: string | null | undefined): boolean {
  return VE_BANCO.some((r) => r === role);
}

/** Nome curto na tela. */
export const NOME_PERFIL: Record<Role, string> = {
  admin: 'Admin',
  gestao: 'Gestão',
  juridico: 'Jurídico',
  broker: 'Broker',
  comercial: 'Comercial',
};
