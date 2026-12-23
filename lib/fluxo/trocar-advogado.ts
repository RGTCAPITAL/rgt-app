/**
 * O que muda quando a gestão troca o advogado de uma operação em DD Jurídica
 * (achado 1b do teste de 22/12/2026). Puro: a server action confere quem pode
 * e grava. Etapa, aceite e pareceres não mudam.
 */
import { comAdvogado, TAREFA, type ContextoFluxo } from './passagens';

export type Troca =
  | { ok: false; error: string }
  | {
      ok: true;
      /** Com quem a operação fica. Omitido = continua com o estagiário. */
      responsavel?: string;
      concluir: string[];
      /** Cria já a tarefa do parecer (e o aviso no sino) para o novo advogado. */
      avisarAgora: boolean;
    };

export function trocaDeAdvogado(
  c: ContextoFluxo,
  novoId: string,
  /** A conta escolhida, se existe e está ativa. */
  novo: { perfil: string } | null,
): Troca {
  if (novoId === c.juridicoId)
    return { ok: false, error: 'A operação já está com este advogado. Escolha outro.' };
  if (novo?.perfil !== 'juridico') return { ok: false, error: 'Escolha um advogado do jurídico.' };

  if (comAdvogado(c))
    return {
      ok: true,
      responsavel: novoId,
      concluir: [TAREFA.parecerJuridico, TAREFA.respostaAoJuridico],
      avisarAgora: true,
    };
  // Devolvida: continua com o estagiário, e a resposta dele já vai (e avisa) o novo.
  return { ok: true, concluir: [TAREFA.parecerJuridico], avisarAgora: false };
}
