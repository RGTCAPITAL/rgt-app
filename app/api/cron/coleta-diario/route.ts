import { NextResponse } from 'next/server';
import { autorizarCron } from '@/lib/cron/autorizar';
import { prepararDia, retentarErros, rodarFila } from '@/lib/djen/coleta-banco';
import { createServiceClient } from '@/lib/supabase/service';

/**
 * GET/POST /api/cron/coleta-diario?dia=AAAA-MM-DD&tribunais=TRF5,TJAL
 *
 * O robô que alimenta o Banco de processos (lib/djen/coleta-banco.ts).
 *
 * DESLIGADO em produção (decisão do Mateo em 03/12/2026: só liga quando o app
 * estiver pronto). Não está no vercel.json, e mesmo chamada à mão a rota
 * responde 404 em produção sem COLETA_DIARIO_LIGADA=1. Pra testar, roda no
 * computador do Mateo com `npm run dev` + scripts/coleta-noite.mjs.
 *
 * Sem `dia`, usa ontem (horário de Brasília). Cada chamada roda até ~4 min e
 * devolve se a fila acabou; quem chama repete até acabar.
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function ontemSP(): string {
  const agora = new Date(Date.now() - 3 * 3600 * 1000 - 24 * 3600 * 1000);
  return agora.toISOString().slice(0, 10);
}

async function rodar(req: Request): Promise<NextResponse> {
  const emProducao = process.env.NODE_ENV === 'production';
  if (emProducao) {
    if (process.env.COLETA_DIARIO_LIGADA !== '1') {
      return NextResponse.json({ erro: 'desligado' }, { status: 404 });
    }
    const auth = autorizarCron(req);
    if (!auth.ok) return NextResponse.json({ erro: auth.erro }, { status: auth.status });
  } else {
    // Em desenvolvimento, só da própria máquina.
    const host = new URL(req.url).hostname;
    if (host !== 'localhost' && host !== '127.0.0.1') {
      return NextResponse.json({ erro: 'só local' }, { status: 403 });
    }
  }

  const url = new URL(req.url);
  const dia = url.searchParams.get('dia') ?? ontemSP();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) {
    return NextResponse.json({ erro: 'dia inválido' }, { status: 400 });
  }
  const tribunais = url.searchParams.get('tribunais')?.split(',').filter(Boolean);

  try {
    const sb = createServiceClient();
    const criados = await prepararDia(sb, dia, tribunais);
    const retentados = url.searchParams.get('retentar') === '1' ? await retentarErros(sb, dia) : 0;
    const r = await rodarFila(sb, 240_000);
    return NextResponse.json({
      dia,
      linhasCriadas: criados,
      retentados,
      acabou: r.acabou,
      novos: r.feitos.reduce((a, f) => a + f.novos, 0),
      feitos: r.feitos,
    });
  } catch (err) {
    console.error('[cron/coleta-diario] abortou:', err);
    return NextResponse.json({ erro: 'falha_na_coleta' }, { status: 500 });
  }
}

export const GET = rodar;
export const POST = rodar;
