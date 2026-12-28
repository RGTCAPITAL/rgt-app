import { Check, Lock, XCircle } from 'lucide-react';
import { etapaAntesDeCancelar } from '@/lib/fluxo/mudar-etapa';
import { ETAPAS_TRABALHO, PRAZO_ETAPA } from '@/lib/operacoes/filtros-operacoes';
import { cn } from '@/lib/utils';

type EtapaHist = { etapa: string; entrou_em: string; saiu_em: string | null };

const DIA_MS = 86400000;

function fmtDia(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
}

/**
 * Linha do tempo das 7 etapas, logo abaixo do topo (maquete operacao-1): o que
 * já foi (datas e quantos dias levou), onde está (dias de quantos e barra do
 * prazo) e o que falta (prazo de cada uma). Substitui a "Progresso" vertical
 * que ficava na coluna da direita.
 *
 * Due diligence só depois do aceite do credor: enquanto ele não aceitou, as
 * etapas seguintes aparecem com cadeado.
 */
export function LinhaDoTempo({
  etapaAtual,
  historico,
  precoAceito,
  agoraMs,
  children,
}: {
  etapaAtual: string;
  /** Do mais novo pro mais antigo (como a página carrega). */
  historico: EtapaHist[];
  precoAceito: boolean | null;
  agoraMs: number;
  /** Faixa de baixo: com quem está, prazo, ações. */
  children?: React.ReactNode;
}) {
  const cancelada = etapaAtual === 'cancelada';
  const finalizada = etapaAtual === 'finalizada';
  const idxAtual = finalizada
    ? ETAPAS_TRABALHO.length
    : ETAPAS_TRABALHO.findIndex((e) => e.value === etapaAtual);
  // Etapa em que estava quando foi cancelada (a última antes do cancelamento).
  const ultimaAntesDeCancelar = cancelada ? etapaAntesDeCancelar(historico) : null;
  const idxParou = cancelada
    ? ETAPAS_TRABALHO.findIndex((e) => e.value === ultimaAntesDeCancelar)
    : -1;
  const etapaParou = idxParou >= 0 ? ETAPAS_TRABALHO[idxParou] : undefined;
  const aceiteTravando = precoAceito !== true;

  // A operação pode ir e voltar, ou ser reaberta. A etapa que passou mostra da
  // primeira entrada à última saída e soma só os dias em que esteve nela. A de
  // agora conta desde a última entrada, como o "Prazo vence em…" logo abaixo.
  const porEtapa = new Map<string, { entrou: string; saiu: string | null; ms: number }>();
  for (const h of [...historico].reverse()) {
    const antes = h.saiu_em ? porEtapa.get(h.etapa) : undefined;
    porEtapa.set(h.etapa, {
      entrou: antes?.entrou ?? h.entrou_em,
      saiu: h.saiu_em,
      ms:
        (antes?.ms ?? 0) + (h.saiu_em ? Date.parse(h.saiu_em) : agoraMs) - Date.parse(h.entrou_em),
    });
  }

  return (
    <div className="mb-6 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
      {cancelada && (
        <div className="flex items-center gap-2 border-b border-red-100 bg-red-50 px-6 py-2.5 text-sm text-red-800">
          <XCircle className="size-4 shrink-0" />
          Operação encerrada
          {etapaParou ? ` em ${etapaParou.label}` : ''}.
        </div>
      )}
      <div className="overflow-x-auto px-6 pt-5 pb-4">
        <ol className="grid min-w-[760px] grid-cols-7 gap-3">
          {ETAPAS_TRABALHO.map((e, i) => {
            const h = porEtapa.get(e.value);
            const feita = !cancelada ? i < idxAtual : i < idxParou;
            const agora = !cancelada && i === idxAtual;
            const parou = cancelada && i === idxParou;
            const prazo = PRAZO_ETAPA[e.value];
            const travada = !cancelada && !finalizada && i >= 2 && idxAtual <= 1 && aceiteTravando;
            const d = h ? Math.max(0, Math.floor(h.ms / DIA_MS)) : 0;
            const estourou = agora && d > prazo;
            return (
              <li key={e.value} className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center rounded-full border-2',
                      feita && 'border-green-600 bg-green-600 text-white',
                      agora && 'border-neutral-900 bg-white',
                      parou && 'border-red-600 bg-red-600 text-white',
                      !feita && !agora && !parou && 'border-neutral-300 bg-white',
                    )}
                  >
                    {feita && <Check className="size-3" strokeWidth={3} />}
                    {agora && <span className="size-2 rounded-full bg-neutral-900" />}
                    {parou && <XCircle className="size-3" />}
                  </span>
                  <span
                    className={cn(
                      'h-0.5 flex-1 rounded-full',
                      i === ETAPAS_TRABALHO.length - 1
                        ? 'bg-transparent'
                        : feita
                          ? 'bg-green-600'
                          : 'bg-neutral-200',
                    )}
                  />
                </div>
                <div
                  className={cn(
                    'mt-2 text-sm leading-tight',
                    agora || feita ? 'font-semibold text-neutral-900' : 'text-neutral-500',
                  )}
                >
                  {e.label}
                </div>
                <div className="mt-1 text-xs leading-snug text-neutral-500 tabular-nums">
                  {feita && h && (
                    <>
                      {fmdIntervalo(h.entrou, h.saiu)} · {d}d
                      {d > prazo && (
                        <span className="block text-amber-700">passou {d - prazo}d do prazo</span>
                      )}
                    </>
                  )}
                  {feita && !h && 'feita'}
                  {agora && (
                    <>
                      <span className="font-medium text-neutral-900">{d}d</span> de {prazo}d
                      {h && <> · desde {fmtDia(h.entrou)}</>}
                    </>
                  )}
                  {parou && 'encerrada aqui'}
                  {!feita && !agora && !parou && (
                    <span className="inline-flex items-center gap-1">
                      {travada && <Lock className="size-3" />}
                      {travada ? 'depois do aceite' : `prazo ${prazo}d`}
                    </span>
                  )}
                </div>
                {agora && (
                  <div className="mt-1.5 h-1 rounded-full bg-neutral-100">
                    <div
                      className={cn(
                        'h-1 rounded-full',
                        estourou
                          ? 'bg-red-600'
                          : prazo - d <= 2
                            ? 'bg-amber-500'
                            : 'bg-neutral-900',
                      )}
                      style={{ width: `${Math.min(100, (d / prazo) * 100)}%` }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
      {children && (
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-neutral-100 px-6 py-4">
          {children}
        </div>
      )}
    </div>
  );
}

function fmdIntervalo(de: string, ate: string | null): string {
  return ate ? `${fmtDia(de)} → ${fmtDia(ate)}` : fmtDia(de);
}
