import { describe, expect, it } from 'vitest';
import { buscaSchema, filtrosEmTexto, proximaVez, quandoEmTexto, type Busca } from './busca';

const b = (extra: Partial<Busca> = {}): Busca => ({
  nome: 'INSS auxílio-acidente',
  devedores: ['inss'],
  assuntos: ['auxilio_acidente'],
  tribunais: [],
  fases: [],
  valorMinimo: 100_000,
  valorMaximo: null,
  quantos: 2_000,
  repetir: 'semanal',
  dias: [5],
  hora: 22,
  ...extra,
});

describe('buscaSchema', () => {
  it('aceita o exemplo do Renato', () => {
    expect(buscaSchema.safeParse(b()).success).toBe(true);
  });
  it('aceita vários em cada filtro, sem repetir, e nada marcado (todos)', () => {
    const r = buscaSchema.parse(
      b({
        devedores: ['inss', 'uniao', 'inss'],
        assuntos: ['auxilio_doenca', 'invalidez'],
        fases: ['precatorio', 'calculo'],
        tribunais: ['TRF1', 'TRF5'],
        dias: [4, 1],
      }),
    );
    expect(r.devedores).toEqual(['inss', 'uniao']);
    expect(r.dias).toEqual([1, 4]);
    expect(buscaSchema.safeParse(b({ devedores: [], assuntos: [] })).success).toBe(true);
  });
  it.each([
    ['sem nome', { nome: ' ' }],
    ['tribunal inventado', { tribunais: ['TJXX'] }],
    ['zero processos', { quantos: 0 }],
    ['processos demais', { quantos: 20_000 }],
    ['nenhum dia', { dias: [] }],
    ['uma vez só em dois dias', { repetir: 'uma_vez' as const, dias: [1, 5] }],
    ['valor de trás para a frente', { valorMinimo: 200_000, valorMaximo: 100_000 }],
    ['devedor inventado', { devedores: ['prefeitura' as never] }],
    [
      'só Alagoas, antes do precatório',
      { devedores: ['alagoas' as const], fases: ['sentenca' as const] },
    ],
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
  it('vários dias na semana: cada um na sua vez', () => {
    const doisDias = b({ dias: [1, 5] });
    expect(iso(proximaVez(doisDias, as('15:00')))).toBe('2026-12-19T01:00:00.000Z');
    expect(iso(proximaVez(doisDias, as('22:30'), as('22:00')))).toBe('2026-12-22T01:00:00.000Z');
  });
  it('a cada 15 dias em dois dias: os dois da mesma semana, depois pula uma', () => {
    const x = b({ repetir: 'quinzenal', dias: [1, 5] });
    const segunda = new Date('2026-12-14T22:00:00-03:00');
    const sexta = proximaVez(x, segunda, segunda)!;
    expect(iso(sexta)).toBe('2026-12-19T01:00:00.000Z');
    expect(iso(proximaVez(x, sexta, sexta))).toBe('2026-12-29T01:00:00.000Z');
  });
  it('todo dia útil pula o fim de semana; a cada 4 semanas anda 28 dias', () => {
    expect(iso(proximaVez(b({ repetir: 'diaria' }), as('22:30'), as('22:00')))).toBe(
      '2026-12-22T01:00:00.000Z',
    );
    expect(iso(proximaVez(b({ repetir: 'mensal' }), as('22:30'), as('22:00')))).toBe(
      '2027-01-16T01:00:00.000Z',
    );
  });
  it('uma vez só: depois de rodar, acabou', () => {
    expect(proximaVez(b({ repetir: 'uma_vez' }), as('23:00'), as('22:00'))).toBeNull();
  });
});

it('textos do cartão: cada filtro por extenso', () => {
  expect(quandoEmTexto(b({ dias: [1, 4, 5] }))).toBe('Toda semana, segunda, quinta e sexta, 22h');
  expect(quandoEmTexto(b({ repetir: 'diaria', hora: 8 }))).toBe('Todo dia útil, 8h');
  const x = b({ devedores: ['inss', 'alagoas'], assuntos: [], tribunais: ['TJSP', 'TRF5'] });
  expect(filtrosEmTexto(x).map((f) => f.valor)).toEqual([
    'INSS e Estado de Alagoas',
    'Todos',
    'TJSP e TRF5',
    'Todas',
    'a partir de R$ 100.000',
  ]);
});
