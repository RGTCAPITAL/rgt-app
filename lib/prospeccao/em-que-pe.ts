/**
 * "Em que pé está": a coluna do Banco de processos que troca os selos de
 * código (7, 10, X1…) por uma frase que o estagiário entende de primeira.
 * Pedido do Renato na reunião de 03/12/2026: "fala linguagem do estagiário,
 * ele não sabe o que é isso".
 *
 * Sai dos mesmos alertas que a plataforma já detecta nas publicações do
 * Diário (lib/djen/red-flags.ts). A frase principal é o alerta que mais pesa;
 * os outros que importam viram uma lista curta embaixo.
 */

export type TomSituacao = 'bom' | 'atencao' | 'ruim' | 'neutro';

export type SituacaoProcesso = {
  frase: string;
  tom: TomSituacao;
  /** Outras coisas que valem saber, já em português simples. */
  outras: string[];
};

/** Ordem = prioridade: o primeiro que aparecer vira a frase principal. */
const FRASES: { codigos: readonly string[]; frase: string; tom: TomSituacao }[] = [
  { codigos: ['1', '1a', '1b', '1c'], frase: 'Já foi vendido pra outro comprador', tom: 'ruim' },
  { codigos: ['2'], frase: 'Um fundo já entrou no processo', tom: 'ruim' },
  { codigos: ['4'], frase: 'Pode já ter sido pago', tom: 'ruim' },
  { codigos: ['8'], frase: 'Tem penhora: parte do dinheiro está presa', tom: 'atencao' },
  { codigos: ['7'], frase: 'Credor faleceu: falar com os herdeiros', tom: 'atencao' },
  { codigos: ['3a'], frase: 'Parte do crédito está sendo vendida', tom: 'atencao' },
  { codigos: ['3'], frase: 'Pode ter parte já vendida', tom: 'atencao' },
  { codigos: ['4e'], frase: 'Execução extinta: ler antes de ligar', tom: 'atencao' },
  { codigos: ['5'], frase: 'Processo suspenso: vai demorar', tom: 'atencao' },
  { codigos: ['10'], frase: 'Ainda tem recurso', tom: 'atencao' },
  { codigos: ['X1'], frase: 'Juiz mandou expedir o precatório', tom: 'bom' },
  { codigos: ['X4'], frase: 'Cita RPV: conferir o tipo', tom: 'neutro' },
  { codigos: ['9'], frase: 'Ação ganha, sem recurso', tom: 'bom' },
  { codigos: ['8a'], frase: 'Devedor com bloqueio: pressão pra pagar', tom: 'bom' },
  { codigos: ['6'], frase: 'Regime especial de pagamento', tom: 'neutro' },
  { codigos: ['X3'], frase: 'Tem discussão de compensação de imposto', tom: 'neutro' },
  { codigos: ['X2'], frase: 'Fala em acordo ou deságio', tom: 'neutro' },
];

/** Quantas "outras" cabem embaixo da frase. */
const MAX_OUTRAS = 2;

export function emQuePe(row: {
  red_flags: readonly string[];
  judit_status: string;
  tipo_requisicao?: string | null;
  fonte_lote?: string;
}): SituacaoProcesso {
  // Veio de "Conferir planilha": o número já é o do precatório, então o ofício
  // que o Diário cita (X1) é passado.
  const jaExpedido = !!row.fonte_lote?.startsWith('conferida_');
  const achadas = FRASES.filter(
    (f) =>
      f.codigos.some((c) => row.red_flags.includes(c)) && !(jaExpedido && f.codigos.includes('X1')),
  );
  // RPV a RGT não compra: só perde pra alerta que já descarta (vendido, pago).
  if (row.tipo_requisicao === 'RPV' && achadas[0]?.tom !== 'ruim') {
    return {
      frase: 'É RPV: valor pequeno, paga rápido',
      tom: 'atencao',
      outras: achadas
        .filter((f) => !f.codigos.includes('X4') && !f.codigos.includes('X1'))
        .slice(0, MAX_OUTRAS)
        .map((f) => f.frase),
    };
  }
  if (achadas.length > 0) {
    const [principal, ...resto] = achadas;
    return {
      frase: principal.frase,
      tom: principal.tom,
      outras: resto.slice(0, MAX_OUTRAS).map((f) => f.frase),
    };
  }
  if (jaExpedido) return { frase: 'Já é precatório, na fila de pagamento', tom: 'bom', outras: [] };
  // judit_status é a coluna herdada da Judit; hoje quem grava é a consulta ao
  // Diário (DJEN). 'ok' = achou publicação.
  if (row.judit_status === 'ok') {
    return { frase: 'Sem novidade no Diário', tom: 'neutro', outras: [] };
  }
  if (row.judit_status === 'not_found') {
    return { frase: 'Não achado no Diário', tom: 'neutro', outras: [] };
  }
  return { frase: 'Ainda não consultado no Diário', tom: 'neutro', outras: [] };
}

/** Faixas de valor do filtro (pedido do Renato: 100–250 mil, 250–500 mil…). */
export const FAIXAS_VALOR: {
  key: string;
  label: string;
  min: number | null;
  max: number | null;
}[] = [
  { key: 'ate100', label: 'Até 100 mil', min: null, max: 100_000 },
  { key: '100-250', label: '100 a 250 mil', min: 100_000, max: 250_000 },
  { key: '250-500', label: '250 a 500 mil', min: 250_000, max: 500_000 },
  { key: '500-1mi', label: '500 mil a 1 mi', min: 500_000, max: 1_000_000 },
  { key: '1-2mi', label: '1 a 2 mi', min: 1_000_000, max: 2_000_000 },
  { key: 'acima2mi', label: 'Acima de 2 mi', min: 2_000_000, max: null },
  { key: 'sem', label: 'Sem valor', min: null, max: null },
];
