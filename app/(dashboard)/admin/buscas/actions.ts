'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { exigirPerfil } from '@/lib/auth/roles';
import { buscaSchema, proximaVez } from '@/lib/busca-programada/busca';
import { createServiceClient } from '@/lib/supabase/service';

/**
 * Criar, pausar e excluir buscas programadas. Nada aqui gasta: quem gasta é a
 * rotina (/api/cron/buscas), na hora marcada e dentro do limite da busca.
 *
 * Só admin e gestão. A tabela não aceita escrita direta do usuário (067), por
 * isso a service role depois de conferir o perfil.
 */

type Resposta = { ok: true } | { ok: false; error: string };

export async function criarBusca(entrada: unknown): Promise<Resposta> {
  const auth = await exigirPerfil(['admin', 'gestao']);
  if (!auth.ok) return { ok: false, error: auth.error };
  const lida = buscaSchema.safeParse(entrada);
  if (!lida.success)
    return { ok: false, error: lida.error.issues[0]?.message ?? 'Confira os campos.' };

  const { error } = await createServiceClient()
    .from('buscas_programadas')
    .insert({
      nome: lida.data.nome,
      campos: lida.data,
      proxima_em: proximaVez(lida.data, new Date())!.toISOString(),
      criado_por: auth.userId,
    });
  if (error) {
    console.error('[buscas] criar:', error.message);
    return { ok: false, error: 'Não foi possível criar a busca.' };
  }
  revalidatePath('/admin/buscas');
  return { ok: true };
}

export async function ligarBusca(id: string, ativa: boolean): Promise<Resposta> {
  const auth = await exigirPerfil(['admin', 'gestao']);
  if (!auth.ok) return { ok: false, error: auth.error };
  if (!z.uuid().safeParse(id).success || typeof ativa !== 'boolean')
    return { ok: false, error: 'Busca não encontrada.' };

  const sb = createServiceClient();
  const { data: busca } = await sb
    .from('buscas_programadas')
    .select('campos, proxima_em')
    .eq('id', id)
    .maybeSingle<{ campos: unknown; proxima_em: string | null }>();
  if (!busca) return { ok: false, error: 'Busca não encontrada.' };

  const mudanca: { ativa: boolean; updated_at: string; proxima_em?: string } = {
    ativa,
    updated_at: new Date().toISOString(),
  };
  // Religada depois da hora: espera a próxima vez em vez de rodar na hora.
  const campos = buscaSchema.safeParse(busca.campos);
  const agora = new Date();
  if (ativa && campos.success && busca.proxima_em && new Date(busca.proxima_em) <= agora) {
    const proxima =
      proximaVez(campos.data, agora, new Date(busca.proxima_em)) ?? proximaVez(campos.data, agora);
    mudanca.proxima_em = proxima!.toISOString();
  }
  const { error } = await sb.from('buscas_programadas').update(mudanca).eq('id', id);
  if (error) {
    console.error('[buscas] ligar:', error.message);
    return { ok: false, error: 'Não foi possível mudar a busca.' };
  }
  revalidatePath('/admin/buscas');
  return { ok: true };
}

/** Apaga a busca e os números dela. Os processos que ela trouxe continuam no Banco. */
export async function excluirBusca(id: string): Promise<Resposta> {
  const auth = await exigirPerfil(['admin', 'gestao']);
  if (!auth.ok) return { ok: false, error: auth.error };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: 'Busca não encontrada.' };
  const { error } = await createServiceClient().from('buscas_programadas').delete().eq('id', id);
  if (error) {
    console.error('[buscas] excluir:', error.message);
    return { ok: false, error: 'Não foi possível excluir a busca.' };
  }
  revalidatePath('/admin/buscas');
  return { ok: true };
}
