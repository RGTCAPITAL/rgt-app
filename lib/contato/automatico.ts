import type { SupabaseClient } from '@supabase/supabase-js';

import { credorConfirmado, credorDaLeitura } from '@/lib/triagem/credor-confere';
import {
  buscarContato,
  contatoConfigurado,
  cpfNaJudit,
  cpfNoTexto,
  fonteDoContato,
  textoDoDiario,
  type ResultadoBusca,
} from './buscar';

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
  /** O CPF faltou porque a Judit está sem saldo: insistir não adianta. */
  semSaldo?: boolean;
};

export function contatoAutomaticoLigado(): boolean {
  return contatoConfigurado() && process.env.CONTATO_AUTOMATICO !== '0';
}

/**
 * Depois da leitura da IA: cada processo que ela marcou "Vale ligar" ganha a
 * busca de contato (CPF do Diário ou do tribunal) na fonte em uso. Um de cada vez.
 * `pagarJudit: false` = sem CPF de graça, não paga a consulta do tribunal.
 */
export async function contatoDosBons(
  sb: SupabaseClient,
  numeros: string[],
  pagarJudit = true,
): Promise<ContatoAutomatico[]> {
  const saida: ContatoAutomatico[] = [];
  const desde = new Date(Date.now() - DIAS_SEM_REBUSCAR * 86_400_000).toISOString();
  for (const bruto of numeros) {
    const numero = bruto.replace(/\D/g, '');
    const { data: linhas } = await sb
      .from('prospeccao_precatorios')
      .select('id, numero_processo, cedente_nome_provavel')
      .eq('numero_processo', numero)
      .not('cedente_nome_provavel', 'is', null)
      // O mesmo processo pode estar em duas linhas (planilhas diferentes).
      .order('created_at', { ascending: false })
      .limit(5)
      .returns<{ id: string; numero_processo: string; cedente_nome_provavel: string | null }[]>();
    const proc = await linhaLida(sb, linhas ?? []);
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
      // Por fonte: trocou a chave, busca os mesmos credores na outra pra comparar.
      .eq('fonte', fonteDoContato() ?? 'credilink')
      // Busca que falhou (fonte fora, acesso vencido, sem CPF) não conta: tenta de novo.
      .is('erro', null)
      .gte('created_at', desde);
    if ((count ?? 0) > 0) continue;

    // Sem saldo na Judit, os seguintes só usam o CPF que for de graça.
    const semSaldo = saida.some((c) => c.semSaldo);
    saida.push(
      await buscarDoProcesso(
        sb,
        { id: proc.id, numero, credor: proc.cedente_nome_provavel },
        pagarJudit && !semSaldo,
      ),
    );
  }
  return saida;
}

/** Das linhas do mesmo processo, a que a IA leu: é o nome dela que foi conferido. */
async function linhaLida<T extends { id: string }>(
  sb: SupabaseClient,
  linhas: readonly T[],
): Promise<T | undefined> {
  if (linhas.length > 1)
    for (const l of linhas) if (await credorDaLeitura(sb, l.id).catch(() => null)) return l;
  return linhas[0];
}

type ProcessoBom = { id: string; numero: string; credor: string };

async function buscarDoProcesso(
  sb: SupabaseClient,
  p: ProcessoBom,
  pagarJudit: boolean,
): Promise<ContatoAutomatico> {
  const { numero } = p;
  // Telefone de outra pessoa é o pior erro daqui: sem certeza do nome, não busca.
  const lido = await credorDaLeitura(sb, p.id).catch((e: unknown) => {
    console.error('[contato] não comparou o credor:', e);
    return undefined;
  });
  if (!credorConfirmado(p.credor, lido))
    return {
      numero,
      buscaPor: null,
      cpfOrigem: null,
      encontrado: false,
      telefones: 0,
      whatsapp: false,
      obito: null,
      motivo: !lido
        ? 'não deu para conferir o nome do credor'
        : 'o nome do Banco não é o credor que a leitura achou',
      erro: null,
    };
  const r: ResultadoBusca = await buscarContato(sb, {
    prospeccaoId: p.id,
    nome: p.credor,
    numeroProcesso: numero,
    textoDiario: await textoDoDiario(sb, numero),
    criadoPor: null,
    // "Vale ligar" sem CPF no Diário: paga a consulta do tribunal (teto do dia
    // da Judit) pra não ligar pra homônimo achado só pelo nome.
    pagarJudit,
  });
  return r.ok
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
        semSaldo: r.semSaldo,
      };
}

/**
 * Dos "Vale ligar", quem ainda não tem busca válida NA FONTE EM USO. `desde` é
 * o começo da sessão do script: quem já foi tentado nela não volta, mesmo que
 * tenha falhado (senão um credor sem CPF rodaria pra sempre).
 */
export async function semContatoNaFonte(
  sb: SupabaseClient,
  bons: ProcessoBom[],
  desde: string | null,
): Promise<ProcessoBom[]> {
  const fonte = fonteDoContato();
  if (!fonte) throw new Error('CONTATO_FONTE inválida: use credilink ou directdata.');
  const prazo = new Date(Date.now() - DIAS_SEM_REBUSCAR * 86_400_000).toISOString();
  const pular = new Set<string>();
  for (let i = 0; i < bons.length; i += 50) {
    const { data, error } = await sb
      .from('contato_buscas')
      .select('prospeccao_id, erro, created_at')
      .eq('fonte', fonte)
      .in(
        'prospeccao_id',
        bons.slice(i, i + 50).map((b) => b.id),
      )
      .gte('created_at', prazo)
      .order('created_at', { ascending: false })
      .returns<{ prospeccao_id: string; erro: string | null; created_at: string }[]>();
    // Sem saber quem já foi buscado, não gasta.
    if (error) throw new Error(`buscas de contato: ${error.message}`);
    for (const b of data)
      if (
        !b.erro ||
        b.erro === 'cpf_de_outro' ||
        (desde && Date.parse(b.created_at) >= Date.parse(desde))
      )
        pular.add(b.prospeccao_id);
  }
  return bons.filter((b) => !pular.has(b.id));
}

/** Simulação: de onde viria o CPF, só com o que é de graça. Não grava nada. */
export async function cpfDeGraca(
  sb: SupabaseClient,
  p: ProcessoBom,
): Promise<'diario' | 'judit' | null> {
  const texto = await textoDoDiario(sb, p.numero);
  if (texto && cpfNoTexto(texto, p.credor)) return 'diario';
  return (await cpfNaJudit(sb, p.numero, p.credor)) ? 'judit' : null;
}

/** Três falhas seguidas: fonte fora, sem saldo ou teto do dia. Insistir não adianta. */
const MAX_FALHAS_SEGUIDAS = 3;

/** Busca só o telefone (sem a Rita), um de cada vez, até acabar o tempo. */
export async function buscarSoContato(
  sb: SupabaseClient,
  pendentes: ProcessoBom[],
  o: { pagarJudit: boolean; acabouOTempo: () => boolean },
): Promise<{ contatos: ContatoAutomatico[]; parou: 'acabou' | 'tempo' | 'erros' | 'sem_saldo' }> {
  const contatos: ContatoAutomatico[] = [];
  let falhas = 0;
  for (const p of pendentes) {
    if (o.acabouOTempo()) return { contatos, parou: 'tempo' };
    const c = await buscarDoProcesso(sb, p, o.pagarJudit);
    contatos.push(c);
    if (c.semSaldo) return { contatos, parou: 'sem_saldo' };
    falhas = c.erro ? falhas + 1 : 0;
    if (falhas >= MAX_FALHAS_SEGUIDAS) return { contatos, parou: 'erros' };
  }
  return { contatos, parou: 'acabou' };
}
