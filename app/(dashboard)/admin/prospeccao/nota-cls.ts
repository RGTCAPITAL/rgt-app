/** Nota por cor (16/12/2026): verde a partir de 60, amarelo de 35 a 59,
 *  vermelho abaixo de 35; bloqueada também vermelha, com o ícone de alerta.
 *  Arquivo próprio porque a tabela e o painel lateral usam as mesmas cores. */
export const NOTA_CLS = {
  alta: 'bg-[#dcfce7] text-[#166534] ring-1 ring-[#bbf7d0]',
  media: 'bg-[#fef3c7] text-[#92400e] ring-1 ring-[#fde68a]',
  baixa: 'bg-[#fee2e2] text-[#b91c1c] ring-1 ring-[#fecaca]',
  bloqueada: 'bg-[#fee2e2] text-[#b91c1c] ring-1 ring-[#fecaca]',
} as const;
