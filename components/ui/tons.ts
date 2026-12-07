/**
 * As cores do app: uma por área, como na Lajedo (pedido do Mateo, 07/12/2026).
 *
 * Em hex de propósito. O globals.css ainda pinta de cinza as classes
 * emerald/blue/violet/rose espalhadas pelo app (paleta P&B de 21/09), e estas
 * não podem cair nessa regra. Mudou uma cor de área, muda só aqui.
 */
export type Tom = 'azul' | 'verde' | 'indigo' | 'ceu' | 'violeta' | 'ardosia' | 'vermelho' | 'ambar';

/** Faixa colorida do topo da página. */
export const TOPO: Record<Tom, string> = {
  azul: 'bg-[linear-gradient(to_right,#1d4ed8,#2563eb)]',
  verde: 'bg-[linear-gradient(to_right,#15803d,#16a34a)]',
  indigo: 'bg-[linear-gradient(to_right,#4338ca,#6366f1)]',
  ceu: 'bg-[linear-gradient(to_right,#0369a1,#0284c7)]',
  violeta: 'bg-[linear-gradient(to_right,#6d28d9,#8b5cf6)]',
  ardosia: 'bg-[linear-gradient(to_right,#334155,#475569)]',
  vermelho: 'bg-[linear-gradient(to_right,#b91c1c,#dc2626)]',
  ambar: 'bg-[linear-gradient(to_right,#b45309,#d97706)]',
};

/** Texto na cor da área (botão branco do topo, links). */
export const TEXTO: Record<Tom, string> = {
  azul: 'text-[#1d4ed8]',
  verde: 'text-[#15803d]',
  indigo: 'text-[#4338ca]',
  ceu: 'text-[#0369a1]',
  violeta: 'text-[#6d28d9]',
  ardosia: 'text-[#334155]',
  vermelho: 'text-[#b91c1c]',
  ambar: 'text-[#b45309]',
};

/** Quadradinho claro com o ícone na cor da área, ao lado de um número. */
export const ICONE: Record<Tom, string> = {
  azul: 'bg-[#eff6ff] text-[#1d4ed8]',
  verde: 'bg-[#f0fdf4] text-[#15803d]',
  indigo: 'bg-[#eef2ff] text-[#4338ca]',
  ceu: 'bg-[#f0f9ff] text-[#0369a1]',
  violeta: 'bg-[#f5f3ff] text-[#6d28d9]',
  ardosia: 'bg-[#f1f5f9] text-[#334155]',
  vermelho: 'bg-[#fef2f2] text-[#b91c1c]',
  ambar: 'bg-[#fffbeb] text-[#b45309]',
};

/** Cartão clicável: sobe um pouco no mouse e afunda no clique. */
export const CARTAO_VIVO =
  'transition duration-200 hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-md active:translate-y-0 active:scale-[0.99] motion-reduce:transform-none';
