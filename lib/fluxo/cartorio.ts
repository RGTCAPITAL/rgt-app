/**
 * Data e hora do cartório (etapa Cartório da operação).
 *
 * O campo da tela é um datetime-local: "aaaa-mm-ddThh:mm", sem fuso. A RGT
 * marca cartório em Maceió/Recife, então o valor é lido no horário de
 * Brasília (-03:00, sem horário de verão desde 2019).
 *
 * Achado 20 do teste de 22/12/2026: "Marcar cartório" aceitou uma data de
 * ontem e a tarefa já nasceu vencida. A tela e o servidor usam as mesmas
 * funções daqui para recusar data e hora que já passaram.
 */
import { hojeEmSaoPaulo } from '@/lib/datas';

const FORMATO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const TRES_HORAS_MS = 3 * 3600 * 1000;

/**
 * O instante do cartório, ou null se o texto não é uma data e hora de verdade.
 *
 * Confere a volta: o `Date` do JavaScript aceita "30/02" e "24:00" e empurra
 * para o dia seguinte sem avisar.
 */
export function instanteCartorio(quando: string): Date | null {
  if (!FORMATO.test(quando)) return null;
  const d = new Date(`${quando}:00-03:00`);
  if (Number.isNaN(d.getTime())) return null;
  const volta = new Date(d.getTime() - TRES_HORAS_MS).toISOString().slice(0, 16);
  return volta === quando ? d : null;
}

/** true quando a data e a hora escolhidas já passaram. Texto inválido: false. */
export function cartorioNoPassado(quando: string, agoraMs: number): boolean {
  const d = instanteCartorio(quando);
  return d !== null && d.getTime() < agoraMs;
}

/**
 * O que dizer quando a data ou a hora já passou, ou null se está tudo certo.
 * Se o dia é hoje, o problema é a hora: "a partir de hoje" não ajudaria.
 */
export function erroDataCartorio(quando: string, agoraMs: number): string | null {
  if (!cartorioNoPassado(quando, agoraMs)) return null;
  return quando.slice(0, 10) === hojeEmSaoPaulo(new Date(agoraMs))
    ? 'Essa hora já passou. Escolha uma hora mais tarde.'
    : 'Escolha uma data a partir de hoje.';
}

/**
 * O `min` do campo: meia-noite de hoje. O calendário bloqueia os dias que
 * passaram; a hora que já passou hoje é barrada no clique e no servidor.
 * Por dia, e não por minuto, para o servidor e o navegador desenharem o
 * mesmo campo.
 */
export function minimoDoCampo(hojeIso: string): string {
  return `${hojeIso}T00:00`;
}
