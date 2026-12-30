/**
 * A lista do "Hoje" do estagiário (perfil Comercial): em que ordem ele
 * trabalha a pasta. Pedido do Renato: "meu estagiário eu não quero que ele
 * tenha dor de cabeça" — chega às 14h, abre a tela e segue de cima pra baixo.
 *
 * Puro: recebe os credores da pasta já lidos e o dia de hoje (São Paulo) e
 * devolve os grupos ordenados. A ordem é decidida aqui, no servidor, pra a
 * tela e o contador do menu dizerem a mesma coisa.
 *
 * Grupos, nesta ordem:
 *   1. Agora: retorno combinado por alguém pra hoje (ou que já passou).
 *   -  Operações esperando você: o credor já virou operação e a bola está com
 *      ele (pedido do jurídico, proposta pra mandar). Aparece logo depois do
 *      Agora, mas não entra na conta de credores do dia: uma DD de vários dias
 *      nunca deixaria a lista fechar (achado 5 do teste de 22/12).
 *   2. Novos: etapa Novo, mandados pra hoje ou antes. Com telefone primeiro,
 *      e dentro disso maior valor primeiro; sem telefone vai pro fim.
 *   3. Retomar conversa: em conversa, parados há DIAS_PARADO dias ou mais e
 *      sem retorno marcado pra frente.
 *   4. Trabalhados hoje: alguém registrou algo hoje (lib/crm/registro-hoje.ts).
 *      Quem voltou pra Novo sai daqui e volta pros Novos.
 */
import {
  diaSP,
  feitoHoje,
  type EtapaRegistrada,
  type Feito,
  type TarefaRegistrada,
} from './registro-hoje';
import type { EsperaOperacao } from './operacao-hoje';

export type RetornoHoje = {
  id: string;
  titulo: string;
  /** YYYY-MM-DD (tarefas.prazo é date, sem hora). */
  prazo: string | null;
  /** Nulo = tarefa de regra automática, não é retorno combinado. */
  criado_por_id: string | null;
  created_at: string;
};

export type CredorHoje = {
  id: string;
  nome: string;
  status: string;
  /** Desde quando está na etapa (migration 048). */
  status_desde: string;
  telefone: string | null;
  valor_processo: number | null;
  valor_proposta_indicativa: number | null;
  distribuido_para: string | null;
  /** Retornos ainda pendentes. */
  retornos: RetornoHoje[];
  /** Mudanças de etapa de hoje feitas por uma pessoa. */
  etapasHoje: readonly EtapaRegistrada[];
  /** Tarefas mexidas nos últimos DIAS_DE_REGISTRO dias, de qualquer situação. */
  tarefas: readonly TarefaRegistrada[];
  /** A operação em que o credor virou, se a pessoa a enxerga. */
  operacao: {
    id: string;
    etapa: string;
    precoAceito: boolean | null;
    espera: EsperaOperacao | null;
  } | null;
};

export type Grupo = 'agora' | 'operacoes' | 'novos' | 'retomar' | 'feitos';

export type ItemFila = {
  credor: CredorHoje;
  grupo: Grupo;
  /** Por que está aqui, em uma frase pro estagiário. */
  motivo: string;
  /** Texto curto da direita da lista (ex.: "sem telefone", "parado 9 dias"). */
  selo: string | null;
  /** Selo em vermelho/laranja: pede atenção. */
  seloAlerta: boolean;
  /** O último registro de hoje (só em "Trabalhados hoje"). */
  feito?: Feito;
};

export type FilaHoje = {
  agora: ItemFila[];
  /** Fora da conta do dia: total e pendentes não incluem. */
  operacoes: ItemFila[];
  novos: ItemFila[];
  retomar: ItemFila[];
  feitos: ItemFila[];
  /** Quantos credores ele tem hoje (trabalhados inclusive, operações não). */
  total: number;
  /** Ainda por fazer, na ordem da tela. */
  pendentes: ItemFila[];
};

/** Conversa parada há tantos dias volta pra lista (o kanban não avisa). */
export const DIAS_PARADO = 3;

/** Até quando a tela olha para trás atrás do último contato registrado. */
export const DIAS_DE_REGISTRO = 30;

const EM_CONVERSA = new Set(['em_contato', 'qualificado', 'proposta_enviada']);

/** Dias de calendário entre duas datas ISO (só a parte do dia). */
function diasEntre(de: string, ate: string): number {
  const a = Date.parse(`${de.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${ate}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

const valorDe = (c: CredorHoje) => c.valor_proposta_indicativa ?? c.valor_processo;

/** Maior valor primeiro; sem valor por último; empate pelo nome (ordem estável). */
function porValor(a: CredorHoje, b: CredorHoje): number {
  const va = valorDe(a);
  const vb = valorDe(b);
  if (va !== vb) {
    if (va === null) return 1;
    if (vb === null) return -1;
    return vb - va;
  }
  return a.nome.localeCompare(b.nome, 'pt-BR');
}

/** Retorno que uma pessoa combinou pra hoje ou antes, o mais antigo primeiro. */
function retornoVencido(c: CredorHoje, hoje: string): RetornoHoje | null {
  return (
    c.retornos
      .filter((r) => r.criado_por_id && r.prazo && r.prazo <= hoje)
      .sort((a, b) => a.prazo!.localeCompare(b.prazo!))[0] ?? null
  );
}

/**
 * Desde quando a conversa está parada: a entrada na etapa ou o último registro
 * de uma pessoa, o que for mais novo. Só pela etapa, quem respondeu ontem
 * voltava hoje como "parada há 5 dias".
 */
function paradaDesde(c: CredorHoje): string {
  return c.tarefas
    .filter((t) => t.criado_por_id && t.status !== 'cancelada')
    .flatMap((t) => [t.created_at, t.concluida_em])
    .reduce<string>((m, iso) => (iso && Date.parse(iso) > Date.parse(m) ? iso : m), c.status_desde);
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function montarFila(credores: readonly CredorHoje[], hoje: string): FilaHoje {
  const agora: { item: ItemFila; prazo: string }[] = [];
  const novos: ItemFila[] = [];
  const retomar: { item: ItemFila; dias: number }[] = [];
  const operacoes: ItemFila[] = [];
  const feitos: (ItemFila & { feito: Feito })[] = [];

  for (const c of credores) {
    // Virou operação e a bola está com ele: vale o que falta fazer agora,
    // mesmo que tenha virado hoje.
    if (c.status === 'ganho' && c.operacao?.espera) {
      operacoes.push({
        credor: c,
        grupo: 'operacoes',
        motivo: c.operacao.espera.detalhe,
        selo: null,
        seloAlerta: false,
      });
      continue;
    }
    const feito = feitoHoje({ ...c, etapas: c.etapasHoje }, hoje);
    const fechado = c.status === 'ganho' || c.status === 'perdido';
    const r = fechado ? null : retornoVencido(c, hoje);
    // Registrou e depois combinou voltar ainda hoje: o que vale é o combinado.
    const combinouDepois =
      !!r &&
      !!feito &&
      c.retornos.some(
        (x) =>
          x.criado_por_id &&
          x.prazo &&
          x.prazo <= hoje &&
          Date.parse(x.created_at) > Date.parse(feito.quando),
      );
    if (feito && !combinouDepois) {
      feitos.push({ credor: c, grupo: 'feitos', motivo: '', selo: null, seloAlerta: false, feito });
      continue;
    }
    // Ganho e Perdido de outro dia não são trabalho de hoje.
    if (fechado) continue;

    if (r) {
      const atrasado = r.prazo! < hoje;
      agora.push({
        prazo: r.prazo!,
        item: {
          credor: c,
          grupo: 'agora',
          motivo: atrasado
            ? `Você combinou retorno pra ${ddmm(r.prazo!)} e ainda não falou: "${r.titulo}".`
            : `Você combinou retorno pra hoje: "${r.titulo}".`,
          selo: atrasado ? `atrasado desde ${ddmm(r.prazo!)}` : 'combinado pra hoje',
          seloAlerta: true,
        },
      });
      continue;
    }

    if (c.status === 'novo') {
      // Mandado pra amanhã ainda não é de hoje.
      if (c.distribuido_para && c.distribuido_para > hoje) continue;
      novos.push({
        credor: c,
        grupo: 'novos',
        motivo: '',
        selo: c.telefone ? 'msg pronta' : 'sem telefone',
        seloAlerta: !c.telefone,
      });
      continue;
    }

    if (EM_CONVERSA.has(c.status)) {
      // Retorno marcado pra frente: já tem dia certo pra voltar, não é hoje.
      const temFuturo = c.retornos.some((x) => x.criado_por_id && x.prazo && x.prazo > hoje);
      const dias = diasEntre(diaSP(paradaDesde(c)), hoje);
      if (temFuturo || dias < DIAS_PARADO) continue;
      const proposta = c.status === 'proposta_enviada';
      retomar.push({
        dias,
        item: {
          credor: c,
          grupo: 'retomar',
          motivo: proposta
            ? `A proposta foi enviada há ${dias} dias e ele não respondeu. Vale lembrar.`
            : `A conversa está parada há ${dias} dias. Mande a retomada.`,
          selo: proposta ? 'lembrar proposta' : `parado ${dias} dias`,
          seloAlerta: !proposta,
        },
      });
    }
  }

  agora.sort((a, b) => a.prazo.localeCompare(b.prazo) || porValor(a.item.credor, b.item.credor));
  // Com telefone primeiro (dá pra mandar agora), depois maior valor.
  novos.sort(
    (a, b) =>
      Number(!a.credor.telefone) - Number(!b.credor.telefone) || porValor(a.credor, b.credor),
  );
  novos.forEach((it, i) => {
    it.motivo = motivoNovo(it.credor, i === 0, hoje);
  });
  retomar.sort((a, b) => b.dias - a.dias || porValor(a.item.credor, b.item.credor));
  operacoes.sort((a, b) => porValor(a.credor, b.credor));
  // Os últimos trabalhados em cima.
  feitos.sort((a, b) => Date.parse(b.feito.quando) - Date.parse(a.feito.quando));

  const fila: FilaHoje = {
    agora: agora.map((a) => a.item),
    operacoes,
    novos,
    retomar: retomar.map((r) => r.item),
    feitos,
    total: 0,
    pendentes: [],
  };
  fila.pendentes = [...fila.agora, ...fila.novos, ...fila.retomar];
  fila.total = fila.pendentes.length + feitos.length;
  return fila;
}

function motivoNovo(c: CredorHoje, primeiro: boolean, hoje: string): string {
  const chegou =
    c.distribuido_para && c.distribuido_para < hoje
      ? 'Está na sua pasta desde ' + ddmm(c.distribuido_para)
      : 'Chegou hoje na sua pasta';
  if (!c.telefone)
    return `${chegou}, mas ainda sem telefone: peça pra gestão localizar ou edite os dados.`;
  if (valorDe(c) === null)
    return `${chegou}. Ainda sem valor do processo: a mensagem vai sem citar valor.`;
  if (primeiro) return 'Está no topo porque é o maior valor da sua pasta hoje com telefone.';
  return `${chegou}, com telefone. A mensagem já está pronta.`;
}

/** Quantos faltam: o número do menu ("Hoje 11"). */
export function restantes(fila: FilaHoje): number {
  return fila.pendentes.length;
}

/** O próximo da fila depois de `id` (ou o primeiro, se `id` não está pendente). */
export function proximoDepois(
  pendentes: readonly { credor: { id: string } }[],
  id: string,
): string | null {
  const i = pendentes.findIndex((p) => p.credor.id === id);
  if (i === -1) return pendentes[0]?.credor.id ?? null;
  return pendentes[i + 1]?.credor.id ?? (i > 0 ? pendentes[0]!.credor.id : null);
}
