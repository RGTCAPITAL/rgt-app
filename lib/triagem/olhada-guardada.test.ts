import { describe, expect, it } from 'vitest';
import { olhadaDaLinha } from './olhada-guardada';

const linha = (em: string) => ({
  olhada_nivel: 2,
  olhada_motivo: 'cálculo aprovado',
  olhada_em: em,
});
const AGORA = Date.parse('2026-12-20T12:00:00-03:00');

describe('olhada guardada no Banco', () => {
  it('vale por 3 dias', () => {
    const l = linha('2026-12-19T12:00:00-03:00');
    expect(olhadaDaLinha(l, AGORA)?.nivel).toBe(2);
    expect(olhadaDaLinha(l, AGORA + 3 * 24 * 3600_000)).toBeNull();
  });

  it('a que foi feita com a regra antiga não vale: olha de novo', () => {
    expect(olhadaDaLinha(linha('2026-12-18T20:44:00-03:00'), AGORA)).toBeNull();
  });
});
