import { NextResponse } from 'next/server';
import { andarDepois } from '@/lib/conferencia/andar';
import { autorizarCron } from '@/lib/cron/autorizar';

/**
 * /api/cron/conferencias: continua as planilhas que estão sendo conferidas no
 * Diário (de graça). Não está no vercel.json: quem chama é o relógio do banco
 * (pg_cron, migration 074), a cada minuto, só enquanto houver planilha andando.
 * Responde na hora e trabalha depois; se outro servidor já está consultando, sai.
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function continuar(req: Request): Promise<NextResponse> {
  const auth = autorizarCron(req);
  if (!auth.ok) return NextResponse.json({ erro: auth.erro }, { status: auth.status });
  andarDepois();
  return NextResponse.json({ ok: true }, { status: 202 });
}

export const GET = continuar;
export const POST = continuar;
