import type { SupabaseClient } from '@supabase/supabase-js';

import { buscarContato, credilinkConfigurada, type ResultadoBusca } from './buscar';

/** Não busca de novo um processo que já teve busca nesse prazo. */
const DIAS_SEM_REBUSCAR = 30;

export type ContatoAutomatico = {
  numero: string;
  buscaPor: string | null;
  cpfOrigem: string | null;
  encontrado: boolean;
  telefones: number;
  whatsapp: boolean;
  obito: string | null;
  motivo: string | null;
  erro: string | null;
};

export function contatoAutomaticoLigado(): boolean {
  return credilinkConfigurada() && process.env.CONTATO_AUTOMATICO !== '0';
}

/**
 * Depois da leitura da IA: cada processo que ela marcou "Vale ligar" ganha a
 * busca de contato (CPF do Diário ou do tribunal já pago; sem CPF, pelo nome,
 * marcado como "a confirmar"). Um de cada vez: a Credilink responde em ~1,3 s.
 */
export async function contatoDosBons(
  sb: SupabaseClient,
  numeros: string[],
): Promise<ContatoAutomatico[]> {
  const saida: ContatoAutomatico[] = [];
  const desde = new Date(Date.now() - DIAS_SEM_REBUSCAR * 86_400_000).toISOString();
  for (const bruto of numeros) {
    const numero = bruto.replace(/\D/g, '');
    const { data: proc } = await sb
      .from('prospeccao_precatorios')
      .select('id, numero_processo, cedente_nome_provavel')
      .eq('numero_processo', numero)
      .maybeSingle<{ id: string; numero_processo: string; cedente_nome_provavel: string | null }>();
    if (!proc?.cedente_nome_provavel) {
      saida.push({
        numero,
        buscaPor: null,
        cpfOrigem: null,
        encontrado: false,
        telefones: 0,
        whatsapp: false,
        obito: null,
        motivo: 'sem nome do credor',
        erro: null,
      });
      continue;
    }
    const { count } = await sb
      .from('contato_buscas')
      .select('id', { count: 'exact', head: true })
      .eq('prospeccao_id', proc.id)
      .gte('created_at', desde);
    if ((count ?? 0) > 0) continue;

    const { data: pubs } = await sb
      .from('djen_publicacoes')
      .select('texto')
      .eq('numero_processo', numero)
      .limit(20);
    const texto = (pubs ?? []).map((p: { texto: string | null }) => p.texto ?? '').join('\n');

    const r: ResultadoBusca = await buscarContato(sb, {
      prospeccaoId: proc.id,
      nome: proc.cedente_nome_provavel,
      numeroProcesso: numero,
      textoDiario: texto || null,
      criadoPor: null,
      // "Vale ligar" sem CPF no Diário: paga a consulta do tribunal (teto do dia
      // da Judit) pra não ligar pra homônimo achado só pelo nome.
      pagarJudit: true,
    });
    saida.push(
      r.ok
        ? {
            numero,
            buscaPor: r.buscaPor,
            cpfOrigem: r.cpfOrigem,
            encontrado: r.encontrado,
            telefones: r.contato?.telefones.filter((t) => t.doCredor).length ?? 0,
            whatsapp: Boolean(r.contato?.telefones.some((t) => t.doCredor && t.whatsapp)),
            obito: r.contato?.obito ?? null,
            motivo: r.motivo,
            erro: null,
          }
        : {
            numero,
            buscaPor: null,
            cpfOrigem: null,
            encontrado: false,
            telefones: 0,
            whatsapp: false,
            obito: null,
            motivo: null,
            erro: r.erro,
          },
    );
  }
  return saida;
}
