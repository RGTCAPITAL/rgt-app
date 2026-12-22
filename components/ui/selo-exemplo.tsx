import { FlaskConical } from 'lucide-react';

/**
 * Marca visual de registro de demonstração.
 *
 * Existe porque o banco mistura dado inventado (operações e leads de seed,
 * criados pra testar o fluxo) com dado real (prospecções do TRT19,
 * publicações do DJEN). Quem entra pela primeira vez não tem como saber a
 * diferença, e nome inventado parece gente de verdade.
 *
 * Quando os dados de demo forem limpos, o selo some sozinho — nenhum
 * registro vai ter `is_exemplo` verdadeiro.
 *
 * Cinza de propósito (22/12/2026): o roxo antigo se confundia com a cor de
 * Operações, e o globals.css já o pintava de cinza. A palavra "exemplo" fica
 * visível; o `title` é só um extra para quem passa o mouse.
 */
export function SeloExemplo({ className = '' }: { className?: string }) {
  return (
    <span
      title="Registro de demonstração — não é uma operação real da RGT"
      className={`inline-flex shrink-0 items-center gap-1 rounded-md border border-neutral-300 bg-neutral-100 px-1.5 py-0.5 text-xs font-medium text-neutral-700 ${className}`}
    >
      <FlaskConical className="size-3" aria-hidden />
      exemplo
    </span>
  );
}
