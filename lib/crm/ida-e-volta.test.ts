import { describe, expect, it } from 'vitest';
import { semIdaEVolta } from './ida-e-volta';

const etapa = (
  de: string,
  para: string,
  hora: string,
  p: { autor_id?: string; lead_id?: string } = {},
) => ({
  tipo: 'etapa',
  de,
  para,
  lead_id: 'l1',
  autor_id: 'ana',
  created_at: `2026-12-16T${hora}:00Z`,
  ...p,
});
const passos = (xs: readonly { de: string | null; para: string | null }[]) =>
  xs.map((x) => `${x.de}>${x.para}`);

describe('semIdaEVolta', () => {
  it('perdido por engano e desfeito some, e a proposta não conta de novo', () => {
    // A consulta traz do mais novo pro mais velho.
    const r = semIdaEVolta([
      etapa('perdido', 'proposta_enviada', '17:01'),
      etapa('proposta_enviada', 'perdido', '17:00'),
      etapa('qualificado', 'proposta_enviada', '14:00'),
    ]);
    expect(passos(r)).toEqual(['qualificado>proposta_enviada']);
  });

  it('dois cliques desfeitos um de cada vez somem os dois', () => {
    expect(
      semIdaEVolta([
        etapa('novo', 'em_contato', '14:00'),
        etapa('em_contato', 'perdido', '14:01'),
        etapa('perdido', 'em_contato', '14:02'),
        etapa('em_contato', 'novo', '14:03'),
      ]),
    ).toEqual([]);
  });

  it('volta feita por outra pessoa, em outro dia ou em outro credor é movimento', () => {
    const ida = etapa('novo', 'em_contato', '14:00');
    for (const volta of [
      etapa('em_contato', 'novo', '15:00', { autor_id: 'bia' }),
      etapa('em_contato', 'novo', '15:00', { lead_id: 'l2' }),
      { ...etapa('em_contato', 'novo', '15:00'), created_at: '2026-12-17T15:00:00Z' },
    ])
      expect(semIdaEVolta([ida, volta])).toHaveLength(2);
  });

  it('quem chama pode dizer que o par não é engano', () => {
    const recuperou = etapa('perdido', 'em_contato', '09:00');
    const recusou = etapa('em_contato', 'perdido', '16:00');
    expect(semIdaEVolta([recuperou, recusou])).toEqual([]);
    expect(semIdaEVolta([recuperou, recusou], (_, volta) => volta.para !== 'perdido')).toEqual([
      recuperou,
      recusou,
    ]);
  });

  it('o que não é etapa passa direto, na mesma ordem', () => {
    const abriu = { ...etapa('novo', 'em_contato', '13:00'), tipo: 'abriu', de: null, para: null };
    const ganho = etapa('proposta_enviada', 'ganho', '16:00');
    expect(semIdaEVolta([ganho, abriu])).toEqual([ganho, abriu]);
  });
});
