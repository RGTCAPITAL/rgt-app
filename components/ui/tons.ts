/**
 * As cores do app: uma por área, como na Lajedo (pedido do Mateo, 07/12/2026).
 * Revisão de design de 16/12/2026: faixa do topo em cor chapada (sem degradê),
 * uma por área — Início índigo, Banco cobalto, CRM petróleo, Conversas
 * esmeralda, Operações violeta, Tarefas e administração ardósia.
 *
 * Em hex de propósito. O globals.css ainda pinta de cinza as classes
 * emerald/blue/violet/rose espalhadas pelo app (paleta P&B de 21/09), e estas
 * não podem cair nessa regra. Mudou uma cor de área, muda só aqui.
 */
export type Tom =
  | 'azul'
  | 'verde'
  | 'indigo'
  | 'ceu'
  | 'violeta'
  | 'ardosia'
  | 'vermelho'
  | 'ambar'
  // Áreas (faixa do topo de cada página)
  | 'inicio'
  | 'banco'
  | 'crm'
  | 'conversas'
  | 'operacoes';


/** Faixa colorida do topo da página: cor chapada, sem degradê (16/12/2026). */
export const TOPO: Record<Tom, string> = {
  azul: 'bg-[#1d4ed8]',
  verde: 'bg-[#15803d]',
  indigo: 'bg-[#4338ca]',
  ceu: 'bg-[#0369a1]',
  violeta: 'bg-[#6d28d9]',
  ardosia: 'bg-[#475569]',
  vermelho: 'bg-[#b91c1c]',
  ambar: 'bg-[#b45309]',
  inicio: 'bg-[#4f46d8]',
  banco: 'bg-[#2f5fe3]',
  crm: 'bg-[#0e7c86]',
  conversas: 'bg-[#14855a]',
  operacoes: 'bg-[#6d3fc8]',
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
  inicio: 'text-[#4f46d8]',
  banco: 'text-[#2f5fe3]',
  crm: 'text-[#0e7c86]',
  conversas: 'text-[#14855a]',
  operacoes: 'text-[#6d3fc8]',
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
  inicio: 'bg-[#eef0ff] text-[#4f46d8]',
  banco: 'bg-[#eef3ff] text-[#2f5fe3]',
  crm: 'bg-[#e8f6f7] text-[#0e7c86]',
  conversas: 'bg-[#e9f6ef] text-[#14855a]',
  operacoes: 'bg-[#f3eefc] text-[#6d3fc8]',
};

/** Cartão clicável: sobe um pouco no mouse e afunda no clique. */
export const CARTAO_VIVO =
  'transition duration-200 hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-md active:translate-y-0 active:scale-[0.99] motion-reduce:transform-none';
