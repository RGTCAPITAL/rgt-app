'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Spinner } from '@/components/ui/spinner';
import { tempoEstimado } from '@/lib/conferencia/planilha';
import { fmtNum } from '../textos';

// Lista grande leva horas: de minuto em minuto basta, e a página aberta não
// fica chamando o servidor à toa.
const ritmo = (pendentes: number) => (pendentes > 100 ? 60_000 : 15_000);

/**
 * O andamento. Atualizar a página também faz a conferência continuar: cada vez
 * que ela é montada, o servidor consulta mais um tanto.
 */
export function Acompanhar({
  conferidos,
  pendentes,
  total,
  paradoAte,
}: {
  conferidos: number;
  pendentes: number;
  total: number;
  /** O Diário não atendeu: a hora em que a plataforma tenta de novo. */
  paradoAte: string | null;
}) {
  const router = useRouter();
  const cadaMs = ritmo(pendentes);
  useEffect(() => {
    const atualizar = () => {
      if (!document.hidden) router.refresh();
    };
    const t = setInterval(atualizar, cadaMs);
    // Voltou para a aba: mostra o que andou sem esperar a próxima volta.
    document.addEventListener('visibilitychange', atualizar);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', atualizar);
    };
  }, [router, cadaMs]);

  const pct = total === 0 ? 0 : ((total - pendentes) / total) * 100;
  return (
    <section
      role="status"
      className="space-y-3 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="flex items-center gap-2 text-base font-semibold text-neutral-900 tabular-nums">
          <Spinner className="text-[#2f5fe3]" />
          {fmtNum(conferidos)} de {fmtNum(total)} conferidos
        </span>
        {pendentes > 0 && !paradoAte && (
          <span className="text-sm text-neutral-700">Ainda leva {tempoEstimado(pendentes)}</span>
        )}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-neutral-200">
        <div
          className="h-full rounded-full bg-[#2f5fe3] transition-[width] duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>
      {paradoAte && (
        <p className="text-sm font-medium text-amber-800">
          O Diário não está respondendo agora. A plataforma tenta de novo sozinha às {paradoAte}.
        </p>
      )}
      <p className="text-sm text-neutral-700">
        Pode fechar esta página: o sino avisa quando terminar.
      </p>
    </section>
  );
}
