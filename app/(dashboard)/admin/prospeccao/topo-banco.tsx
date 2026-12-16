import Link from 'next/link';
import { ArrowRight, Moon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { META_DIARIA } from '@/lib/prospeccao/distribuir';

/** "2026-12-15" → "15/12". */
export function diaCurto(dia: string): string {
  return dia.slice(5).split('-').reverse().join('/');
}

export type Noite = {
  dia: string;
  novos: number;
  top: { tribunal: string; novos: number | null }[];
  pendentes: number;
};

/**
 * Faixa "Noite de 15/12: N processos novos · TJSP 412 · …" dentro do topo do
 * Banco. O link leva pro lote da noite (?lote=diario:<dia>), como antes.
 */
export function FaixaNoite({ noite }: { noite: Noite }) {
  return (
    <Link
      href={`/admin/prospeccao?lote=${encodeURIComponent(`diario:${noite.dia}`)}`}
      className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-full bg-white/15 px-4 py-2 text-sm transition hover:bg-white/25"
    >
      <Moon className="size-4 shrink-0" />
      <span className="font-semibold">
        Noite de {diaCurto(noite.dia)}: {noite.novos.toLocaleString('pt-BR')} processos novos
      </span>
      {noite.top.length > 0 && (
        <span className="text-white/80">
          {noite.top.map((t) => `${t.tribunal} ${t.novos}`).join(' · ')}
        </span>
      )}
      {noite.pendentes > 0 && (
        <span className="text-amber-200">· {noite.pendentes} tribunais ainda na fila</span>
      )}
      <ArrowRight className="size-4 shrink-0" />
    </Link>
  );
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/);
  return (
    (partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')
  ).toUpperCase();
}

/** "Ana Maria Souza" → "Ana S." (cabe no cartão). */
function nomeCurto(nome: string): string {
  const partes = nome.trim().split(/\s+/);
  return partes.length > 1 ? `${partes[0]} ${partes[partes.length - 1][0]}.` : partes[0];
}

/**
 * Quanto cada pessoa da equipe já tem na pasta do próximo dia útil, contra a
 * meta diária. Mesmos dados que a janela de distribuir usa (novos por dono e
 * por dia), então o número aqui e o aviso de "passa da meta" lá batem.
 */
export function PastasAmanha({
  equipe,
  dia,
  rotulo,
}: {
  equipe: { id: string; nome: string; novosPorDia: Record<string, number> }[];
  dia: string;
  rotulo: string;
}) {
  const linhas = equipe.map((p) => ({ ...p, tem: p.novosPorDia[dia] ?? 0 }));
  const livres = linhas.reduce((a, l) => a + Math.max(0, META_DIARIA - l.tem), 0);
  return (
    <div className="w-full rounded-xl bg-white/10 px-4 py-3 ring-1 ring-white/20 sm:w-80">
      <div className="mb-2 flex items-baseline justify-between gap-3 text-xs">
        <span className="font-semibold">
          Pastas de {rotulo.toLowerCase()} ({diaCurto(dia)})
        </span>
        <span className="text-white/75">
          {livres} de {linhas.length * META_DIARIA} vagas livres
        </span>
      </div>
      {linhas.length === 0 ? (
        <p className="text-xs text-white/75">Ninguém da equipe recebe credor ainda.</p>
      ) : (
        <ul className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
          {linhas.map((l) => (
            <li key={l.id} className="flex items-center gap-2 text-sm">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white text-[10px] font-semibold text-[#2f5fe3]">
                {iniciais(l.nome)}
              </span>
              <span className="w-24 truncate">{nomeCurto(l.nome)}</span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/20">
                <span
                  className={cn(
                    'block h-full rounded-full',
                    l.tem > META_DIARIA ? 'bg-amber-300' : 'bg-white',
                  )}
                  style={{ width: `${Math.min(100, (l.tem / META_DIARIA) * 100)}%` }}
                />
              </span>
              <span className="w-12 text-right text-xs tabular-nums">
                {l.tem}/{META_DIARIA}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
