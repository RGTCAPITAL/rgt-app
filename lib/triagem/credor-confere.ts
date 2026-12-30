/**
 * O nome do Banco e o credor que a IA leu são a mesma pessoa?
 *
 * O nome do Banco vem de uma regra que lê o rótulo do Diário; a IA lê o
 * processo inteiro e responde quem é o credor. São duas fontes independentes, e
 * ninguém comparava: em 30/12 havia advogado gravado como credor em processo que
 * a IA já tinha lido com o nome certo. Diferentes, ninguém liga: uma pessoa vê.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { mesmoNome, nomeParaCredilink } from '@/lib/contato/nomes';
import type { Leitura } from './analisar';
import type { ResultadoTriagem } from './schema';

/** Daqui pra frente o texto da IA já fala de outra pessoa, não do credor. */
const RE_OUTRA_PESSOA =
  /[,;(-]?\s*\b(?:representad[oa]|assistid[oa]|sucedid[oa]|substitu[ií]d[oa]|advogad[oa]|procurador[a]?|curador[a]?|tutor[a]?|representante|genitor[a]?|por (?:seu|sua))\b.*$/i;
/** "Herdeiros de", "Espólio de": o crédito é da pessoa que vem depois. */
const RE_ANTES_DO_NOME =
  /^\s*(?:esp[óo]lio|herdeir[oa]s?|sucessor(?:es|a)?|vi[úu]v[oa]|inventariante)(?:\s+do\s+esp[óo]lio)?\s+d[eoa]s?\s+/i;

const soONome = (nome: string) =>
  nome
    .replace(RE_OUTRA_PESSOA, ' ')
    .replace(RE_ANTES_DO_NOME, ' ')
    .replace(/\s+e\s+outr[oa]s?\b.*$/i, ' ');

/** `false` só quando dá pra dizer que são pessoas diferentes. */
export function credorConfere(
  doBanco: string | null | undefined,
  daIA: string | null | undefined,
): boolean {
  const a = soONome(doBanco ?? '');
  const b = soONome(daIA ?? '');
  if (!(doBanco ?? '').trim() || !(daIA ?? '').trim()) return true;
  const nomeA = nomeParaCredilink(a);
  return (nomeA !== '' && nomeA === nomeParaCredilink(b)) || mesmoNome(a, b);
}

const paraConferir = (r: ResultadoTriagem, motivo: string): ResultadoTriagem => ({
  ...r,
  decisao: 'CONFERIR',
  quem_resolve: 'juridico',
  gancho_para_ligacao: '',
  pendencias: [motivo, ...r.pendencias],
});

/** "Vale ligar" só fica de pé se o nome do Banco é o do credor que a IA leu. */
export function conferirCredor(r: ResultadoTriagem, doBanco: string | null): ResultadoTriagem {
  if (r.decisao !== 'BOM' || credorConfere(doBanco, r.credor)) return r;
  const outro = r.outros_credores.some((o) => o.trim() && credorConfere(doBanco, o));
  return paraConferir(
    r,
    outro
      ? `O processo tem mais de um credor. O Banco tem ${doBanco}, e o valor lido é de ${r.credor}. Confira com quem falar antes de ligar.`
      : `O Banco diz que o credor é ${doBanco}, mas a leitura do processo diz que é ${r.credor}. Confira quem é antes de ligar.`,
  );
}

/**
 * O credor da última leitura decidida deste processo, pra conferir antes de
 * gastar com telefone. Vale também pra leitura feita antes desta conferência.
 */
export async function credorDaLeitura(
  sb: SupabaseClient,
  prospeccaoId: string,
): Promise<string | null> {
  const { data, error } = await sb
    .from('processo_triagens')
    .select('credor:resultado->>credor')
    .eq('prospeccao_id', prospeccaoId)
    .not('decisao', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{ credor: string | null }>();
  if (error) throw new Error(error.message);
  return data?.credor ?? null;
}

/** Nunca lança: a leitura já foi paga e precisa ser gravada de qualquer jeito. */
export async function comCredorConferido<T extends Leitura>(
  sb: SupabaseClient,
  prospeccaoId: string,
  leitura: T,
): Promise<T> {
  if (!leitura.ok || leitura.resultado.decisao !== 'BOM') return leitura;
  const { data, error } = await sb
    .from('prospeccao_precatorios')
    .select('cedente_nome_provavel')
    .eq('id', prospeccaoId)
    .maybeSingle<{ cedente_nome_provavel: string | null }>();
  if (error) {
    console.error('[triagem] não comparou o credor:', error.message);
    return {
      ...leitura,
      resultado: paraConferir(
        leitura.resultado,
        'Não deu para comparar o credor da leitura com o do Banco. Confira o nome antes de ligar.',
      ),
    };
  }
  return {
    ...leitura,
    resultado: conferirCredor(leitura.resultado, data?.cedente_nome_provavel ?? null),
  };
}
