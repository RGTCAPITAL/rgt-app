import { NextResponse } from 'next/server';
import {
  buscarSoContato,
  contatoAutomaticoLigado,
  cpfDeGraca,
  semContatoNaFonte,
} from '@/lib/contato/automatico';
import { fonteDoContato } from '@/lib/contato/buscar';
import { autorizarCron } from '@/lib/cron/autorizar';
import { createServiceClient } from '@/lib/supabase/service';
import { todosValeLigar } from '@/lib/triagem/fila-leitura';

/**
 * Busca só o telefone de quem a Rita já marcou "Vale ligar", sem ler de novo.
 * Serve pra trocar a fonte (CONTATO_FONTE) e buscar os MESMOS credores na
 * outra, e pra tentar outra vez quem ficou sem CPF.
 *
 * Mesmas travas da leitura automática: 404 em produção sem
 * LEITURA_AUTOMATICA_LIGADA=1 e sempre com o CRON_SECRET. Uso:
 * `node scripts/coleta-noite.mjs --so-contato [--simular]`.
 *
 * Parâmetros (opcionais):
 *   simular=1   só mostra quem seria buscado e se já tem CPF; não gasta nem grava
 *   tribunal=0  não paga consulta na Judit pra achar o CPF
 *   max=N       busca no máximo N credores
 *   processos=A,B  só estes números (dos que já são "Vale ligar")
 *   desde=ISO   começo da sessão: não repete quem já foi tentado depois disso
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const TEMPO_MS = 110_000;

async function rodar(req: Request): Promise<NextResponse> {
  if (process.env.NODE_ENV === 'production' && process.env.LEITURA_AUTOMATICA_LIGADA !== '1') {
    return NextResponse.json({ erro: 'desligado' }, { status: 404 });
  }
  const auth = autorizarCron(req);
  if (!auth.ok) return NextResponse.json({ erro: auth.erro }, { status: auth.status });
  if (!contatoAutomaticoLigado()) {
    return NextResponse.json({ erro: 'contato_nao_configurado' }, { status: 503 });
  }

  const q = new URL(req.url).searchParams;
  const desde = q.get('desde');
  if (desde && Number.isNaN(Date.parse(desde))) {
    return NextResponse.json({ erro: 'desde_invalido' }, { status: 400 });
  }
  const max = q.get('max');
  if (max !== null && !/^\d+$/.test(max)) {
    return NextResponse.json({ erro: 'max_invalido' }, { status: 400 });
  }
  // Lista vazia ou número incompleto não pode virar "todos".
  const so =
    q
      .get('processos')
      ?.split(',')
      .map((n) => n.replace(/\D/g, '')) ?? null;
  if (so?.some((n) => n.length !== 20)) {
    return NextResponse.json({ erro: 'processos_invalidos' }, { status: 400 });
  }
  const ate = Date.now() + TEMPO_MS;
  const acabouOTempo = () => Date.now() > ate || req.signal.aborted;

  try {
    const sb = createServiceClient();
    const fonte = fonteDoContato();
    const todos = await todosValeLigar(sb);
    const bons = so ? todos.filter((b) => so.includes(b.numero)) : todos;
    const pendentes = await semContatoNaFonte(sb, bons, desde);
    const vez = max === null ? pendentes : pendentes.slice(0, Number(max));

    if (q.get('simular') === '1') {
      const proximos = [];
      for (const p of vez) {
        if (acabouOTempo()) break;
        proximos.push({ numero: p.numero, cpf: await cpfDeGraca(sb, p) });
      }
      return NextResponse.json({
        simulacao: true,
        fonte,
        bons: bons.length,
        pendentes: pendentes.length,
        proximos,
      });
    }

    const r = await buscarSoContato(sb, vez, {
      pagarJudit: q.get('tribunal') !== '0',
      acabouOTempo,
    });
    return NextResponse.json({ ...r, fonte, bons: bons.length });
  } catch (err) {
    console.error('[cron/contatos] abortou:', err);
    return NextResponse.json({ erro: 'falha_na_busca' }, { status: 500 });
  }
}

export const GET = rodar;
export const POST = rodar;
