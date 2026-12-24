import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { MAX_VOLTAS } from '@/lib/certidoes/continuar';
import { acompanharLote } from '@/lib/certidoes/puxar';
import { autorizarCron } from '@/lib/cron/autorizar';
import { createServiceClient } from '@/lib/supabase/service';

/**
 * POST /api/cron/certidoes — continua esperando as certidões de um clique que
 * passou de 5 minutos (lib/certidoes/continuar.ts). Não pede certidão nova e
 * não cobra nada: só busca respostas. Não está agendada: quem chama é o próprio
 * servidor, com o CRON_SECRET.
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const Pedido = z.object({
  lote: z.uuid(),
  volta: z.number().int().min(1).max(MAX_VOLTAS),
});

export async function POST(req: Request): Promise<NextResponse> {
  const auth = autorizarCron(req);
  if (!auth.ok) return NextResponse.json({ erro: auth.erro }, { status: auth.status });
  const pedido = Pedido.safeParse(await req.json().catch(() => null));
  if (!pedido.success) return NextResponse.json({ erro: 'pedido_invalido' }, { status: 400 });
  const { lote, volta } = pedido.data;
  after(() => acompanharLote(createServiceClient(), lote, volta));
  return NextResponse.json({ ok: true }, { status: 202 });
}
