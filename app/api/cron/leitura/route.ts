import type { SupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { recebeCredor } from '@/lib/auth/perfis';
import { contatoAutomaticoLigado, contatoDosBons } from '@/lib/contato/automatico';
import { autorizarCron } from '@/lib/cron/autorizar';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { normalizarCnj } from '@/lib/djen/mappers';
import { iaConfigurada } from '@/lib/ia/client';
import { createServiceClient } from '@/lib/supabase/service';
import {
  bancoDaVolta,
  olharNoDiario,
  proximosDaFila,
  publicacaoNovaNoDiario,
  rodarVolta,
  tribunalSemResposta,
} from '@/lib/triagem/fila-leitura';
import { inicioDoDia, limiteUsdDia, numeroDoAmbiente } from '@/lib/triagem/limites';
import { lerProcesso } from '@/lib/triagem/ler';
import { listaDoProcesso } from '@/lib/triagem/lista-oficial';
import { comCredorConferido } from '@/lib/triagem/credor-confere';
import { comMesmoCredor } from '@/lib/triagem/mesmo-credor';
import { olharEGuardar } from '@/lib/triagem/olhada-guardada';
import {
  consultarTribunal,
  consultasDoDia,
  consultasGuardadas,
  juditConfigurada,
  juditSemSaldo,
  limiteDoDia,
  SEM_DADOS,
} from '@/lib/triagem/tribunal';

/**
 * GET/POST /api/cron/leitura — a leitura automática do Banco de processos
 * (lib/triagem/fila-leitura.ts): a IA lê com a mesma sequência do botão
 * "Analisar" até bater a meta, o limite de gasto ou acabar a fila.
 *
 * DESLIGADA em produção, como o robô do Diário: sem
 * LEITURA_AUTOMATICA_LIGADA=1 responde 404. Pra testar, roda no computador do
 * Mateo com `npm run dev` + `node scripts/coleta-noite.mjs --so-ler`. Em
 * qualquer ambiente só responde a quem manda o CRON_SECRET (o script lê do
 * .env.local): qualquer um na rede conseguiria gastar a IA.
 *
 * Antes de ligar em produção: uma volta pode passar dos 300 s do maxDuration
 * (até 110 s começando leituras, cada uma com até 5 min, e a consulta do
 * tribunal antes). Aqui no computador não há esse corte.
 *
 * Parâmetros (todos opcionais):
 *   simular=1   só lista os próximos que leria, sem gastar nem gravar
 *   tribunal=0  não consulta a Judit nesta volta
 *   contato=0   não busca o contato de quem sair "Vale ligar"
 *   max=N       lê no máximo N processos nesta volta
 *
 * Tetos (variáveis de ambiente, com o padrão):
 *   LEITURA_LIMITE_USD_DIA=4        gasto da leitura automática por dia; o
 *                                   que sobra do TRIAGEM_LIMITE_USD_DIA (5)
 *                                   fica pro botão
 *   LEITURA_LIMITE_CONSULTAS_DIA=3  consultas à Judit por dia, dentro das
 *                                   TRIAGEM_LIMITE_CONSULTAS_DIA (5)
 *   LEITURA_META_POR_PESSOA=16      "Vale ligar" por estagiário ativo
 *   LEITURA_META_PRONTOS            meta fixa, no lugar da conta acima
 *   LEITURA_TEMPO_VOLTA_MS=110000   quanto tempo a volta começa leituras (até
 *                                   5 min). Volta longa relê menos o Banco:
 *                                   bom para a noite inteira no computador
 *
 * Cada chamada começa leituras por até ~2 min e espera as que começaram
 * terminarem (cada uma tem prazo de 5 min); quem chama repete enquanto
 * `parou` for "tempo".
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const TEMPO_MS = 110_000;
/** Volta mais longa que isso passaria da espera do script (15 min) com as leituras e os contatos. */
const TEMPO_MAXIMO_MS = 300_000;
const PARALELO = 3;
/** Na passada 1, quanto espera a resposta do tribunal antes de ler. */
const ESPERA_TRIBUNAL_MS = 2 * 60_000;

/** "Vale ligar" que a gestão precisa ter pra encher a pasta de cada estagiário ativo. */
async function metaDoDia(sb: SupabaseClient): Promise<number> {
  const fixa = numeroDoAmbiente('LEITURA_META_PRONTOS', -1);
  if (fixa >= 0) return fixa;
  const porPessoa = numeroDoAmbiente('LEITURA_META_POR_PESSOA', 16);
  const { data, error } = await sb
    .from('usuarios')
    .select('id, ativo, perfil:perfis(slug)')
    .eq('ativo', true)
    .returns<{ id: string; ativo: boolean; perfil: { slug: string } | null }[]>();
  if (error) throw new Error(`equipe: ${error.message}`);
  const estagiarios = data.filter((u) => recebeCredor(u.perfil?.slug)).length;
  return porPessoa * Math.max(1, estagiarios);
}

async function rodar(req: Request): Promise<NextResponse> {
  if (process.env.NODE_ENV === 'production' && process.env.LEITURA_AUTOMATICA_LIGADA !== '1') {
    return NextResponse.json({ erro: 'desligado' }, { status: 404 });
  }
  const auth = autorizarCron(req);
  if (!auth.ok) return NextResponse.json({ erro: auth.erro }, { status: auth.status });

  const url = new URL(req.url);
  const max = url.searchParams.get('max');
  const maxLeituras = max !== null && /^\d+$/.test(max) ? Number(max) : undefined;
  const tempoMs = Math.min(numeroDoAmbiente('LEITURA_TEMPO_VOLTA_MS', TEMPO_MS), TEMPO_MAXIMO_MS);

  try {
    const sb = createServiceClient();
    const hoje = hojeEmSaoPaulo();
    const meiaNoite = inicioDoDia(hoje);
    const usarTribunal = url.searchParams.get('tribunal') !== '0' && juditConfigurada();
    const consultasRobo = Math.min(
      numeroDoAmbiente('LEITURA_LIMITE_CONSULTAS_DIA', 3),
      limiteDoDia(),
    );
    // A passada que relê os "Conferir" à espera do tribunal só solta quantos
    // cabem nas consultas que sobraram hoje pra leitura automática.
    const vagasTribunal = usarTribunal
      ? (await juditSemSaldo(sb))
        ? { n: 0 }
        : { n: Math.max(0, consultasRobo - (await consultasDoDia(sb, meiaNoite))) }
      : undefined;
    const conferidos = { n: 0 };
    const simular = url.searchParams.get('simular') === '1';
    const opcoes = {
      vagasTribunal,
      publicacaoNova: publicacaoNovaNoDiario,
      consultasDoTribunal: (cnjs: string[]) => consultasGuardadas(sb, cnjs, Date.now()),
      // A simulação promete não gravar nada.
      olhar: simular
        ? olharNoDiario
        : (p: { id: string; numero: string; deAlagoas: boolean }) => olharEGuardar(sb, p),
      conferidos,
    };

    if (simular) {
      // A olhada no Diário leva uns 3 s por processo: mostra o que achou no tempo da volta.
      const ate = Date.now() + tempoMs;
      const acabou = () => Date.now() > ate || req.signal.aborted;
      const proximos = await proximosDaFila(sb, maxLeituras ?? 20, opcoes, Date.now(), acabou);
      return NextResponse.json({ simulacao: true, proximos, olhados: conferidos.n });
    }
    if (!iaConfigurada()) return NextResponse.json({ erro: 'sem_chave_da_ia' }, { status: 503 });

    const tribunal = (cnj: string, ate?: number) =>
      consultarTribunal(sb, cnj, null, meiaNoite, consultasRobo, ate);
    const dataBr = hoje.split('-').reverse().join('/');
    const limiteUsd = Math.min(numeroDoAmbiente('LEITURA_LIMITE_USD_DIA', 4), limiteUsdDia());
    const buscarTelefone = contatoAutomaticoLigado() && url.searchParams.get('contato') !== '0';
    const r = await rodarVolta(bancoDaVolta(sb, meiaNoite, opcoes, limiteUsd, buscarTelefone), {
      exigeTelefone: buscarTelefone,
      limiteUsdDia: limiteUsd,
      metaProntos: await metaDoDia(sb),
      tempoMs,
      paralelo: PARALELO,
      maxLeituras,
      deveParar: () => req.signal.aborted,
      ler: async (c) => {
        let dados: { numero: string; texto: string } | undefined;
        if (c.passada === 'tribunal') {
          // Só relê se o tribunal respondeu: sem os dados, a releitura daria
          // o mesmo "Conferir" e o dinheiro iria fora. Os dados vão direto
          // na primeira mensagem da IA: o que foi pago é lido. O número é o
          // que a IA quis consultar (pode ser o processo de origem).
          const numero = c.cnjTribunal ?? normalizarCnj(c.numero_processo);
          const texto = await tribunal(numero, Date.now() + ESPERA_TRIBUNAL_MS);
          if (texto === SEM_DADOS) {
            tribunalSemResposta(c.id);
            return null;
          }
          dados = { numero, texto };
        }
        const lida = await lerProcesso(
          c.numero_processo,
          dataBr,
          usarTribunal ? tribunal : async () => SEM_DADOS,
          c.direto,
          { tribunal: dados, lista: await listaDoProcesso(sb, c.id) },
        );
        return comCredorConferido(sb, c.id, await comMesmoCredor(sb, c.id, lida));
      },
    });
    // Quem a IA marcou "Vale ligar" ganha a busca de contato.
    // Fonte: CONTATO_FONTE (lib/contato/buscar.ts).
    // Falha aqui não derruba a volta: a leitura já está gravada.
    let contatos: Awaited<ReturnType<typeof contatoDosBons>> = [];
    if (buscarTelefone) {
      try {
        contatos = await contatoDosBons(
          sb,
          r.lidos.filter((l) => l.decisao === 'BOM').map((l) => l.numero),
        );
      } catch (e) {
        console.error('[cron/leitura] busca de contato falhou:', e);
      }
    }
    // `conferidos`: consultas ao Diário da passada 3. A volta andou mesmo sem ler.
    // `semSaldoJudit`: aviso só para quem roda o robô, não aparece em tela.
    const semSaldoJudit = usarTribunal && (await juditSemSaldo(sb).catch(() => false));
    return NextResponse.json({ ...r, conferidos: conferidos.n, contatos, semSaldoJudit });
  } catch (err) {
    console.error('[cron/leitura] abortou:', err);
    return NextResponse.json({ erro: 'falha_na_leitura' }, { status: 500 });
  }
}

export const GET = rodar;
export const POST = rodar;
