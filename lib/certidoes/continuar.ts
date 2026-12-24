/**
 * O servidor chama a si mesmo para continuar esperando um órgão lento. Só em
 * produção: o endereço vem da Vercel (nunca do pedido de alguém), porque a
 * chamada leva o segredo das rotinas. Sem ele, a busca continua quando alguém
 * abrir a operação.
 */

/** Com a primeira espera, passa dos 20 minutos em que a consulta desiste sozinha. */
export const MAX_VOLTAS = 6;

export async function pedirContinuacao(lote: string, volta: number): Promise<void> {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const segredo = process.env.CRON_SECRET;
  if (!host || !segredo || volta > MAX_VOLTAS) return;
  // Duas tentativas: se nenhuma pega, a espera só continua com alguém na tela.
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      const r = await fetch(`https://${host}/api/cron/certidoes`, {
        method: 'POST',
        headers: { authorization: `Bearer ${segredo}`, 'content-type': 'application/json' },
        body: JSON.stringify({ lote, volta }),
        signal: AbortSignal.timeout(10_000),
        redirect: 'error',
        cache: 'no-store',
      });
      if (r.ok) return;
      console.error('[certidoes] a continuação não começou:', r.status);
    } catch (e) {
      console.error('[certidoes] a continuação não começou:', e instanceof Error ? e.name : 'erro');
    }
  }
}
