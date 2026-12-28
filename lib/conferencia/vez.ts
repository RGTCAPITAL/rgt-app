import { randomUUID } from 'node:crypto';
import { createServiceClient } from '@/lib/supabase/service';

type Vez = { dono: string | null; ate: string };

/** Começo do dono quando a vez é de uma rotina de fora, e não da conferência. */
const DE_FORA = 'd1a10000';
const LIVRE: Vez = { dono: null, ate: new Date(0).toISOString() };

/**
 * Segura a vez do Diário enquanto outra rotina o usa. O Diário aceita umas 18
 * consultas por minuto no total: com uma lista grande sendo conferida ao mesmo
 * tempo, as duas levariam recusa. A conferência percebe que perdeu a vez no
 * próximo precatório, para, e o relógio do banco a religa depois.
 *
 * Duas rotinas de fora ao mesmo tempo (alguém busca um nome durante o
 * acompanhamento da manhã): a que chegou depois devolve a vez à outra, para a
 * conferência não voltar no meio. No pior caso a conferência espera 5 minutos.
 * O descanso da conferência (sem dono, com hora marcada) também é devolvido.
 *
 * Nunca atrapalha quem chamou: sem a tabela (antes da migration 074) ou com
 * erro, segue como se nada fosse. Se o servidor cair, a vez vence sozinha.
 */
export async function comDiarioSoMeu<T>(tarefa: () => Promise<T>): Promise<T> {
  const eu = DE_FORA + randomUUID().slice(DE_FORA.length);
  const antes = await ler();
  await gravar({ dono: eu, ate: new Date(Date.now() + 5 * 60_000).toISOString() });
  try {
    return await tarefa();
  } finally {
    const vale = antes && Date.parse(antes.ate) > Date.now();
    const devolve = vale && (antes.dono === null || antes.dono.startsWith(DE_FORA));
    await gravar(devolve ? antes : LIVRE, eu);
  }
}

async function ler(): Promise<Vez | null> {
  try {
    const { data } = await createServiceClient()
      .from('conferencia_vez')
      .select('dono, ate')
      .eq('id', 1)
      .maybeSingle<Vez>();
    return data;
  } catch {
    return null;
  }
}

async function gravar(vez: Vez, soSeFor?: string) {
  try {
    const q = createServiceClient().from('conferencia_vez').update(vez).eq('id', 1);
    await (soSeFor ? q.eq('dono', soSeFor) : q);
  } catch (e) {
    console.error('[conferencia] vez do Diário:', e instanceof Error ? e.message : e);
  }
}
