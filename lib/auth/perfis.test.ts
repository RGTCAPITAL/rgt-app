import { describe, expect, it } from 'vitest';
import { veBanco, veSoOSeu } from './perfis';

describe('perfis', () => {
  it('Comercial e Broker/Parceiro só veem o que é seu', () => {
    expect(veSoOSeu('comercial')).toBe(true);
    expect(veSoOSeu('broker')).toBe(true);
    expect(veSoOSeu('gestao')).toBe(false);
    expect(veSoOSeu('admin')).toBe(false);
    expect(veSoOSeu(null)).toBe(false);
  });

  it('o Comercial (estagiário) não abre o Banco de processos', () => {
    // "meu estagiário não vai ter acesso a isso" (Renato, 03/12/2026)
    expect(veBanco('comercial')).toBe(false);
    expect(veBanco(undefined)).toBe(false);
    for (const r of ['admin', 'gestao', 'broker', 'juridico']) expect(veBanco(r)).toBe(true);
  });
});
