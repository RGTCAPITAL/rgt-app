/**
 * Nome de quem é da equipe, no tamanho que cabe no cartão. O cadastro costuma
 * trazer o cargo entre parênteses ("Beatriz (Diretora Operacional)"), que não
 * faz parte do nome: contava como sobrenome e virava "Teste (." no topo do
 * Banco (achado 3 do teste de 22/12/2026). Puro.
 */

/** Sem o que está entre parênteses, mesmo vazio ou sem fechar. */
export function nomeSemCargo(nome: string | null | undefined): string {
  return (nome ?? '')
    .replace(/\([^)]*\)?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "Ana Maria Souza" → "Ana S."; uma palavra só fica inteira ("Beatriz"). */
export function nomeCurto(nome: string | null | undefined): string {
  const partes = nomeSemCargo(nome).split(' ').filter(Boolean);
  if (partes.length === 0) return 'Sem nome';
  return partes.length > 1 ? `${partes[0]} ${partes[partes.length - 1][0]}.` : partes[0];
}

/** "Ana Maria Souza (Comercial)" → "AS"; sem nome → "?". */
export function iniciais(nome: string | null | undefined): string {
  const partes = nomeSemCargo(nome).split(' ').filter(Boolean);
  if (partes.length === 0) return '?';
  return (partes[0][0] + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}
