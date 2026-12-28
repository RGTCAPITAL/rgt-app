import type { TipoTelefone } from './tipos';

/**
 * Telefone em só dígitos, com DDD e sem o 55. null se não parece telefone
 * brasileiro (as APIs às vezes mandam lixo, "0", número sem DDD).
 */
export function normalizarTelefone(bruto: string | null | undefined): string | null {
  let d = (bruto ?? '').replace(/\D/g, '');
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  if ((d.length === 11 || d.length === 12) && d.startsWith('0')) d = d.slice(1); // 0 de discagem antes do DDD
  if (d.length !== 10 && d.length !== 11) return null;
  if (d[0] === '0') return null; // DDD não começa com 0
  if (d.length === 11 && d[2] !== '9') return null; // celular tem 9 depois do DDD
  return d;
}

/** Celular = 11 dígitos (9 depois do DDD). Fixo = 10. */
export function tipoPeloNumero(numero: string): TipoTelefone {
  return numero.length === 11 ? 'celular' : 'fixo';
}

/** "(82) 99999-1234" / "(82) 3333-1234" pra tela. */
export function formatarTelefone(numero: string): string {
  const ddd = numero.slice(0, 2);
  const resto = numero.slice(2);
  const corte = resto.length === 9 ? 5 : 4;
  return `(${ddd}) ${resto.slice(0, corte)}-${resto.slice(corte)}`;
}

/** Aceita "30/11/1964", "30/11/1964 00:00:00", "1964-11-30", "1964-11-30T00:00:00". Devolve AAAA-MM-DD. */
export function normalizarData(bruta: string | null | undefined): string | null {
  const s = (bruta ?? '').trim();
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return validarData(`${m[3]}-${m[2]}-${m[1]}`);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return validarData(`${m[1]}-${m[2]}-${m[3]}`);
  return null;
}

function validarData(iso: string): string | null {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return null;
  if (iso < '1900-01-01') return null;
  return iso;
}

/** Idade completa em `hoje` (AAAA-MM-DD). */
export function idadeEm(nascimento: string, hoje: string): number {
  const [an, mn, dn] = nascimento.split('-').map(Number);
  const [ah, mh, dh] = hoje.split('-').map(Number);
  let idade = ah - an;
  if (mh < mn || (mh === mn && dh < dn)) idade--;
  return idade;
}

export function normalizarEmail(bruto: string | null | undefined): string | null {
  const e = (bruto ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/** "Sim", "S", "true", "1", true → true; "Não", "N", "false", "0", false → false; o resto → null. */
export function lerSimNao(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : null;
  const s = String(v ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase();
  if (['S', 'SIM', 'TRUE', '1', 'Y', 'YES'].includes(s)) return true;
  if (['N', 'NAO', 'FALSE', '0', 'NO'].includes(s)) return false;
  return null;
}

/**
 * CPF só em dígitos, com 11 casas. As APIs mandam como número ou como texto e
 * comem os zeros à esquerda (a Credilink já mandou CPF com 8, 9 e 10 dígitos).
 * null se vazio ou se tem mais de 11 dígitos (aí é CNPJ).
 */
export function cpfDe(v: unknown): string | null {
  const d = String(v ?? '').replace(/\D/g, '');
  if (!d || d.length > 11 || /^0+$/.test(d)) return null;
  return d.padStart(11, '0');
}

/** Os dois últimos números de um CPF conferem os nove primeiros. */
export function cpfValido(c: string): boolean {
  if (!/^\d{11}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

export function textoOuNull(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? s : null;
}
