import { registrarErroDoNavegador } from './navegador-actions';

/**
 * Chamado pelas telas de erro (`app/global-error.tsx` e
 * `app/(dashboard)/error.tsx`) quando aparecem.
 *
 * Erro com `digest` veio do servidor: o `instrumentation.ts` já registrou lá,
 * com a mensagem verdadeira (aqui ela chega trocada por um texto genérico).
 * Mandar de novo só contaria duas vezes.
 *
 * Por aba: cada mensagem vai uma vez só, e no máximo 5 no total. Uma tela que
 * quebra em laço não vira uma enxurrada de chamadas.
 */
const MAXIMO_POR_ABA = 5;
const enviados = new Set<string>();

export function avisarErroDoNavegador(erro: Error & { digest?: string }): void {
  try {
    if (process.env.NODE_ENV !== 'production') return;
    if (!erro || erro.digest) return;

    const nome = erro.name && erro.name !== 'Error' ? `${erro.name}: ` : '';
    const mensagem = `${nome}${erro.message || '(sem mensagem)'}`.slice(0, 2000);
    if (enviados.has(mensagem) || enviados.size >= MAXIMO_POR_ABA) return;
    enviados.add(mensagem);

    registrarErroDoNavegador({ mensagem, rota: window.location.pathname }).catch(() => {});
  } catch {
    // Nunca derruba a tela de erro.
  }
}
