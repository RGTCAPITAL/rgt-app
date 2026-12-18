import { describe, expect, it } from 'vitest';
import { buscaSchema, filtrosEmTexto, proximaVez, quandoEmTexto, type Busca } from './busca';

const b = (extra: Partial<Busca> = {}): Busca => ({
  nome: 'INSS auxílio-acidente',
  devedor: 'inss',
  assunto: 'auxilio_acidente',
  tribunais: [],
  fase: 'todas',
  valorMinimo: 100_000,
  quantos: 2_000,
  repetir: 'semanal',
  diaDaSemana: 5,
  hora: 22,
  limiteReais: 300,
  ...extra,
});

describe('buscaSchema', () => {
  it('aceita o exemplo do Renato', () => {
    expect(buscaSchema.safeParse(b()).success).toBe(true);
  });
  it.each([
    ['sem nome', { nome: ' ' }],
    ['tribunal inventado', { tribunais: ['TJXX'] }],
    ['zero processos', { quantos: 0 }],
    ['processos demais', { quantos: 20_000 }],
    ['limite alto demais', { limiteReais: 50_000 }],
    ['Alagoas antes do precatório', { devedor: 'alagoas' as const, fase: 'a_expedir' as const }],
    ['Alagoas fora do TJAL', { devedor: 'alagoas' as const, tribunais: ['TJSP'] }],
  ])('recusa: %s', (_, extra) => {
    expect(buscaSchema.safeParse(b(extra)).success).toBe(false);
  });
});

describe('proximaVez (horário de Brasília)', () => {
  // Sexta, 18/12/2026.
  const as = (h: string) => new Date(`2026-12-18T${h}:00-03:00`);
  const iso = (d: Date | null) => d?.toISOString() ?? null;

  it('hoje mais tarde, ou na semana que vem se a hora passou', () => {
    expect(iso(proximaVez(b(), as('15:00')))).toBe('2026-12-19T01:00:00.000Z');
    expect(iso(proximaVez(b(), as('22:00')))).toBe('2026-12-26T01:00:00.000Z');
  });
  it('às 22h de Brasília já é outro dia em Londres: não pula o dia', () => {
    expect(iso(proximaVez(b({ hora: 23 }), as('22:30')))).toBe('2026-12-19T02:00:00.000Z');
  });
  it('semanal e quinzenal contam da vez marcada, mesmo rodando com atraso', () => {
    const marcada = as('22:00');
    const depois = new Date('2026-12-19T04:00:00-03:00');
    expect(iso(proximaVez(b(), depois, marcada))).toBe('2026-12-26T01:00:00.000Z');
    expect(iso(proximaVez(b({ repetir: 'quinzenal' }), depois, marcada))).toBe(
      '2027-01-02T01:00:00.000Z',
    );
  });
  it('um mês desligado: pula as perdidas, não roda quatro de uma vez', () => {
    const volta = new Date('2027-01-18T10:00:00-03:00');
    expect(iso(proximaVez(b(), volta, as('22:00')))).toBe('2027-01-23T01:00:00.000Z');
  });
  it('uma vez só: depois de rodar, acabou', () => {
    expect(proximaVez(b({ repetir: 'uma_vez' }), as('23:00'), as('22:00'))).toBeNull();
  });
});

it('textos do cartão', () => {
  expect(quandoEmTexto(b())).toBe('Toda sexta, 22h');
  expect(quandoEmTexto(b({ diaDaSemana: 6, hora: 8 }))).toBe('Todo sábado, 8h');
  expect(filtrosEmTexto(b({ tribunais: ['TJSP', 'TJBA', 'TRF5'] }))).toBe(
    'INSS · Auxílio-acidente e acidente de trabalho · TJSP e mais 2 · a partir de R$ 100.000',
  );
});
