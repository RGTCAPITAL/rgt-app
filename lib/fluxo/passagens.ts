/**
 * Passagens da operação depois do aceite (RGT-OS, processes/fluxo-pos-aceite.md;
 * pedido do Renato na reunião de 03/12/2026):
 *
 *   "quando eu aceito sai do meu estagiário e vai pro meu jurídico (...) e aí se
 *    aprovado volta pro estagiário com um documento de aprovação"
 *
 * Cada operação está COM alguém (`responsavel_atual_id`; null = o dono, que é
 * o estagiário/broker que trouxe). Cada passagem troca esse campo, cria tarefa
 * pro próximo (o banco avisa no sino) e grava comentário no histórico.
 *
 * Este módulo é puro: diz quais ações a pessoa logada pode fazer agora e por
 * que uma ação está travada. As server actions repetem a mesma checagem antes
 * de gravar (a tela pode estar desatualizada).
 */

export type Perfil = 'admin' | 'gestao' | 'juridico' | 'broker' | 'comercial';

export type Acao =
  | 'enviar_juridico'
  | 'aprovar_juridico'
  | 'reprovar_juridico'
  | 'devolver_estagiario'
  | 'devolver_juridico'
  | 'trocar_juridico'
  | 'puxar_certidoes'
  | 'enviar_analise'
  | 'aprovar_compra'
  | 'reprovar_compra'
  | 'enviar_pagamento'
  | 'agendar_cartorio'
  | 'finalizar';

export type ContextoFluxo = {
  etapa: string;
  precoAceito: boolean | null;
  perfil: Perfil;
  userId: string;
  donoId: string;
  juridicoId: string | null;
  responsavelId: string | null;
  /** Bloco 2 da tela de documentos com todos os obrigatórios. */
  cedenteCompleto: boolean;
  /** Bloco 3 (certidões + Serasa) com todos os obrigatórios. */
  certidoesCompletas: boolean;
  temEscritura: boolean;
  temComprovantePagamento: boolean;
};

export type AcaoDisponivel = {
  acao: Acao;
  /** null = pode clicar; texto = por que está travado. */
  trava: string | null;
};

/** Com quem a operação está agora (null no banco = o dono). */
export function comQuem(c: Pick<ContextoFluxo, 'responsavelId' | 'donoId'>): string {
  return c.responsavelId ?? c.donoId;
}

/** Na DD Jurídica a bola pode estar com o advogado ou de volta no estagiário. */
export function comAdvogado(c: ContextoFluxo): boolean {
  return c.juridicoId !== null && comQuem(c) === c.juridicoId;
}

/**
 * Quem conduz a operação fora do parecer: o estagiário (ou broker) dono, a
 * gestão e o admin. O jurídico só age no parecer da operação em que é o
 * advogado (teste de 21/12: ele via e podia clicar Aceite, Fiscal e Cartório).
 */
const TOCAM_OPERACAO: readonly Perfil[] = ['admin', 'gestao', 'broker', 'comercial'];

/** Quem manda puxar as certidões do credor. O parceiro externo segue anexando à mão. */
const PUXAM_CERTIDAO: readonly Perfil[] = ['admin', 'gestao', 'comercial'];

/**
 * Ações que a pessoa logada vê no painel da etapa. Admin vê tudo (é a saída
 * de emergência do Renato); os demais só o que é deles naquele momento.
 */
export function acoesDisponiveis(c: ContextoFluxo): AcaoDisponivel[] {
  const admin = c.perfil === 'admin';
  const ehAdvogado = c.juridicoId !== null && c.userId === c.juridicoId;
  const out: AcaoDisponivel[] = [];
  const add = (acao: Acao, trava: string | null = null) => out.push({ acao, trava });

  switch (c.etapa) {
    case 'aceite':
      if (TOCAM_OPERACAO.includes(c.perfil)) {
        add(
          'enviar_juridico',
          c.precoAceito === true ? null : 'Registre primeiro que o credor aceitou a proposta.',
        );
      }
      break;

    case 'due_diligence_juridica':
      // Operação que entrou no jurídico antes das passagens existirem (ou por
      // "Mudar etapa"): ainda sem advogado. Escolher um é o primeiro passo.
      if (c.juridicoId === null) {
        if (TOCAM_OPERACAO.includes(c.perfil)) add('enviar_juridico');
      } else if (comAdvogado(c)) {
        if (ehAdvogado || admin) {
          add('aprovar_juridico');
          add('reprovar_juridico');
          add('devolver_estagiario');
        }
      } else if (TOCAM_OPERACAO.includes(c.perfil) && (!ehAdvogado || admin)) {
        add('devolver_juridico', c.juridicoId ? null : 'A operação não tem advogado definido.');
      }
      if (c.juridicoId !== null && (admin || c.perfil === 'gestao')) add('trocar_juridico');
      break;

    case 'due_diligence_fiscal':
      if (TOCAM_OPERACAO.includes(c.perfil)) {
        const faltando = [
          !c.cedenteCompleto && 'documentos do cedente',
          !c.certidoesCompletas && 'certidões e Serasa',
        ].filter(Boolean);
        add(
          'enviar_analise',
          faltando.length ? `Faltam os obrigatórios: ${faltando.join(' e ')}.` : null,
        );
      }
      if (PUXAM_CERTIDAO.includes(c.perfil)) add('puxar_certidoes');
      break;

    case 'analise_investimento':
      if (admin) {
        add('aprovar_compra');
        add('reprovar_compra');
      }
      break;

    case 'cartorio':
      if (TOCAM_OPERACAO.includes(c.perfil)) {
        add('agendar_cartorio');
        add('enviar_pagamento', c.temEscritura ? null : 'Anexe a escritura de cessão assinada.');
      }
      // A que venceu até o dia do cartório precisa sair de novo.
      if (PUXAM_CERTIDAO.includes(c.perfil)) add('puxar_certidoes');
      break;

    case 'pagamento':
      if (admin || c.perfil === 'gestao') {
        add(
          'finalizar',
          c.temComprovantePagamento ? null : 'Anexe o comprovante do pagamento ao cedente.',
        );
      }
      break;
  }
  return out;
}

/** Confere uma ação específica (usado pelas server actions). */
export function podeFazer(
  c: ContextoFluxo,
  acao: Acao,
): { ok: true } | { ok: false; error: string } {
  const a = acoesDisponiveis(c).find((x) => x.acao === acao);
  if (!a) return { ok: false, error: 'Esta ação não está disponível pra você nesta etapa.' };
  if (a.trava) return { ok: false, error: a.trava };
  return { ok: true };
}

/**
 * Títulos das tarefas que o fluxo cria. Quando a pessoa passa a bola, as
 * tarefas abertas dela com esses títulos são concluídas sozinhas.
 */
export const TAREFA = {
  parecerJuridico: 'Parecer jurídico',
  pedirDocumentos: 'Pedir os documentos ao credor',
  pedidoDoJuridico: 'Pedido do jurídico',
  respostaAoJuridico: 'Estagiário respondeu',
  certidoes: 'Certidões e Serasa',
  avisarCredor: 'Avisar o credor',
  analise: 'Análise de investimento',
  cartorio: 'Marcar o cartório',
  cartorioMarcado: 'Cartório marcado',
  pagamento: 'Pagar o cedente',
} as const;

export const PREFIXOS_TAREFA_FLUXO: readonly string[] = Object.values(TAREFA);

export function ehTarefaDoFluxo(titulo: string): boolean {
  return PREFIXOS_TAREFA_FLUXO.some((p) => titulo.startsWith(p));
}
