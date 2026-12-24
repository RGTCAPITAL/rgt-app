import { after } from 'next/server';
import { createServiceClient } from '@/lib/supabase/service';
import * as directdata from './directdata';
import { recolher } from './puxar';

/**
 * Procura as respostas que faltam (é de graça) depois de responder à pessoa.
 * Cobre o servidor que parou no meio: quem abre ou clica faz a espera andar.
 */
export function buscarDepois(operacaoId: string) {
  after(async () => {
    try {
      await recolher(createServiceClient(), { operacaoId }, directdata, 45_000);
    } catch (e) {
      console.error('[certidoes] acompanhar:', e instanceof Error ? e.message : e);
    }
  });
}
