import { z } from 'zod';

import { ASSUNTOS, type Assunto } from '@/lib/djen/assunto';
import { SIGLAS_VALIDAS } from '@/lib/djen/tribunais';

/**
 * Busca programada (pedido do Renato, áudios de 18/12/2026; página decidida
 * pelo Mateo no mesmo dia): a pessoa escolhe o que procurar, quantos, quando e
 * quanto a IA pode gastar. Aqui só o que é puro: campos, validação e a conta
 * de quando roda. A tela e o servidor usam o mesmo.
 */

export const DEVEDORES = [
  { key: 'inss', rotulo: 'INSS' },
  { key: 'uniao', rotulo: 'União' },
  { key: 'federal', rotulo: 'Qualquer federal' },
  { key: 'alagoas', rotulo: 'Estado de Alagoas' },
] as const;
export type Devedor = (typeof DEVEDORES)[number]['key'];

export const FASES = [
  { key: 'todas', rotulo: 'As duas' },
  { key: 'precatorio', rotulo: 'Já é precatório' },
  { key: 'a_expedir', rotulo: 'Ainda vai virar' },
] as const;

export const REPETICOES = [
  { key: 'uma_vez', rotulo: 'Uma vez só', dias: 0 },
  { key: 'semanal', rotulo: 'Toda semana', dias: 7 },
  { key: 'quinzenal', rotulo: 'A cada 15 dias', dias: 14 },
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

/** A olhada grátis no Diário faz uns 18 processos por minuto: 10 mil levam mais de 9 horas. */
export const MAX_PROCESSOS = 10_000;

const chaves = <T extends { key: string }>(l: readonly T[]) =>
  l.map((x) => x.key) as [T['key'], ...T['key'][]];

export const buscaSchema = z
  .strictObject({
    nome: z.string().trim().min(3, 'Dê um nome para a busca.').max(80, 'Use um nome mais curto.'),
    devedor: z.enum(chaves(DEVEDORES)),
    assunto: z.enum(chaves(ASSUNTOS)).nullable(),
    tribunais: z
      .array(z.string().refine((t) => SIGLAS_VALIDAS.has(t), 'Tribunal desconhecido.'))
      .max(SIGLAS_VALIDAS.size),
    fase: z.enum(chaves(FASES)),
    valorMinimo: z.number().min(0).max(100_000_000).nullable(),
    quantos: z
      .number()
      .int()
      .min(1, 'Diga quantos processos.')
      .max(MAX_PROCESSOS, `No máximo ${MAX_PROCESSOS.toLocaleString('pt-BR')} por vez.`),
    repetir: z.enum(chaves(REPETICOES)),
    diaDaSemana: z.number().int().min(0).max(6),
    hora: z.number().int().min(0).max(23),
    limiteReais: z
      .number()
      .min(0, 'O limite não pode ser negativo.')
      .max(5_000, 'O limite por vez é de até R$ 5.000,00.')
      // Uma leitura reserva até US$ 0,60: com menos que isso nenhuma começa.
      .refine((v) => v === 0 || v >= 5, 'Use 0 (só separar, sem a IA ler) ou pelo menos R$ 5,00.'),
  })
  .refine((b) => b.devedor !== 'alagoas' || b.fase !== 'a_expedir', {
    path: ['fase'],
    message: 'Do Estado de Alagoas a RGT só compra precatório já expedido.',
  })
  .refine((b) => b.devedor !== 'alagoas' || b.tribunais.every((t) => t === 'TJAL'), {
    path: ['tribunais'],
    message: 'Dívida do Estado de Alagoas corre no TJAL.',
  });
export type Busca = z.infer<typeof buscaSchema>;

/** Brasília não tem horário de verão desde 2019. */
const FUSO_MS = 3 * 3600_000;
const DIA_MS = 24 * 3600_000;

/**
 * Quando roda depois de `depoisDe`. Semanal e quinzenal contam da vez marcada
 * (`anterior`), não da hora em que rodou: atraso de uma noite não empurra as
 * seguintes. Vez perdida com o servidor desligado é pulada, não acumula.
 */
export function proximaVez(
  b: Pick<Busca, 'repetir' | 'diaDaSemana' | 'hora'>,
  depoisDe: Date,
  anterior: Date | null = null,
): Date | null {
  const passo = REPETICOES.find((r) => r.key === b.repetir)!.dias * DIA_MS;
  if (anterior) {
    if (passo === 0) return null;
    const atraso = depoisDe.getTime() - anterior.getTime();
    const passos = Math.max(1, Math.floor(atraso / passo) + 1);
    return new Date(anterior.getTime() + passos * passo);
  }
  const local = new Date(depoisDe.getTime() - FUSO_MS);
  const alvo = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), b.hora);
  const faltam = (b.diaDaSemana - local.getUTCDay() + 7) % 7;
  let quando = alvo + faltam * DIA_MS + FUSO_MS;
  if (quando <= depoisDe.getTime()) quando += 7 * DIA_MS;
  return new Date(quando);
}

/** "Toda sexta, 22h" */
export function quandoEmTexto(b: Pick<Busca, 'repetir' | 'diaDaSemana' | 'hora'>): string {
  const dia = DIAS_DA_SEMANA[b.diaDaSemana];
  const todo = b.diaDaSemana === 0 || b.diaDaSemana === 6 ? 'Todo' : 'Toda';
  if (b.repetir === 'semanal') return `${todo} ${dia}, ${b.hora}h`;
  if (b.repetir === 'quinzenal') return `A cada 15 dias, ${dia}, ${b.hora}h`;
  return `Uma vez, ${dia}, ${b.hora}h`;
}

/** "INSS · Auxílio-acidente · TJSP e mais 2 · a partir de R$ 100.000" */
export function filtrosEmTexto(
  b: Pick<Busca, 'devedor' | 'assunto' | 'tribunais' | 'fase' | 'valorMinimo'>,
): string {
  const t = b.tribunais;
  return [
    DEVEDORES.find((d) => d.key === b.devedor)!.rotulo,
    b.assunto && ASSUNTOS.find((a) => a.key === b.assunto)!.rotulo,
    t.length === 0
      ? 'Todos os tribunais'
      : t.length <= 2
        ? t.join(' e ')
        : `${t[0]} e mais ${t.length - 1}`,
    b.fase !== 'todas' && FASES.find((f) => f.key === b.fase)!.rotulo,
    b.valorMinimo && `a partir de R$ ${b.valorMinimo.toLocaleString('pt-BR')}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export type { Assunto };
