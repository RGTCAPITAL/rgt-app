/** O rascunho de "Nova operação", guardado no navegador de quem preenche. */
export const RASCUNHO_KEY = 'rgt:draft:nova-operacao';

const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');

/** localStorage pode não existir ou estar bloqueado: aí não há rascunho. */
export function limparRascunho() {
  try {
    localStorage.removeItem(RASCUNHO_KEY);
  } catch {
    // ignore
  }
}

/**
 * Apaga o rascunho da operação que acabou de ser criada. Só se for do mesmo
 * processo: quem volta para esta página não perde o rascunho da próxima.
 */
export function limparRascunhoDe(numeroProcesso: string) {
  try {
    const r = JSON.parse(localStorage.getItem(RASCUNHO_KEY) ?? 'null');
    if (digitos(r?.s1?.numero_processo) === digitos(numeroProcesso)) limparRascunho();
  } catch {
    // ignore
  }
}
