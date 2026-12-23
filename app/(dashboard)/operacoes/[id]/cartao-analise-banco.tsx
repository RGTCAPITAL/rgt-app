import { AlertTriangle, Quote, Sparkles } from 'lucide-react';
import type { AnaliseBanco } from '@/lib/triagem/para-operacao';
import { DECISAO_TEXTO, type Decisao } from '@/lib/triagem/schema';
import { cn } from '@/lib/utils';

/** No Banco o selo fala de ligar para o credor; para o advogado, do processo. */
const SELO: Record<Decisao, string> = {
  BOM: 'Sem sinal de problema',
  CONFERIR: 'Com dúvida',
  ACOMPANHAR: 'Ainda cedo',
  DESCARTAR: 'Não serve',
};

/**
 * O que a IA achou deste processo no Banco, só para ler (pedido do Mateo,
 * 23/12/2026). Fechado mostra a conclusão; provas e dúvidas abrem no clique.
 */
export function CartaoAnaliseBanco({ a }: { a: AnaliseBanco }) {
  const temMais =
    !!a.fase || a.provas.length > 0 || a.duvidas.length > 0 || a.pendencias.length > 0;
  return (
    <section className="rounded-lg border border-neutral-200 bg-white p-5 text-sm">
      <h3 className="flex items-center gap-2 text-base font-semibold text-neutral-900">
        <Sparkles className="size-4 text-neutral-500" />O que a IA viu antes da ligação ao credor
      </h3>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'rounded-md px-2 py-0.5 text-xs font-semibold',
            DECISAO_TEXTO[a.decisao].cls,
          )}
        >
          {SELO[a.decisao]}
        </span>
        <span className="text-neutral-600">
          lido em {new Date(a.data).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
        </span>
      </div>
      {a.motivo && <p className="mt-2 text-neutral-900">{a.motivo}</p>}

      {temMais && (
        <details className="mt-3">
          <summary className="cursor-pointer font-medium text-sky-700 hover:underline">
            Ver provas e dúvidas
          </summary>
          <div className="mt-3 space-y-4">
            {a.fase && (
              <p className="text-neutral-800">
                <span className="font-medium text-neutral-900">Fase:</span> {a.fase}
              </p>
            )}
            {a.pendencias.length > 0 && (
              <div>
                <h4 className="mb-1.5 font-medium text-neutral-900">O que falta saber</h4>
                <ul className="list-disc space-y-1 pl-4 text-neutral-700">
                  {a.pendencias.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </div>
            )}
            {a.provas.length > 0 && (
              <div>
                <h4 className="mb-1.5 font-medium text-neutral-900">Provas no processo</h4>
                <ul className="space-y-2">
                  {a.provas.map((p, i) => (
                    <li key={i} className="rounded-lg bg-neutral-50 px-3 py-2.5 text-neutral-800">
                      <Quote className="mr-1 inline size-3 text-neutral-400" />
                      {p.trecho}
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
                        {p.data}
                        {!p.confere && (
                          <span className="flex items-center gap-1 text-sm text-amber-700">
                            <AlertTriangle className="size-3" />
                            trecho não encontrado no texto
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {a.duvidas.length > 0 && (
              <div>
                <h4 className="mb-1.5 font-medium text-neutral-900">Dúvidas que a IA investigou</h4>
                <ul className="space-y-3">
                  {a.duvidas.map((d, i) => (
                    <li key={i}>
                      <div className="font-medium text-neutral-900">{d.pergunta}</div>
                      <div className="text-neutral-700">{d.resposta}</div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </details>
      )}
    </section>
  );
}
