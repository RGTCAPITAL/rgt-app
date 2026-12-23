/**
 * Cartão "Pendências" da operação (achado 15 do teste de 22/12/2026).
 *
 * Pedido do Mateo: cor para ficar mais fácil de ler, as tarefas de quem está
 * vendo em destaque, marcar como feita ali mesmo, e a tarefa de documentos
 * não ficar parada na lista quando o checklist dela já está completo.
 *
 * Puro: recebe as tarefas abertas que a página já carrega e devolve a lista
 * pronta para desenhar. Nada é gravado aqui. Quem fecha a tarefa de
 * documentos sozinha é o `registrarDocumento` (documentos-actions.ts), que usa
 * o mesmo `tarefasProntasParaFechar` daqui.
 */
import { TAREFA, ehTarefaDoFluxo } from '@/lib/fluxo/passagens';

export type CorPrazo = 'vermelho' | 'amarelo' | 'neutro';

/** Venceu antes de hoje: vermelho. Vence hoje: amarelo. No prazo ou sem prazo: neutro. */
export function corDoPrazo(prazo: string | null, hojeIso: string): CorPrazo {
  if (!prazo) return 'neutro';
  // O prazo é uma data (aaaa-mm-dd); se vier com hora, vale só o dia.
  const dia = prazo.slice(0, 10);
  if (dia < hojeIso) return 'vermelho';
  if (dia === hojeIso) return 'amarelo';
  return 'neutro';
}

/**
 * A tarefa é de quem está vendo: endereçada à pessoa, ou ao perfil dela
 * quando não tem pessoa escolhida.
 */
export function ehMinha(
  t: { destinatario_id: string | null; destinatario_perfil: string | null },
  userId: string,
  perfil: string,
): boolean {
  if (t.destinatario_id) return t.destinatario_id === userId;
  return !!perfil && t.destinatario_perfil === perfil;
}

/** Tarefas que pedem documentos: "Pedir os documentos ao credor" e "Certidões e Serasa". */
export function ehTarefaDeDocumentos(titulo: string): boolean {
  return titulo.startsWith(TAREFA.pedirDocumentos) || titulo.startsWith(TAREFA.certidoes);
}

/**
 * Tarefa que sai sozinha quando a pessoa faz a ação dela no bloco "Agora"
 * (dar o parecer, devolver ao jurídico, decidir a compra, marcar o cartório,
 * pagar). Marcar uma dessas como feita sem fazer a ação tiraria da lista um
 * trabalho que não foi feito, e no caso do "Pedido do jurídico" sumiria com o
 * pedido da tela do estagiário. Ficam de fora as de documentos (o próprio
 * pedido do Mateo: "Pedir os documentos" sai quando o estagiário marcar como
 * feita) e o "Avisar o credor", que nenhuma ação fecha.
 */
export function fechaPeloFluxo(titulo: string): boolean {
  return (
    ehTarefaDoFluxo(titulo) &&
    !ehTarefaDeDocumentos(titulo) &&
    !titulo.startsWith(TAREFA.avisarCredor)
  );
}

/**
 * Ids das tarefas de documentos cujo checklist já está completo:
 *  - "Pedir os documentos ao credor": quando os documentos do cedente estão todos;
 *  - "Certidões e Serasa": quando os do cedente e as certidões estão todos. O
 *    que sobra dela é o "Enviar para análise", que o bloco "Agora" já mostra.
 */
export function tarefasProntasParaFechar(
  abertas: { id: string; titulo: string }[],
  docs: { cedenteCompleto: boolean; certidoesCompletas: boolean },
): string[] {
  return abertas
    .filter((t) => {
      if (t.titulo.startsWith(TAREFA.pedirDocumentos)) return docs.cedenteCompleto;
      if (t.titulo.startsWith(TAREFA.certidoes))
        return docs.cedenteCompleto && docs.certidoesCompletas;
      return false;
    })
    .map((t) => t.id);
}

export type TarefaPendencia = {
  id: string;
  titulo: string;
  prazo: string | null;
  destinatario_id: string | null;
  destinatario_perfil: string | null;
  criado_por_id: string | null;
  destinatario: { nome: string | null } | null;
};

export type ItemPendencia = {
  id: string;
  titulo: string;
  /** "Você", o nome da pessoa, o perfil ("Jurídico") ou "Sem responsável". */
  quem: string;
  prazo: string | null;
  cor: CorPrazo;
  minha: boolean;
  prontaParaFechar: boolean;
  /** Mostra o botão "Marcar feita". */
  podeMarcar: boolean;
};

const PERFIL_LABEL: Record<string, string> = {
  admin: 'Admin',
  gestao: 'Gestão',
  juridico: 'Jurídico',
  broker: 'Broker',
  comercial: 'Comercial',
};

const ORDEM_COR: Record<CorPrazo, number> = { vermelho: 0, amarelo: 1, neutro: 2 };

/**
 * A lista do cartão, já na ordem: as de quem está vendo primeiro; dentro de
 * cada grupo, as vencidas, depois as que vencem hoje, depois as outras; no
 * empate, a ordem em que vieram.
 *
 * `podeMarcar` segue a regra do banco (RLS de `tarefas`): só fecha a tarefa
 * quem a criou, a pessoa a quem ela foi endereçada, ou admin e gestão. Tarefa
 * endereçada só ao perfil não deixa as outras pessoas do perfil fecharem, então
 * nesse caso o botão não aparece (clicar daria "sem permissão"). Tarefa que o
 * próprio fluxo fecha (ver `fechaPeloFluxo`) também fica sem o botão.
 */
export function montarPendencias(p: {
  tarefas: TarefaPendencia[];
  userId: string;
  perfil: string;
  hojeIso: string;
  docs: { cedenteCompleto: boolean; certidoesCompletas: boolean };
}): ItemPendencia[] {
  const prontas = new Set(tarefasProntasParaFechar(p.tarefas, p.docs));
  const gestor = ['admin', 'gestao'].includes(p.perfil);

  const itens = p.tarefas.map((t, i) => {
    const minha = ehMinha(t, p.userId, p.perfil);
    const quem = minha
      ? 'Você'
      : (t.destinatario?.nome ??
        (t.destinatario_perfil
          ? (PERFIL_LABEL[t.destinatario_perfil] ?? t.destinatario_perfil)
          : 'Sem responsável'));
    const item: ItemPendencia = {
      id: t.id,
      titulo: t.titulo,
      quem,
      prazo: t.prazo,
      cor: corDoPrazo(t.prazo, p.hojeIso),
      minha,
      prontaParaFechar: prontas.has(t.id),
      podeMarcar:
        !fechaPeloFluxo(t.titulo) &&
        (gestor || t.destinatario_id === p.userId || t.criado_por_id === p.userId),
    };
    return { item, i };
  });

  return itens
    .sort(
      (a, b) =>
        Number(b.item.minha) - Number(a.item.minha) ||
        ORDEM_COR[a.item.cor] - ORDEM_COR[b.item.cor] ||
        a.i - b.i,
    )
    .map((x) => x.item);
}

/** Com quem está a tarefa que não é de quem vê, na linha resumida. */
const COM_QUEM: Record<string, string> = {
  comercial: 'Com o estagiário',
  gestao: 'Com a gestão',
  admin: 'Com o admin',
  broker: 'Com o broker',
  juridico: 'Com outro advogado',
};

export type ResumoOutros = { rotulo: string; total: number; atrasadas: number };

/**
 * As tarefas dos outros em uma linha: "Com o estagiário: 1 · Com a gestão: 1"
 * (achado 13 de 22/12). Só o jurídico usa: ele precisa saber que algo anda, não
 * de cada tarefa comercial. `perfilPorId` traz o perfil de quem recebeu a
 * tarefa pelo nome; quem não está nele (conta desativada) vira "Com outra pessoa".
 */
export function resumirOutros(p: {
  tarefas: TarefaPendencia[];
  userId: string;
  perfil: string;
  hojeIso: string;
  perfilPorId: ReadonlyMap<string, string>;
}): ResumoOutros[] {
  const grupos = new Map<string, ResumoOutros>();
  for (const t of p.tarefas) {
    if (ehMinha(t, p.userId, p.perfil)) continue;
    const perfil = t.destinatario_id ? p.perfilPorId.get(t.destinatario_id) : t.destinatario_perfil;
    const rotulo =
      COM_QUEM[perfil ?? ''] ??
      (t.destinatario_id || t.destinatario_perfil ? 'Com outra pessoa' : 'Sem responsável');
    const g = grupos.get(rotulo) ?? { rotulo, total: 0, atrasadas: 0 };
    g.total += 1;
    if (corDoPrazo(t.prazo, p.hojeIso) === 'vermelho') g.atrasadas += 1;
    grupos.set(rotulo, g);
  }
  // Ordem fixa, para a linha não trocar de lugar a cada tarefa nova.
  const ordem = [...Object.values(COM_QUEM), 'Com outra pessoa', 'Sem responsável'];
  return [...grupos.values()].sort((a, b) => ordem.indexOf(a.rotulo) - ordem.indexOf(b.rotulo));
}

/**
 * O que o jurídico vê na aba Tarefas: as dele, as que ele criou e a conversa
 * com o estagiário (pedidos e respostas, também os de um advogado anterior).
 */
export function tarefasDoJuridico<
  T extends Pick<
    TarefaPendencia,
    'titulo' | 'destinatario_id' | 'destinatario_perfil' | 'criado_por_id'
  >,
>(tarefas: T[], userId: string): T[] {
  return tarefas.filter(
    (t) =>
      ehMinha(t, userId, 'juridico') ||
      t.criado_por_id === userId ||
      t.titulo.startsWith(TAREFA.pedidoDoJuridico) ||
      t.titulo.startsWith(TAREFA.respostaAoJuridico),
  );
}
