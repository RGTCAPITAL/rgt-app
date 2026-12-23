import { describe, expect, it } from 'vitest';
import { podeNosAutos } from './acesso';

// Números inventados (ano 2099).
const COM_MASCARA = '0000001-11.2099.4.05.0001';
const SO_DIGITOS = '00000011120994050001';
const DE_OUTRO = '0000002-22.2099.4.05.0001';

describe('podeNosAutos', () => {
  it('admin e gestão mexem em qualquer processo, com ou sem operação', () => {
    expect(podeNosAutos('admin', SO_DIGITOS, [])).toBe(true);
    expect(podeNosAutos('gestao', SO_DIGITOS, [])).toBe(true);
  });

  it('jurídico só no processo da operação em que é o advogado', () => {
    expect(podeNosAutos('juridico', SO_DIGITOS, [DE_OUTRO, COM_MASCARA])).toBe(true);
    expect(podeNosAutos('juridico', SO_DIGITOS, [DE_OUTRO])).toBe(false);
    expect(podeNosAutos('juridico', SO_DIGITOS, [])).toBe(false);
  });

  it('a máscara não muda o resultado, dos dois lados', () => {
    expect(podeNosAutos('juridico', COM_MASCARA, [SO_DIGITOS])).toBe(true);
    expect(podeNosAutos('juridico', COM_MASCARA, [COM_MASCARA])).toBe(true);
  });

  it('número vazio ou incompleto não casa com nada', () => {
    expect(podeNosAutos('juridico', '', [''])).toBe(false);
    expect(podeNosAutos('juridico', '123', ['123'])).toBe(false);
  });

  it('broker e comercial não mexem nem no processo deles', () => {
    expect(podeNosAutos('broker', SO_DIGITOS, [COM_MASCARA])).toBe(false);
    expect(podeNosAutos('comercial', SO_DIGITOS, [COM_MASCARA])).toBe(false);
  });
});
