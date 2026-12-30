'use server';

import { revalidatePath } from 'next/cache';
import { exigirPerfil } from '@/lib/auth/roles';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { iaConfigurada } from '@/lib/ia/client';
import { createServiceClient } from '@/lib/supabase/service';
import {
  CUSTO_RESERVA_USD,
  camposDaLeitura,
  ERRO_NAO_GRAVOU,
  gravarLeitura,
  reservar,
} from '@/lib/triagem/fila-leitura';
import { lerProcesso } from '@/lib/triagem/ler';
import { listaDoProcesso } from '@/lib/triagem/lista-oficial';
import { comCredorConferido } from '@/lib/triagem/credor-confere';
import { comMesmoCredor } from '@/lib/triagem/mesmo-credor';
import { gastoDesde, inicioDoDia as meiaNoiteDe, limiteUsdDia } from '@/lib/triagem/limites';
import { consultarTribunal } from '@/lib/triagem/tribunal';
import { DECISAO_TEXTO } from '@/lib/triagem/schema';

/** Prazo da leitura pelo botão, IA barata incluída (a reserva do botão vale 6 min). */
const PRAZO_BOTAO_MS = 4 * 60_000;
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
  const inicioDoDia = meiaNoiteDe(hoje);
  // O mesmo teto da leitura automática: as duas gastam do mesmo saldo.
  const limite = limiteUsdDia();
  let gasto: number;
  try {
    gasto = await gastoDesde(sb, inicioDoDia);
  } catch {
    // Sem a tabela não há onde guardar: para aqui, antes de gastar.
    return { ok: false, error: 'A análise da IA ainda não foi ligada no banco.' };
  }
  // Cabe uma leitura inteira (o teto dela) no que sobrou do dia?
  const semSaldo = {
    ok: false as const,
    error: 'A IA já leu tudo o que podia hoje. Tente de novo amanhã.',
  };
  if (gasto + CUSTO_RESERVA_USD > limite + 1e-9) return semSaldo;

  const { count: jaLido } = await sb
    .from('processo_triagens')
    .select('id', { count: 'exact', head: true })
    .eq('prospeccao_id', processo.id)
    .is('erro', null);

  // Reserva antes de gastar, como a leitura automática: as duas nunca leem o
  // mesmo processo juntas, e o gasto conta no limite desde já.
  let reserva: Awaited<ReturnType<typeof reservar>>;
  try {
    reserva = await reservar(sb, processo.id, {
      criadoPor: auth.userId,
      // Dois cliques (ou o clique e a leitura automática) ao mesmo tempo: o
      // banco, que já soma esta reserva, decide se ainda cabe no dia.
      limite: { usd: limite, gastoDoDia: () => gastoDesde(sb, inicioDoDia) },
    });
  } catch (e) {
    console.error('[triagem] não reservou:', e);
    return { ok: false, error: 'Não deu para começar a leitura. Tente de novo.' };
  }
  if (!reserva.ok)
    return reserva.motivo === 'limite'
      ? semSaldo
      : { ok: false, error: 'Este processo já está sendo lido agora.' };

  const lida = await lerProcesso(
    processo.numero_processo,
    hoje.split('-').reverse().join('/'),
    (cnj, ate) => consultarTribunal(sb, cnj, auth.userId, inicioDoDia, undefined, ate),
    (jaLido ?? 0) > 0,
    // A tela espera no máximo uns 5 min: a leitura termina antes.
    { prazoMs: PRAZO_BOTAO_MS, lista: await listaDoProcesso(sb, processo.id) },
  );
  const leitura = await comCredorConferido(
    sb,
    processo.id,
    await comMesmoCredor(sb, processo.id, lida),
  );
  const gravou = await gravarLeitura(sb, reserva.id, camposDaLeitura(leitura));
  if (!leitura.ok) return { ok: false, error: leitura.erro };
  if (gravou !== 'gravou') return { ok: false, error: ERRO_NAO_GRAVOU };

  revalidatePath('/admin/prospeccao');
  return { ok: true, rotulo: DECISAO_TEXTO[leitura.resultado.decisao].rotulo };
}
