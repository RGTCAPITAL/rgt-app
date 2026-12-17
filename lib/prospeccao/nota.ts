/**
 * Nota do processo (0 a 100) pra ordenar o Banco de processos em "Melhores
 * primeiro". Pedido do Renato na reunião de 03/12/2026: a gestão escolhe os
 * melhores e manda pros estagiários; o app tem que trazer os melhores no topo.
 *
 * É uma regra grátis, feita só com o que o banco já tem (alertas do Diário,
 * devedor, valor, ano de pagamento, nome do credor). Os pesos são o ponto de
 * partida; o Renato ajusta depois.
 *
 * ⚠️ A ordenação roda no banco, na função `nota_processo` (migrations 060 e 065),
 * porque são ~10 mil linhas e o Supabase não ordena por conta feita no app.
 * Esta versão em TypeScript existe pra explicar a nota na tela ("por que 85?").
 * Mudou um peso aqui, muda lá também (nova migration), senão a ordem e a nota
 * mostrada deixam de bater.
 */

import { CODIGOS_ALERTA_GRAVE } from '@/lib/djen/red-flags';

export type LinhaNota = {
  red_flags: readonly string[];
  tipo_requisicao: string | null;
  cedente_nome_provavel: string | null;
  advogado_nome: string | null;
  esfera: string | null;
  valor_face: number | null;
  vencimento_ano: number | null;
};

/** Um motivo da nota, já em português simples. `pontos` negativo = pesa contra. */
export type Sinal = { texto: string; pontos: number };

export type Nota = {
  nota: number;
  /** Alerta de vendido, pago ou penhorado: nota 0, vai pro fim da lista. */
  bloqueado: boolean;
  sinais: Sinal[];
};

/** Pesos revistos em 17/12/2026 (RPV pro fim da fila). Mesmos números da função `nota_processo`. */
export const PESOS = {
  precatorioExpedido: 25,
  oficioSemTipo: 10,
  nomeDoCredor: 20,
  devedorFederal: 15,
  devedorEstadual: 10,
  valorAcima100mil: 15,
  valor50a100mil: 5,
  pagaAteAnoQueVem: 10,
  pagaEmDoisAnos: 5,
  acaoGanha: 5,
  advogado: 5,
  recursoPendente: -10,
  suspenso: -10,
  regimeEspecial: -10,
  credorFaleceu: -5,
  rpv: -60,
  devedorMunicipal: -60,
  provavelRpv: -20,
} as const;

const temTexto = (s: string | null) => Boolean(s?.trim());

export function notaProcesso(row: LinhaNota, anoAtual: number): Nota {
  const flags = row.red_flags;
  if (flags.some((c) => CODIGOS_ALERTA_GRAVE.has(c))) {
    return {
      nota: 0,
      bloqueado: true,
      sinais: [{ texto: 'Pode já ter sido vendido, pago ou penhorado', pontos: 0 }],
    };
  }

  const sinais: Sinal[] = [];
  const add = (cond: boolean, texto: string, pontos: number) => {
    if (cond) sinais.push({ texto, pontos });
  };

  const tipo = row.tipo_requisicao;
  add(tipo === 'Precatório', 'Precatório já expedido', PESOS.precatorioExpedido);
  add(
    !tipo && flags.includes('X1'),
    'Pagamento já pedido, falta saber se é precatório ou RPV',
    PESOS.oficioSemTipo,
  );
  add(temTexto(row.cedente_nome_provavel), 'Nome do credor achado', PESOS.nomeDoCredor);
  add(row.esfera === 'Federal', 'Devedor federal', PESOS.devedorFederal);
  add(row.esfera === 'Estadual', 'Devedor estadual', PESOS.devedorEstadual);
  add(row.esfera === 'Municipal', 'Dívida de município', PESOS.devedorMunicipal);

  const v = row.valor_face;
  add(v !== null && v >= 100_000, 'Valor acima de R$ 100 mil', PESOS.valorAcima100mil);
  add(
    v !== null && v >= 50_000 && v < 100_000,
    'Valor entre R$ 50 e 100 mil',
    PESOS.valor50a100mil,
  );

  const ano = row.vencimento_ano;
  add(ano !== null && ano <= anoAtual + 1, `Paga até ${anoAtual + 1}`, PESOS.pagaAteAnoQueVem);
  add(ano === anoAtual + 2, `Paga em ${anoAtual + 2}`, PESOS.pagaEmDoisAnos);

  add(flags.includes('9'), 'Ação ganha, sem recurso', PESOS.acaoGanha);
  add(temTexto(row.advogado_nome), 'Advogado identificado', PESOS.advogado);

  add(flags.includes('10'), 'Ainda tem recurso', PESOS.recursoPendente);
  add(flags.includes('5'), 'Processo suspenso', PESOS.suspenso);
  add(flags.includes('6'), 'Regime especial de pagamento', PESOS.regimeEspecial);
  add(flags.includes('7'), 'Credor faleceu', PESOS.credorFaleceu);
  // A RGT não compra RPV: valor pequeno e o credor recebe em 60 dias. Vai pro
  // fim da fila, não some. X4 = o texto cita RPV: num precatório costuma ser só
  // a parte do advogado, então só pesa quando o tipo não é conhecido.
  add(tipo === 'RPV', 'É RPV: valor pequeno, paga rápido', PESOS.rpv);
  add(
    !tipo && flags.includes('X4') && !flags.includes('X1'),
    'Provável RPV (valor pequeno)',
    PESOS.provavelRpv,
  );

  const soma = sinais.reduce((a, s) => a + s.pontos, 0);
  return { nota: Math.max(0, Math.min(100, soma)), bloqueado: false, sinais };
}

/** Faixa de cor da nota na tela. */
export function faixaNota(
  nota: number,
  bloqueado: boolean,
): 'alta' | 'media' | 'baixa' | 'bloqueada' {
  if (bloqueado) return 'bloqueada';
  if (nota >= 60) return 'alta';
  if (nota >= 35) return 'media';
  return 'baixa';
}

export const ORDENS = [
  { key: 'melhores', label: 'Melhores primeiro' },
  { key: 'valor', label: 'Maior valor' },
  { key: 'recentes', label: 'Mais recentes' },
] as const;
export type Ordem = (typeof ORDENS)[number]['key'];

/** Sem parâmetro (ou valor desconhecido na URL), abre em "Melhores primeiro". */
export function resolverOrdem(param: string | undefined): Ordem {
  return ORDENS.some((o) => o.key === param) ? (param as Ordem) : 'melhores';
}
