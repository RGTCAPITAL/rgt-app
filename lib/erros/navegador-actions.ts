'use server';

import { createClient } from '@/lib/supabase/server';
import { criarLimite, registrarErro } from './registrar';

/**
 * Erro que só aconteceu no navegador (um botão que quebrou a tela, por
 * exemplo) não passa pelo servidor, então o onRequestError não vê. A tela de
 * erro chama esta ação para registrar.
 *
 * Toda server action pode ser chamada direto por quem conhece o endereço, sem
 * passar pela tela. Por isso:
 *   - só registra para quem está logado (de fora, ninguém enche a tabela);
 *   - no máximo 20 por pessoa a cada 10 minutos, por instância;
 *   - o texto que chega é tratado como qualquer entrada: conferido, cortado e
 *     mascarado (a máscara fica no registrar).
 */
const permitir = criarLimite(20, 10 * 60_000);

export async function registrarErroDoNavegador(dados: {
  mensagem: string;
  rota: string;
}): Promise<void> {
  try {
    if (!dados || typeof dados.mensagem !== 'string' || typeof dados.rota !== 'string') return;
    const mensagem = dados.mensagem.slice(0, 2000);
    const rota = dados.rota.slice(0, 500);

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    if (!permitir(user.id)) return;

    await registrarErro({ origem: 'navegador', rota, erro: mensagem });
  } catch {
    // A tela de erro já está na frente da pessoa: esta ação não pode virar outra.
  }
}
