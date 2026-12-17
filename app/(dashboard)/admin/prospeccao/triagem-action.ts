'use server';

import { revalidatePath } from 'next/cache';
import { exigirPerfil } from '@/lib/auth/roles';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { iaConfigurada } from '@/lib/ia/client';
import { createServiceClient } from '@/lib/supabase/service';
import { lerProcesso } from '@/lib/triagem/ler';
import { consultarTribunal } from '@/lib/triagem/tribunal';
import { DECISAO_TEXTO } from '@/lib/triagem/schema';

/** Teto de gasto da triagem por dia, somando todo mundo. */
const LIMITE_USD_DIA = Number(process.env.TRIAGEM_LIMITE_USD_DIA) || 5;

/**
 * Lê UM processo do Banco com a IA e guarda a decisão. Gasta crédito: confere
 * o perfil, e confere que dá pra gravar e que cabe no limite, antes de gastar.
 * Não muda o processo: quem descarta ou distribui continua sendo a pessoa.
 */
export async function triarProcesso(
  prospeccaoId: string,
): Promise<{ ok: true; rotulo: string } | { ok: false; error: string }> {
  const auth = await exigirPerfil(['admin', 'gestao']);
  if (!auth.ok) return { ok: false, error: auth.error };
  if (!iaConfigurada()) return { ok: false, error: 'A chave da IA não está configurada.' };

  const sb = createServiceClient();
  const { data: processo } = await sb
    .from('prospeccao_precatorios')
    .select('id, numero_processo')
    .eq('id', prospeccaoId)
    .maybeSingle<{ id: string; numero_processo: string }>();
  if (!processo) return { ok: false, error: 'Processo não encontrado.' };

  const hoje = hojeEmSaoPaulo();
  const inicioDoDia = `${hoje}T00:00:00-03:00`;
  const { data: gastos, error: erroGastos } = await sb
    .from('processo_triagens')
    .select('custo_usd')
    .gte('created_at', inicioDoDia)
    .returns<{ custo_usd: number }[]>();
  // Sem a tabela não há onde guardar: para aqui, antes de gastar.
  if (erroGastos) return { ok: false, error: 'A análise da IA ainda não foi ligada no banco.' };
  const gasto = gastos.reduce((a, g) => a + Number(g.custo_usd), 0);
  if (gasto >= LIMITE_USD_DIA)
    return { ok: false, error: `O limite de US$ ${LIMITE_USD_DIA} por dia da IA foi atingido.` };

  const { count: jaLido } = await sb
    .from('processo_triagens')
    .select('id', { count: 'exact', head: true })
    .eq('prospeccao_id', processo.id)
    .is('erro', null);
  const leitura = await lerProcesso(
    processo.numero_processo,
    hoje.split('-').reverse().join('/'),
    (cnj) => consultarTribunal(sb, cnj, auth.userId, inicioDoDia),
    (jaLido ?? 0) > 0,
  );
  const { error: erroGravar } = await sb.from('processo_triagens').insert({
    prospeccao_id: processo.id,
    decisao: leitura.ok ? leitura.resultado.decisao : null,
    resultado: leitura.ok ? leitura.resultado : null,
    erro: leitura.ok ? null : leitura.erro,
    modelo: leitura.modelo,
    custo_usd: leitura.custoUsd,
    criado_por: auth.userId,
  });
  if (!leitura.ok) return { ok: false, error: leitura.erro };
  if (erroGravar) {
    console.error('[triagem] não gravou:', erroGravar);
    return { ok: false, error: 'A IA leu, mas não deu para guardar o resultado.' };
  }

  revalidatePath('/admin/prospeccao');
  return { ok: true, rotulo: DECISAO_TEXTO[leitura.resultado.decisao].rotulo };
}
