import type { SupabaseClient } from '@supabase/supabase-js';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { inicioDoDia, numeroDoAmbiente } from '@/lib/triagem/limites';
import { lerAutos, MODELO_AUTOS, prepararAutos, type LeituraAutos } from './ler';
import { PdfError } from './pdf';

/**
 * O caminho de uma leitura no banco (tabela autos_leituras): enviando, lendo,
 * pronto ou erro. Só servidor, com a chave de serviço, depois de conferir o
 * perfil.
 */

/** Lugar privado: sem política no banco, só o servidor assina o acesso. */
export const BUCKET_AUTOS = 'autos';
/** Passou disso em "lendo": o servidor caiu no meio. */
export const LENDO_VALE_MS = 7 * 60_000;

export type ArquivoAutos = { nome: string; caminho: string; bytes: number };
type Linha = {
  id: string;
  numero_processo: string;
  arquivos: ArquivoAutos[];
  custo_usd: number | string;
};

/** Trava de segurança, só por trás: nenhuma tela fala de gasto. */
export const limiteAutosUsdDia = () => numeroDoAmbiente('AUTOS_LIMITE_USD_DIA', 10);

async function gastoDeHoje(sb: SupabaseClient, hoje: string): Promise<number> {
  const { data, error } = await sb
    .from('autos_leituras')
    .select('custo_usd')
    .gte('lida_em', inicioDoDia(hoje))
    .returns<{ custo_usd: number | string }[]>();
  // Sem saber o gasto, ninguém gasta.
  if (error) throw new Error(`gasto dos autos: ${error.message}`);
  return data.reduce((a, l) => a + Number(l.custo_usd), 0);
}

/**
 * Marca "lendo" se ninguém estiver lendo. Só um dos cliques pega: o filtro
 * repete, no banco, o estado de onde a leitura pode começar.
 */
export async function pegarParaLer(sb: SupabaseClient, id: string): Promise<boolean> {
  const velho = new Date(Date.now() - LENDO_VALE_MS).toISOString();
  const { data, error } = await sb
    .from('autos_leituras')
    .update({ status: 'lendo', erro: null, lida_em: new Date().toISOString() })
    .eq('id', id)
    .or(`status.in.(enviando,erro),and(status.eq.lendo,lida_em.lt.${velho})`)
    .select('id');
  if (error) throw new Error(`começar a ler: ${error.message}`);
  return data.length > 0;
}

async function gravar(sb: SupabaseClient, id: string, campos: Record<string, unknown>) {
  for (const espera of [1_000, 4_000, 15_000, 0]) {
    const { error } = await sb.from('autos_leituras').update(campos).eq('id', id);
    if (!error) return;
    console.error('[autos] não gravou:', error.message, id);
    if (espera) await new Promise((ok) => setTimeout(ok, espera));
  }
}

/** Baixa, lê e grava. Roda depois da resposta, com a tela já liberada. Nunca lança. */
export async function rodarLeitura(
  sb: SupabaseClient,
  id: string,
  ler: typeof lerAutos = lerAutos,
): Promise<void> {
  let antes = 0;
  const falhou = (erro: string, custoUsd = 0) =>
    gravar(sb, id, { status: 'erro', erro, custo_usd: antes + custoUsd });
  try {
    const { data: l, error } = await sb
      .from('autos_leituras')
      .select('id, numero_processo, arquivos, custo_usd')
      .eq('id', id)
      .single<Linha>();
    if (error) throw new Error(error.message);
    // Tentar de novo soma com o que a tentativa anterior gastou.
    antes = Number(l.custo_usd);

    const arquivos: Uint8Array[] = [];
    for (const a of l.arquivos) {
      const { data, error: erroArquivo } = await sb.storage.from(BUCKET_AUTOS).download(a.caminho);
      if (erroArquivo || !data)
        return await falhou(`O arquivo "${a.nome}" não chegou inteiro. Envie de novo.`);
      arquivos.push(new Uint8Array(await data.arrayBuffer()));
    }
    const preparo = await prepararAutos(arquivos);

    // Reserva o pior custo antes de conferir: dois cliques juntos se enxergam.
    const hoje = hojeEmSaoPaulo();
    const { error: erroReserva } = await sb
      .from('autos_leituras')
      .update({ custo_usd: antes + preparo.custoMaximo, paginas: preparo.paginas })
      .eq('id', id);
    if (erroReserva) throw new Error(erroReserva.message);
    if ((await gastoDeHoje(sb, hoje)) > limiteAutosUsdDia())
      return await falhou('A IA já leu tudo o que podia hoje. Tente de novo amanhã.');

    const r: LeituraAutos = await ler(preparo, {
      numero: l.numero_processo,
      hoje: hoje.split('-').reverse().join('/'),
      arquivos: arquivos.length,
    });
    if (!r.ok) return await falhou(r.erro, r.custoUsd);
    await gravar(sb, id, {
      status: 'pronto',
      erro: null,
      resultado: r.resultado,
      modelo: MODELO_AUTOS,
      custo_usd: antes + r.custoUsd,
    });
  } catch (e) {
    if (e instanceof PdfError) return await falhou(e.message);
    console.error('[autos] leitura parou:', e);
    await falhou('Não deu para ler os autos. Tente de novo.');
  }
}
