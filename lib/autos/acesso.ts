import type { Role } from '@/lib/auth/perfis';
import { normalizarCnj } from '@/lib/djen/mappers';

/**
 * Quem mexe nos autos de um processo. As ações dos autos usam a chave do
 * servidor, que passa por cima da RLS: sem esta conta, um jurídico abria ou
 * enviava autos de processo de outro advogado (achado 1b, 22/12/2026). Puro:
 * quem chama busca as operações com o login da pessoa.
 */
export const AUTOS_DE_OUTRO = 'Este processo não está com você.';

/**
 * Admin e gestão: qualquer processo. Jurídico: só processo que tem operação em
 * que ele é o advogado. Compara os 20 dígitos, porque a operação guarda o
 * número com ou sem máscara e os autos guardam só os dígitos.
 */
export function podeNosAutos(
  role: Role,
  numero: string,
  numerosDasMinhasOperacoes: readonly string[],
): boolean {
  if (role === 'admin' || role === 'gestao') return true;
  if (role !== 'juridico') return false;
  const alvo = normalizarCnj(numero);
  return alvo.length === 20 && numerosDasMinhasOperacoes.some((n) => normalizarCnj(n) === alvo);
}
