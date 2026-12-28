import { AVISO_TEXTO, type ItemConferencia } from '@/lib/conferencia/tipos';
import { cn } from '@/lib/utils';
import { COR, rotuloDe, type Chave } from './textos';

/** A situação em uma etiqueta pequena, com a quantidade quando for placar. */
export function Etiqueta({ situacao, qtd }: { situacao: Chave; qtd?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        COR[situacao].etiqueta,
      )}
    >
      {qtd !== undefined && <b className="font-semibold tabular-nums">{qtd}</b>}
      {rotuloDe(situacao)}
    </span>
  );
}

export function Avisos({ item }: { item: ItemConferencia }) {
  if (item.avisos.length === 0 && !item.prospeccaoId) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {item.avisos.map((a) => (
        <span
          key={a}
          className="rounded-full bg-[#fef3c7] px-2 py-0.5 text-xs font-medium whitespace-nowrap text-[#92400e]"
        >
          {AVISO_TEXTO[a]}
        </span>
      ))}
      {item.prospeccaoId && (
        <span className="rounded-full bg-[#eef3ff] px-2 py-0.5 text-xs font-medium whitespace-nowrap text-[#2f5fe3]">
          Já no Banco
        </span>
      )}
    </div>
  );
}
