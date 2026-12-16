/**
 * Preenche o tipo de ativo (Precatório/RPV, Alimentar/Comum e a esfera que
 * faltar) dos processos que JÁ estão no Banco. O robô só guarda o resultado,
 * não o texto, então este script busca de novo o histórico de cada processo
 * no Diário e aplica a mesma regra de lib/djen/tipo-ativo.ts.
 *
 *   npx vite-node scripts/classificar-tipo-ativo.ts                  prévia de 40, não grava
 *   npx vite-node scripts/classificar-tipo-ativo.ts -- --limite 200  prévia maior
 *   npx vite-node scripts/classificar-tipo-ativo.ts -- --gravar      grava todos (horas)
 *
 * Só mexe em campo vazio: nunca troca um valor que já está lá. Grava no
 * banco de produção, então --gravar só com o ok do Mateo.
 */

import { createClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';
import { buscarPorCnj } from '../lib/djen/client';
import { esferaPeloTribunal, naturezaCredito, tipoRequisicao } from '../lib/djen/tipo-ativo';

const args = process.argv.slice(2);
const gravar = args.includes('--gravar');
const iLim = args.indexOf('--limite');
const limite = gravar ? Infinity : iLim >= 0 ? Number(args[iLim + 1]) : 40;

const env = loadEnv('development', process.cwd(), '');
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

type Linha = {
  id: string;
  numero_processo: string;
  tribunal: string;
  tipo_requisicao: string | null;
  natureza_credito: string | null;
  esfera: string | null;
};

async function pendentes(): Promise<Linha[]> {
  const todas: Linha[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await db
      .from('prospeccao_precatorios')
      .select('id, numero_processo, tribunal, tipo_requisicao, natureza_credito, esfera')
      .or('tipo_requisicao.is.null,natureza_credito.is.null,esfera.is.null')
      .order('created_at', { ascending: false })
      .range(de, de + 999);
    if (error) throw new Error(error.message);
    todas.push(...(data as Linha[]));
    if (!data || data.length < 1000) break;
  }
  // Prévia: amostra espalhada, não só os mais novos.
  if (Number.isFinite(limite) && todas.length > limite) {
    const passo = todas.length / limite;
    return Array.from({ length: limite }, (_, i) => todas[Math.floor(i * passo)]);
  }
  return todas;
}

const conta: Record<string, number> = {};
const somar = (k: string) => (conta[k] = (conta[k] ?? 0) + 1);

const lista = await pendentes();
console.log(
  `${lista.length} processos pra olhar${gravar ? ' (GRAVANDO)' : ' (prévia, não grava)'}`,
);
let feitos = 0;
for (const l of lista) {
  let pubs;
  try {
    pubs = await buscarPorCnj(l.numero_processo);
  } catch {
    somar('erro no Diário');
    continue;
  }
  if (pubs.length === 0) somar('sem publicação no Diário');
  const novo: Partial<Linha> = {};
  if (!l.tipo_requisicao && pubs.length) {
    const t = tipoRequisicao(pubs);
    if (t) novo.tipo_requisicao = t;
  }
  if (!l.natureza_credito && pubs.length) {
    const n = naturezaCredito(pubs, l.tribunal);
    if (n) novo.natureza_credito = n;
  }
  if (!l.esfera) {
    const e = esferaPeloTribunal(l.tribunal);
    if (e) novo.esfera = e;
  }
  somar(`tipo: ${novo.tipo_requisicao ?? l.tipo_requisicao ?? 'não identificado'}`);
  somar(`natureza: ${novo.natureza_credito ?? l.natureza_credito ?? 'não identificada'}`);
  somar(`esfera: ${novo.esfera ?? l.esfera ?? 'não identificada'}`);

  if (gravar && Object.keys(novo).length) {
    const { error } = await db.from('prospeccao_precatorios').update(novo).eq('id', l.id);
    if (error) somar('erro ao gravar');
  }
  feitos++;
  if (feitos % 100 === 0) console.log(`${feitos}/${lista.length}`, JSON.stringify(conta));
}
console.log('\nResultado:');
for (const k of Object.keys(conta).sort()) console.log(`  ${k}: ${conta[k]}`);
