/**
 * Como chamar o desconto de previdência do servidor na tela e na proposta.
 *
 * Servidor federal desconta PSS; servidor do Estado de Alagoas desconta para a
 * Alagoas Previdência. É o mesmo tipo de desconto com outro dono, e o Renato
 * procurou "AL Previdência" na tela (reunião de 03/12/2026). O nome vem do
 * ofício ("Órgão Previdência Social: ALAGOAS PREVIDENCIA"); sem ele, o rótulo
 * sai da esfera.
 */
export function rotuloPrevidencia(
  orgao: string | null | undefined,
  esfera: string | null | undefined,
): string {
  const o = orgao?.trim();
  if (o) {
    if (/alagoas/i.test(o) && /previd/i.test(o)) return 'AL Previdência';
    if (/^pss$/i.test(o) || /seguridade social do servidor/i.test(o)) return 'PSS';
    return o
      .toLowerCase()
      .replace(/(^|\s)(\p{L})/gu, (_, s: string, l: string) => s + l.toUpperCase());
  }
  return esfera === 'federal' ? 'PSS' : 'Previdência';
}
