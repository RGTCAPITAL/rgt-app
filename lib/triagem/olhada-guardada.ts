import type { SupabaseClient } from '@supabase/supabase-js';

import { assuntosDoProcesso, type Assunto } from '@/lib/djen/assunto';
import { buscarPorCnj } from '@/lib/djen/client';
import { normalizarCnj } from '@/lib/djen/mappers';
import { FASES_DA_OLHADA, faseDoTexto, olhar, type Fase, type Nivel, type Olhada } from './olhada';

/**
 * A olhada grátis guardada no Banco (migration 067): o nível, o motivo e o
 * assunto do processo. Guardar evita perguntar de novo ao Diário, que só
 * aceita umas 18 consultas por minuto, e é o que deixa a busca programada
 * filtrar por assunto.
 */

/** As colunas da 067. Opcionais: quem não as pediu na consulta não as tem. */
export type ColunasOlhada = {
  assuntos?: string[] | null;
  olhada_nivel?: number | null;
  olhada_motivo?: string | null;
  olhada_em?: string | null;
};
export const CAMPOS_OLHADA = 'assuntos, olhada_nivel, olhada_motivo, olhada_em';

export type OlhadaGuardada = Olhada & { assuntos: Assunto[] };

/** Depois disso pode ter saído o cálculo ou o ofício: olha de novo. */
export const OLHADA_VALE_MS = 3 * 24 * 3600_000;

/** A regra da olhada mudou aqui (já pago, espera a conta). Mudou de novo? Atualize. */
const REGRA_DESDE = Date.parse('2026-12-18T21:00:00-03:00');

/** A olhada que já está no Banco, se ainda vale. */
export function olhadaDaLinha(l: ColunasOlhada, agora: number): OlhadaGuardada | null {
  if (!l.olhada_em || !l.olhada_nivel) return null;
  const em = Date.parse(l.olhada_em);
  if (em < REGRA_DESDE || agora - em >= OLHADA_VALE_MS) return null;
  return {
    nivel: l.olhada_nivel as Nivel,
    motivo: l.olhada_motivo ?? '',
    assuntos: (l.assuntos ?? []) as Assunto[],
  };
}

/** Em que pé está, segundo a olhada. null = o Diário não tem nada do processo. */
export const faseDaOlhada = (o: Pick<Olhada, 'motivo'>): Fase | null =>
  (Object.keys(FASES_DA_OLHADA) as Fase[]).find((f) => o.motivo.includes(FASES_DA_OLHADA[f])) ??
  null;

/** O maior valor que a olhada citou no motivo, ou null se o texto não diz. */
export function valorCitado(o: Pick<Olhada, 'motivo'>): number | null {
  const m = /R\$\s?([\d.]+)/.exec(o.motivo);
  return m ? Number(m[1].replace(/\./g, '')) : null;
}

/** Grátis: olha no Diário e guarda. null = o Diário não respondeu (nada é guardado). */
export async function olharEGuardar(
  sb: SupabaseClient,
  p: { id: string; numero: string; deAlagoas: boolean },
): Promise<OlhadaGuardada | null> {
  let o: OlhadaGuardada;
  try {
    const pubs = await buscarPorCnj(normalizarCnj(p.numero));
    const { nivel, motivo } = olhar(pubs, p.deAlagoas);
    const fase = FASES_DA_OLHADA[faseDoTexto(pubs)];
    const falta = pubs.length > 0 && !motivo.includes(fase);
    o = {
      nivel,
      motivo: falta ? `${motivo} · ${fase}` : motivo,
      assuntos: assuntosDoProcesso(pubs),
    };
  } catch (e) {
    console.error('[olhada] Diário não respondeu:', e instanceof Error ? e.message : e);
    return null;
  }
  const { error } = await sb
    .from('prospeccao_precatorios')
    .update({
      assuntos: o.assuntos,
      olhada_nivel: o.nivel,
      olhada_motivo: o.motivo,
      olhada_em: new Date().toISOString(),
    })
    .eq('id', p.id);
  // A olhada vale mesmo sem gravar: só vai ser refeita na próxima vez.
  if (error) console.error('[olhada] não guardou:', error.message);
  return o;
}
