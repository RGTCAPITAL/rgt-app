import { NextResponse } from 'next/server';
import { contatoAutomaticoLigado, contatoDosBons } from '@/lib/contato/automatico';
import { autorizarCron } from '@/lib/cron/autorizar';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { iaConfigurada } from '@/lib/ia/client';
import { createServiceClient } from '@/lib/supabase/service';
import { voltaDaBusca } from '@/lib/busca-programada/rodar';
import { inicioDoDia, limiteUsdDia, numeroDoAmbiente } from '@/lib/triagem/limites';
import { lerProcesso } from '@/lib/triagem/ler';
import { comCredorConferido } from '@/lib/triagem/credor-confere';
import { comMesmoCredor } from '@/lib/triagem/mesmo-credor';
import { SEM_DADOS } from '@/lib/triagem/tribunal';

/**
 * GET/POST /api/cron/buscas — uma volta das buscas programadas
 * (lib/busca-programada/rodar.ts). Quem chama repete até vir `nada: true`.
 * No computador do Mateo: `node scripts/buscas-programadas.mjs`.
 *
 * DESLIGADA em produção, como a leitura automática: sem
 * LEITURA_AUTOMATICA_LIGADA=1 responde 404. Só responde a quem manda o
 * CRON_SECRET. Gasta a IA, dentro do limite do dia da leitura automática
 * (LEITURA_LIMITE_USD_DIA). A leitura não consulta a Judit; a busca do telefone
 * paga uma consulta quando falta o CPF, a não ser com `?tribunal=0`.
 * `?sem_ler=1` só separa, sem a IA ler nem gastar.
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const TEMPO_MS = 110_000;
const PARALELO = 3;

/** Duas voltas juntas somariam dois limites. Vale para um servidor só, que é o caso. */
let rodando = false;

async function rodar(req: Request): Promise<NextResponse> {
  if (process.env.NODE_ENV === 'production' && process.env.LEITURA_AUTOMATICA_LIGADA !== '1') {
    return NextResponse.json({ erro: 'desligado' }, { status: 404 });
  }
  const auth = autorizarCron(req);
  if (!auth.ok) return NextResponse.json({ erro: auth.erro }, { status: auth.status });
  if (!iaConfigurada()) return NextResponse.json({ erro: 'sem_chave_da_ia' }, { status: 503 });
  if (rodando) return NextResponse.json({ erro: 'ja_rodando' }, { status: 409 });

  const q = new URL(req.url).searchParams;
  rodando = true;
  try {
    const sb = createServiceClient();
    const hoje = hojeEmSaoPaulo();
    const dataBr = hoje.split('-').reverse().join('/');
    const r = await voltaDaBusca(sb, {
      inicioDoDia: inicioDoDia(hoje),
      limiteUsdDia: Math.min(numeroDoAmbiente('LEITURA_LIMITE_USD_DIA', 4), limiteUsdDia()),
      tempoMs: TEMPO_MS,
      paralelo: PARALELO,
      semLer: q.get('sem_ler') === '1',
      deveParar: () => req.signal.aborted,
      ler: async (c) =>
        comCredorConferido(
          sb,
          c.id,
          await comMesmoCredor(
            sb,
            c.id,
            await lerProcesso(c.numero_processo, dataBr, async () => SEM_DADOS, c.direto),
          ),
        ),
    });
    if (!r) return NextResponse.json({ nada: true });

    // Quem saiu "Vale ligar" ganha a busca de contato, como na leitura automática.
    let contatos: Awaited<ReturnType<typeof contatoDosBons>> = [];
    const bons = r.lidosAgora.filter((l) => l.decisao === 'BOM').map((l) => l.numero);
    if (bons.length > 0 && contatoAutomaticoLigado()) {
      try {
        contatos = await contatoDosBons(sb, bons, q.get('tribunal') !== '0');
      } catch (e) {
        console.error('[cron/buscas] busca de contato falhou:', e);
      }
    }
    return NextResponse.json({ ...r, contatos });
  } catch (err) {
    console.error('[cron/buscas] abortou:', err);
    return NextResponse.json({ erro: 'falha_na_busca' }, { status: 500 });
  } finally {
    rodando = false;
  }
}

export const GET = rodar;
export const POST = rodar;
