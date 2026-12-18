import { z } from 'zod';

import { ASSUNTOS, type Assunto } from '@/lib/djen/assunto';
import { SIGLAS_VALIDAS } from '@/lib/djen/tribunais';
import type { Fase } from '@/lib/triagem/olhada';

/**
 * Busca programada (pedido do Renato, áudios de 18/12/2026; página decidida
 * pelo Mateo no mesmo dia): a pessoa escolhe o que procurar, quantos e quando.
 * Cada filtro aceita vários. Custo de IA não aparece em tela nenhuma (Mateo,
 * 18/12). Aqui só o que é puro: campos, validação e a conta de quando roda. A
 * tela e o servidor usam o mesmo.
 */

/**
 * Quem deve. Todo processo que a RGT compra cai em exatamente um (devedorDe, em
 * rodar.ts): nenhum some da busca por falta de opção. Município e outros
 * estados ficam de fora porque a RGT não compra (Renato, 17/12/2026).
 */
export const DEVEDORES = [
  { key: 'inss', grupo: 'Federal', rotulo: 'INSS' },
  { key: 'uniao', grupo: 'Federal', rotulo: 'União (AGU, Fazenda Nacional, ministérios)' },
  { key: 'correios', grupo: 'Federal', rotulo: 'Correios' },
  { key: 'ensino', grupo: 'Federal', rotulo: 'Universidades e institutos federais' },
  {
    key: 'outros_federais',
    grupo: 'Federal',
    rotulo: 'Outros órgãos federais (INCRA, IBAMA, FUNASA, DNIT...)',
  },
  { key: 'alagoas', grupo: 'Estadual', rotulo: 'Estado de Alagoas' },
  { key: 'nao_identificado', grupo: 'Sem essa informação', rotulo: 'Devedor não identificado' },
] as const;
export type Devedor = (typeof DEVEDORES)[number]['key'];

export const FASES = [
  { key: 'precatorio', rotulo: 'Precatório já pedido ao tribunal' },
  { key: 'calculo', rotulo: 'Valor aprovado, falta pedir o precatório' },
  { key: 'cobranca', rotulo: 'Em cobrança (cumprimento de sentença)' },
  { key: 'sentenca', rotulo: 'Ainda na sentença' },
] as const satisfies readonly { key: Fase; rotulo: string }[];

export const SEM_ASSUNTO = 'nao_identificado';
export const ASSUNTOS_DA_BUSCA = [
  ...ASSUNTOS,
  { key: SEM_ASSUNTO, grupo: 'Sem essa informação', rotulo: 'Assunto não identificado' },
] as const;

/** `semanas`: de quantas em quantas. Dia útil ignora os dias escolhidos. */
export const REPETICOES = [
  { key: 'uma_vez', rotulo: 'Uma vez só', semanas: 1 },
  { key: 'diaria', rotulo: 'Todo dia útil', semanas: 1 },
  { key: 'semanal', rotulo: 'Toda semana', semanas: 1 },
  { key: 'quinzenal', rotulo: 'A cada 15 dias', semanas: 2 },
  { key: 'mensal', rotulo: 'A cada 4 semanas', semanas: 4 },
] as const;
export type Repeticao = (typeof REPETICOES)[number]['key'];

export const DIAS_DA_SEMANA = [
  'domingo',
  'segunda',
  'terça',
  'quarta',
  'quinta',
  'sexta',
  'sábado',
] as const;
const DIAS_UTEIS = [1, 2, 3, 4, 5];

/** A olhada grátis no Diário faz uns 18 processos por minuto: 10 mil levam mais de 9 horas. */
export const MAX_PROCESSOS = 10_000;

const chaves = <T extends { key: string }>(l: readonly T[]) =>
  l.map((x) => x.key) as [T['key'], ...T['key'][]];

const soAlagoas = (b: { devedores: readonly Devedor[] }) =>
  b.devedores.length === 1 && b.devedores[0] === 'alagoas';

const varios = <T extends string>(l: [T, ...T[]]) =>
  z
    .array(z.enum(l))
    .max(l.length)
    .transform((v) => [...new Set(v)]);

/** Lista vazia = todos. */
export const buscaSchema = z
  .strictObject({
    nome: z.string().trim().min(3, 'Dê um nome para a busca.').max(80, 'Use um nome mais curto.'),
    devedores: varios(chaves(DEVEDORES)),
    assuntos: varios(chaves(ASSUNTOS_DA_BUSCA)),
    tribunais: z
      .array(z.string().refine((t) => SIGLAS_VALIDAS.has(t), 'Tribunal desconhecido.'))
      .max(SIGLAS_VALIDAS.size),
    fases: varios(chaves(FASES)),
    valorMinimo: z.number().min(0).max(100_000_000).nullable(),
    valorMaximo: z.number().min(0).max(100_000_000).nullable(),
    quantos: z
      .number()
      .int()
      .min(1, 'Diga quantos processos.')
      .max(MAX_PROCESSOS, `No máximo ${MAX_PROCESSOS.toLocaleString('pt-BR')} por vez.`),
    repetir: z.enum(chaves(REPETICOES)),
    dias: z
      .array(z.number().int().min(0).max(6))
      .min(1, 'Escolha pelo menos um dia.')
      .max(7)
      .transform((v) => [...new Set(v)].sort()),
    hora: z.number().int().min(0).max(23),
  })
  .refine((b) => b.repetir !== 'uma_vez' || b.dias.length === 1, {
    path: ['dias'],
    message: 'Para rodar uma vez só, escolha um dia.',
  })
  .refine(
    (b) => b.valorMinimo === null || b.valorMaximo === null || b.valorMinimo <= b.valorMaximo,
    { path: ['valorMaximo'], message: 'O valor "até" é menor que o valor "a partir de".' },
  )
  .refine((b) => !soAlagoas(b) || b.fases.length === 0 || b.fases.includes('precatorio'), {
    path: ['fases'],
    message: 'Do Estado de Alagoas a RGT só compra precatório já pedido.',
  });
export type Busca = z.infer<typeof buscaSchema>;

/** Brasília não tem horário de verão desde 2019. */
const FUSO_MS = 3 * 3600_000;
const DIA_MS = 24 * 3600_000;

/** Domingo da semana, em dias desde 1970 (que começou numa quinta). */
const semanaDe = (dia: number) => Math.floor((dia + 4) / 7);

/**
 * Quando roda depois de `depoisDe`. As de várias semanas contam da semana
 * marcada (`anterior`), não da hora em que rodou: atraso de uma noite não
 * empurra as seguintes. Vez perdida com o servidor desligado é pulada.
 */
export function proximaVez(
  b: Pick<Busca, 'repetir' | 'dias' | 'hora'>,
  depoisDe: Date,
  anterior: Date | null = null,
): Date | null {
  if (anterior && b.repetir === 'uma_vez') return null;
  const dias = b.repetir === 'diaria' ? DIAS_UTEIS : b.dias;
  const passo = REPETICOES.find((r) => r.key === b.repetir)!.semanas;
  const diaLocal = (d: Date) => Math.floor((d.getTime() - FUSO_MS) / DIA_MS);
  const hoje = diaLocal(depoisDe);
  const base = anterior && semanaDe(diaLocal(anterior));
  for (let dia = hoje; dia <= hoje + 7 * (passo + 1); dia++) {
    if (!dias.includes((((dia + 4) % 7) + 7) % 7)) continue;
    if (base !== null && (semanaDe(dia) - base) % passo !== 0) continue;
    const quando = new Date(dia * DIA_MS + b.hora * 3600_000 + FUSO_MS);
    if (quando > depoisDe) return quando;
  }
  return null;
}

const juntar = (l: string[]) =>
  l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} e ${l.at(-1)}`;

/** "Toda semana, segunda e quinta, 22h" */
export function quandoEmTexto(b: Pick<Busca, 'repetir' | 'dias' | 'hora'>): string {
  const quando = REPETICOES.find((r) => r.key === b.repetir)!.rotulo;
  const dias = b.repetir === 'diaria' ? '' : `, ${juntar(b.dias.map((d) => DIAS_DA_SEMANA[d]))}`;
  return `${quando}${dias}, ${b.hora}h`;
}

const rotulos = (opcoes: readonly { key: string; rotulo: string }[], escolhidos: string[]) =>
  opcoes.filter((o) => escolhidos.includes(o.key)).map((o) => o.rotulo);

/** Os filtros por extenso, um por linha: no cartão dá para conferir todos. */
export function filtrosEmTexto(
  b: Pick<Busca, 'devedores' | 'assuntos' | 'tribunais' | 'fases' | 'valorMinimo' | 'valorMaximo'>,
): { rotulo: string; valor: string }[] {
  const reais = (v: number) => `R$ ${v.toLocaleString('pt-BR')}`;
  const valor = [
    b.valorMinimo && `a partir de ${reais(b.valorMinimo)}`,
    b.valorMaximo && `até ${reais(b.valorMaximo)}`,
  ].filter(Boolean);
  return [
    { rotulo: 'Quem deve', valor: juntar(rotulos(DEVEDORES, b.devedores)) || 'Todos' },
    { rotulo: 'Assunto', valor: juntar(rotulos(ASSUNTOS_DA_BUSCA, b.assuntos)) || 'Todos' },
    { rotulo: 'Tribunal', valor: juntar(b.tribunais) || 'Todos' },
    { rotulo: 'Fase', valor: juntar(rotulos(FASES, b.fases)) || 'Todas' },
    { rotulo: 'Valor', valor: valor.join(' ') || 'Qualquer' },
  ];
}

export type { Assunto };
