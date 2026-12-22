'use client';

import { useTransition } from 'react';
import { AlertTriangle, Phone, Quote, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { DECISAO_TEXTO, QUEM_RESOLVE_TEXTO, type TriagemDaTela } from '@/lib/triagem/schema';
import { cn } from '@/lib/utils';
import { triarProcesso } from './triagem-action';

const CONFIANCA = { alta: 'alta', media: 'média', baixa: 'baixa' } as const;

/**
 * Painel do processo: o que a IA decidiu, por quê e com que prova. A IA só
 * sugere; descartar e distribuir continuam nos botões do rodapé.
 */
export function TriagemSecao({
  prospeccaoId,
  triagem,
  podeAnalisar,
}: {
  prospeccaoId: string;
  triagem: TriagemDaTela | undefined;
  podeAnalisar: boolean;
}) {
  const [lendo, iniciar] = useTransition();
  const r = triagem?.resultado;
  const quem = r ? QUEM_RESOLVE_TEXTO[r.quem_resolve] : null;

  function analisar() {
    iniciar(async () => {
      const res = await triarProcesso(prospeccaoId);
      if (res.ok) toast.success(`A IA terminou: ${res.rotulo}.`);
      else toast.error(res.error);
    });
  }

  return (
    <section className="border-t border-neutral-200 px-6 py-5 text-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-semibold text-neutral-900">
          <Sparkles className="size-4 text-neutral-500" />
          Análise da IA
        </h3>
        {podeAnalisar && (
          <Button variant="outline" size="sm" onClick={analisar} disabled={lendo}>
            {lendo && <Spinner className="size-3.5" />}
            {lendo ? 'Lendo o processo…' : triagem ? 'Ler de novo' : 'Analisar'}
          </Button>
        )}
      </div>

      {!triagem || !r ? (
        <p className="text-neutral-700">
          {lendo
            ? 'Leva de um a três minutos. Você pode continuar olhando o processo.'
            : 'A IA ainda não leu este processo.'}
        </p>
      ) : (
        <div className="space-y-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                title={DECISAO_TEXTO[triagem.decisao].explica}
                className={cn(
                  'rounded-md px-2 py-0.5 text-xs font-semibold',
                  DECISAO_TEXTO[triagem.decisao].cls,
                )}
              >
                {DECISAO_TEXTO[triagem.decisao].rotulo}
              </span>
              <span className="text-sm text-neutral-600">
                Confiança {CONFIANCA[r.confianca]} · lido em{' '}
                {new Date(triagem.created_at).toLocaleDateString('pt-BR', {
                  timeZone: 'America/Maceio',
                })}
              </span>
            </div>
            <p className="mt-2 text-neutral-900">{r.motivo_em_uma_frase}</p>
          </div>

          {r.gancho_para_ligacao && (
            <p className="flex gap-2 rounded-lg bg-sky-50 px-3 py-2.5 text-sky-900">
              <Phone className="mt-0.5 size-4 shrink-0" />
              <span>
                <b className="font-semibold">Para a ligação:</b> {r.gancho_para_ligacao}
              </span>
            </p>
          )}

          <dl className="grid grid-cols-[110px_1fr] gap-y-3">
            <dt className="text-neutral-500">Credor</dt>
            <dd className="text-neutral-900">
              {r.credor || 'não identificado'}
              {/* Os outros credores abrem no clique, não no "passar o mouse". */}
              {r.outros_credores.length > 0 && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-sky-700 hover:underline">
                    e mais {r.outros_credores.length}
                  </summary>
                  <ul className="mt-1 space-y-0.5 text-neutral-700">
                    {r.outros_credores.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </details>
              )}
            </dd>
            <dt className="text-neutral-500">Quem deve</dt>
            <dd className="text-neutral-900">{r.devedor || 'não identificado'}</dd>
            <dt className="text-neutral-500">Fase</dt>
            <dd className="text-neutral-900">{r.fase}</dd>
            {r.valor_do_credor > 0 && (
              <>
                <dt className="text-neutral-500">Valor citado</dt>
                <dd className="text-neutral-900 tabular-nums">
                  {r.valor_do_credor.toLocaleString('pt-BR', {
                    style: 'currency',
                    currency: 'BRL',
                  })}
                </dd>
              </>
            )}
            {quem && (
              <>
                <dt className="text-neutral-500">Próximo passo</dt>
                <dd className="text-neutral-900">{quem}</dd>
              </>
            )}
          </dl>

          {r.pendencias.length > 0 && (
            <div>
              <h4 className="mb-1.5 font-medium text-neutral-900">O que falta saber</h4>
              <ul className="list-disc space-y-1 pl-4 text-neutral-700">
                {r.pendencias.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </div>
          )}

          {r.provas.length > 0 && (
            <div>
              <h4 className="mb-1.5 font-medium text-neutral-900">Provas no processo</h4>
              <ul className="space-y-2">
                {r.provas.map((p, i) => (
                  <li key={i} className="rounded-lg bg-neutral-50 px-3 py-2.5 text-neutral-800">
                    <Quote className="mr-1 inline size-3 text-neutral-400" />
                    {p.trecho}
                    <span className="mt-1 flex items-center gap-1.5 text-xs text-neutral-500">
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

          {r.duvidas.length > 0 && (
            <details>
              <summary className="cursor-pointer text-neutral-700 hover:text-neutral-900">
                Dúvidas que a IA investigou ({r.duvidas.length})
              </summary>
              <ul className="mt-2 space-y-3">
                {r.duvidas.map((d, i) => (
                  <li key={i}>
                    <div className="font-medium text-neutral-900">{d.pergunta}</div>
                    <div className="text-neutral-700">{d.resposta}</div>
                    <div className="text-neutral-700 italic">{d.como_resolveu}</div>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
