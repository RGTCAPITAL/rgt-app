/**
 * O que a equipe registrou hoje em cada credor, e como desfazer o último
 * clique (achados 4, 5 e 8 do teste de 22/12/2026).
 *
 * Tudo sai do que o banco já guarda, sem tabela nova: as mudanças de etapa
 * (lead_atividades) e as tarefas do credor. Cada resposta do "O que
 * aconteceu?" deixa exatamente uma marca:
 *
 *   Mandei, aguardando → tarefa "Cobrar resposta da mensagem (14h)"
 *   Respondeu          → tarefa já concluída "O credor respondeu"
 *   Não atende         → tarefa "Tentar de novo: não atendeu (14h)"
 *   Não quer vender    → mudança de etapa para Perdido
 *
 * Puro: recebe as linhas e devolve o que mostrar e o que gravar.
 */
import { labelStatus } from '@/lib/leads';

export const TITULO_REGISTRO = {
  mandei: 'Cobrar resposta da mensagem (14h)',
  respondeu: 'O credor respondeu',
  nao_atende: 'Tentar de novo: não atendeu (14h)',
} as const;

/** Retornos que o clique cria sozinho (o "Respondeu" não é retorno). */
export const TITULOS_RETORNO_AUTOMATICO: readonly string[] = [
  TITULO_REGISTRO.mandei,
  TITULO_REGISTRO.nao_atende,
];

const TITULOS_REGISTRO: readonly string[] = Object.values(TITULO_REGISTRO);

export type EtapaRegistrada = {
  de: string | null;
  para: string | null;
  /** Motivo, quando foi para Perdido. */
  detalhe?: string | null;
  autor_id: string | null;
  created_at: string;
};

/**
 * Escrito no registro que tirou o credor de Perdido quando a perda tinha o
 * código "sem_oficio" (migration 048): o gatilho apaga o código ao sair de
 * Perdido, e é por aqui que o Desfazer sabe devolvê-lo.
 */
export const ESTAVA_SEM_OFICIO = 'Estava em Perdido porque o ofício ainda não saiu.';

/**
 * Escrito quando a perda tinha outro motivo. O CRM também traz de volta de
 * Perdido: sem a marca, o Desfazer do Hoje desfaria a troca feita lá.
 */
export const ESTAVA_EM_PERDIDO = 'Estava em Perdido.';

export type TarefaRegistrada = {
  id: string;
  titulo: string;
  descricao?: string | null;
  prazo: string | null;
  status: string;
  /** Nulo = tarefa de regra automática. */
  criado_por_id: string | null;
  created_at: string;
  updated_at: string;
  concluida_em: string | null;
  concluida_por_id: string | null;
};

/** Dia (São Paulo) de um instante. */
export function diaSP(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));
}

const ms = (iso: string) => Date.parse(iso);
const maisNovo = <T extends { created_at: string }>(xs: readonly T[]): T | null =>
  xs.reduce<T | null>((m, x) => (!m || ms(x.created_at) > ms(m.created_at) ? x : m), null);

export type TipoFeito = 'mensagem' | 'respondeu' | 'nao_atende' | 'retorno' | 'etapa' | 'perdido';

export type Feito = {
  tipo: TipoFeito;
  /** "Mensagem enviada", "Não atendeu", "Retorno marcado para 28/12". */
  texto: string;
  /** Instante do registro (ISO). */
  quando: string;
};

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function feitoDaTarefa(t: TarefaRegistrada): Feito {
  const quando = t.created_at;
  if (t.titulo === TITULO_REGISTRO.mandei)
    return { tipo: 'mensagem', texto: 'Mensagem enviada', quando };
  if (t.titulo === TITULO_REGISTRO.respondeu)
    return { tipo: 'respondeu', texto: 'Respondeu', quando };
  if (t.titulo === TITULO_REGISTRO.nao_atende)
    return { tipo: 'nao_atende', texto: 'Não atendeu', quando };
  return {
    tipo: 'retorno',
    texto: t.prazo ? `Retorno marcado para ${ddmm(t.prazo)}` : 'Retorno marcado',
    quando,
  };
}

/**
 * O último registro de hoje neste credor, ou null se ninguém o trabalhou.
 *
 * Quem está em Novo só conta pelo que foi feito DEPOIS de voltar para Novo pelo
 * CRM: ele volta para a lista. O Desfazer não apaga o que veio antes do clique
 * desfeito: ele devolve a data antiga da etapa, e por ela se sabe a diferença.
 * A mudança de etapa também só conta se a etapa atual começou hoje.
 */
export function feitoHoje(
  c: {
    status: string;
    status_desde: string;
    /** Mudanças de etapa de hoje feitas por uma pessoa. */
    etapas: readonly EtapaRegistrada[];
    /** Tarefas recentes do credor, de qualquer situação. */
    tarefas: readonly TarefaRegistrada[];
  },
  hoje: string,
): Feito | null {
  const voltou =
    c.status === 'novo' &&
    c.etapas.some(
      (e) => e.autor_id && e.para === 'novo' && ms(e.created_at) === ms(c.status_desde),
    );
  const vale = (iso: string) => diaSP(iso) === hoje && (!voltou || ms(iso) > ms(c.status_desde));

  const feitos: Feito[] = c.tarefas
    .filter((t) => t.criado_por_id && t.status !== 'cancelada' && vale(t.created_at))
    // Marcar um retorno para hoje mesmo não é trabalho feito: é o que falta.
    .filter((t) => TITULOS_REGISTRO.includes(t.titulo) || !paraHojeOuAntes(t, hoje))
    .map(feitoDaTarefa);

  // A etapa atual foi uma pessoa que mudou: mesmo instante do status_desde.
  const mudou = c.etapas.some((e) => e.autor_id && ms(e.created_at) === ms(c.status_desde));
  if (mudou && c.status !== 'novo' && diaSP(c.status_desde) === hoje)
    feitos.push({
      tipo: c.status === 'perdido' ? 'perdido' : 'etapa',
      texto: c.status === 'ganho' ? 'Virou operação' : `Foi para ${labelStatus(c.status)}`,
      quando: c.status_desde,
    });

  if (feitos.length) return feitos.reduce((m, f) => (ms(f.quando) > ms(m.quando) ? f : m));

  // Só concluiu um retorno (pela tela de Tarefas, por exemplo).
  const concluido = c.tarefas.find(
    (t) =>
      t.status === 'concluida' &&
      t.criado_por_id &&
      t.concluida_por_id &&
      t.concluida_em &&
      vale(t.concluida_em),
  );
  return concluido
    ? { tipo: 'retorno', texto: 'Retorno feito', quando: concluido.concluida_em! }
    : null;
}

const paraHojeOuAntes = (t: TarefaRegistrada, hoje: string) =>
  t.status === 'pendente' && !!t.prazo && t.prazo <= hoje;

/** Um clique grava etapa, tarefa e retornos em sequência, em poucos segundos. */
const JANELA_MS = 60_000;

/**
 * Da mudança de etapa até a tarefa do mesmo clique. Em produção já levou 9
 * segundos; mais que isto é outra coisa que a pessoa fez antes.
 */
const JANELA_ETAPA_MS = 30_000;

const logoDepois = (de: string, ate: string, janela: number) =>
  ms(ate) >= ms(de) && ms(ate) - ms(de) <= janela;

/**
 * lead_atividades começa na migration 061. Quem mudou de etapa antes disso não
 * tem a data guardada: a mais antiga que dá para afirmar é esta.
 */
const INICIO_HISTORICO = '2026-12-07T03:00:00.000Z';

/** `volta` foi o Desfazer (ou a correção na hora) de `ida`, e não outro passo? */
function foiDesfeita(
  ida: EtapaRegistrada,
  volta: EtapaRegistrada,
  tarefas: readonly TarefaRegistrada[],
): boolean {
  if (!ida.autor_id || ida.autor_id !== volta.autor_id) return false;
  if (diaSP(ida.created_at) !== diaSP(volta.created_at)) return false;
  if (ida.para === 'perdido') return true;
  // Desfazer de um clique cancela a tarefa que ele criou.
  return tarefas.some(
    (t) =>
      TITULOS_REGISTRO.includes(t.titulo) &&
      t.status === 'cancelada' &&
      t.criado_por_id === ida.autor_id &&
      logoDepois(ida.created_at, t.created_at, JANELA_ETAPA_MS) &&
      logoDepois(volta.created_at, t.updated_at, JANELA_MS),
  );
}

/**
 * Desde quando o credor estava em `etapa`, depois destas mudanças. Um clique
 * desfeito não recomeça a contagem: quem estava parado há 9 dias em "Em
 * contato", foi para Perdido por engano e voltou, continua parado há 9 dias.
 */
export function desdeQuando(
  etapa: string,
  etapas: readonly EtapaRegistrada[],
  tarefas: readonly TarefaRegistrada[],
  criadoEm: string,
): string {
  const ordem = [...etapas].sort((a, b) => ms(a.created_at) - ms(b.created_at));
  const primeira = ordem[0]?.de ?? etapa;
  const inicio =
    primeira === 'novo' || ms(criadoEm) > ms(INICIO_HISTORICO) ? criadoEm : INICIO_HISTORICO;
  const pilha: { status: string | null; desde: string; evento: EtapaRegistrada | null }[] = [
    { status: primeira, desde: inicio, evento: null },
  ];
  for (const e of ordem) {
    const topo = pilha[pilha.length - 1]!;
    const anterior = pilha[pilha.length - 2];
    if (anterior?.status === e.para && topo.evento && foiDesfeita(topo.evento, e, tarefas))
      pilha.pop();
    else pilha.push({ status: e.para, desde: e.created_at, evento: e });
  }
  return pilha[pilha.length - 1]!.desde;
}

export type PlanoDesfazer = {
  /** Instante do registro que vai ser desfeito (o mesmo do `feitoHoje`). */
  quando: string;
  /** Etapa para onde volta; null = o clique não mudou a etapa. */
  voltarPara: string | null;
  /** Motivo a devolver quando volta para Perdido. */
  motivo: string | null;
  /** A perda tinha o código "sem_oficio". */
  semOficio: boolean;
  /** A mudança de etapa desfeita, pra achar a data anterior. */
  evento: EtapaRegistrada | null;
  /** Tarefa criada pelo clique. */
  cancelar: string[];
  /** Retornos que o clique concluiu ou trocou pelo novo. */
  reabrir: string[];
};

/**
 * Como desfazer o último clique desta pessoa hoje no credor. null = não há o
 * que desfazer (nada registrado por ela hoje, ou o credor já virou operação).
 */
export function planoDesfazer(
  c: {
    status: string;
    status_desde: string;
    etapas: readonly EtapaRegistrada[];
    tarefas: readonly TarefaRegistrada[];
  },
  userId: string,
  hoje: string,
): PlanoDesfazer | null {
  if (c.status === 'ganho') return null;
  const registros = c.tarefas.filter((t) => t.criado_por_id && TITULOS_REGISTRO.includes(t.titulo));
  const clique = maisNovo(
    registros.filter(
      (t) => t.criado_por_id === userId && t.status !== 'cancelada' && diaSP(t.created_at) === hoje,
    ),
  );
  // A mudança que levou à etapa atual: gravada no mesmo instante do status_desde.
  const atual =
    c.etapas.find((e) => e.para === c.status && ms(e.created_at) === ms(c.status_desde)) ?? null;
  const minha = atual && atual.autor_id === userId && diaSP(atual.created_at) === hoje;

  const perda = minha && c.status === 'perdido' ? atual : null;
  if (perda && (!clique || ms(perda.created_at) > ms(clique.created_at)))
    return {
      quando: perda.created_at,
      voltarPara: perda.de,
      motivo: null,
      semOficio: false,
      evento: perda,
      cancelar: [],
      reabrir: mexidosPeloClique(c.tarefas, perda.created_at, userId),
    };
  if (!clique) return null;

  // A etapa mudou neste clique, e não num registro anterior nem no CRM: é uma
  // das mudanças que o clique faz (Novo → Em contato, ou tirar de Perdido), foi
  // logo antes da tarefa e nenhum outro registro ficou no meio.
  const t = ms(clique.created_at);
  const mudancaDeClique =
    (atual?.de === 'perdido' &&
      (clique.descricao === ESTAVA_SEM_OFICIO || clique.descricao === ESTAVA_EM_PERDIDO)) ||
    (atual?.de === 'novo' &&
      atual.para === 'em_contato' &&
      clique.titulo !== TITULO_REGISTRO.nao_atende);
  const doClique =
    minha &&
    mudancaDeClique &&
    logoDepois(atual.created_at, clique.created_at, JANELA_ETAPA_MS) &&
    !registros.some(
      (r) => r.id !== clique.id && ms(r.created_at) >= ms(atual.created_at) && ms(r.created_at) < t,
    )
      ? atual
      : null;

  return {
    quando: clique.created_at,
    voltarPara: doClique?.de ?? null,
    motivo:
      doClique?.de === 'perdido'
        ? (maisNovo(
            c.etapas.filter(
              (e) => e.para === 'perdido' && ms(e.created_at) < ms(doClique.created_at),
            ),
          )?.detalhe ?? 'Não quer vender')
        : null,
    semOficio: doClique?.de === 'perdido' && clique.descricao === ESTAVA_SEM_OFICIO,
    evento: doClique,
    cancelar: [clique.id],
    reabrir: mexidosPeloClique(c.tarefas, clique.created_at, userId),
  };
}

/** Retornos mais antigos que o clique concluiu (cumpridos) ou cancelou (trocados). */
function mexidosPeloClique(
  tarefas: readonly TarefaRegistrada[],
  quando: string,
  userId: string,
): string[] {
  const t0 = ms(quando);
  return tarefas
    .filter((t) => {
      const mexida = ms(t.updated_at);
      if (ms(t.created_at) >= t0 || mexida < t0 || mexida > t0 + JANELA_MS) return false;
      if (t.titulo === TITULO_REGISTRO.respondeu) return false;
      if (t.status === 'cancelada') return TITULOS_RETORNO_AUTOMATICO.includes(t.titulo);
      return t.status === 'concluida' && t.concluida_por_id === userId;
    })
    .map((t) => t.id);
}
