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
 * ter acesso a isso" (Renato, 03/12/2026). O jurídico também não: ele trabalha
 * dentro das operações que recebe (Mateo, 22/12/2026, achado 1).
 */
export const VE_BANCO: readonly Role[] = ['admin', 'gestao', 'broker'];

export function veBanco(role: string | null | undefined): boolean {
  return VE_BANCO.some((r) => r === role);
}

/**
 * Quem recebe credor na distribuição: só o estagiário. A gestão escolhe e
 * manda, não entra na fila (Mateo, 23/12/2026, achado 3; antes, 07/12, a gestão
 * também recebia). Para passar um credor a outra pessoa existe o campo Dono do CRM.
 */
export const RECEBE_CREDOR: readonly Role[] = ['comercial'];

export function recebeCredor(role: string | null | undefined): boolean {
  return RECEBE_CREDOR.some((r) => r === role);
}

/**
 * Quem usa a IA que lê os documentos do credor (etapa 2 de Documentos). O
 * parceiro externo e o jurídico preenchem à mão, como sempre.
 */
export const USA_IA_CADASTRO: readonly Role[] = ['admin', 'gestao', 'comercial'];

export function usaIaCadastro(role: string | null | undefined): boolean {
  return USA_IA_CADASTRO.some((r) => r === role);
}

/** Nome curto na tela. */
export const NOME_PERFIL: Record<Role, string> = {
  admin: 'Admin',
  gestao: 'Gestão',
  juridico: 'Jurídico',
  broker: 'Broker',
  comercial: 'Comercial',
};
