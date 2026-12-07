/**
 * Ciclo da conta: convite → criar senha → desativar → excluir.
 *
 * Puro: as telas e as actions usam daqui as mensagens e as regras, pra que
 * convite, login e lista de usuários falem a mesma língua.
 */

/** Login e layout mostram isto quando a conta foi desativada (migration 063). */
export const CONTA_DESATIVADA = 'Sua conta está desativada. Fale com um admin da RGT.';

export const SENHA_MINIMA = 8;

/** Erro da senha nova, ou null se está boa. Checa ANTES de gastar o link do convite. */
export function problemaNaSenha(senha: string, repetida: string): string | null {
  if (senha.length < SENHA_MINIMA)
    return `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`;
  if (senha !== repetida) return 'As duas senhas não são iguais.';
  return null;
}

/**
 * Pra onde o /auth/callback manda o link do convite, sem gastá-lo.
 *
 * O link do e-mail só vale uma vez. Se o callback validasse na chegada, abrir
 * o e-mail duas vezes, ou o Outlook/antivírus "conferir" o link antes da
 * pessoa, queimava o convite. Então ele só repassa, e o link é validado
 * quando a pessoa clica em "Criar senha e entrar".
 */
export function paginaDoConvite(tokenHash: string): string {
  return `/criar-senha?token_hash=${encodeURIComponent(tokenHash)}`;
}

/** O que a conta tem (resumo_exclusao_usuario, migration 063). */
export type ResumoExclusao = {
  /** Credores na pasta: voltam pra "Sem dono" ao excluir. */
  credores: number;
  historico: number;
  mensagens: number;
  disparos: number;
  operacoes: number;
  passos: number;
  pareceres: number;
};

function qtd(n: number, um: string, varios: string): string {
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
}

/**
 * O que impede excluir a conta, em frases. Vazio = pode excluir.
 *
 * Mesma regra do excluir_usuario no banco, que é quem decide de verdade:
 * esses registros são a prova de quem fez o quê (a comissão depende do dono,
 * a mensagem prova o contato) e não podem ficar sem autor.
 */
export function impedimentos(r: ResumoExclusao): string[] {
  const out: string[] = [];
  if (r.historico)
    out.push(
      qtd(r.historico, 'registro no histórico de credores', 'registros no histórico de credores'),
    );
  if (r.mensagens)
    out.push(qtd(r.mensagens, 'mensagem de WhatsApp enviada', 'mensagens de WhatsApp enviadas'));
  if (r.disparos) out.push(qtd(r.disparos, 'disparo de WhatsApp', 'disparos de WhatsApp'));
  if (r.operacoes) out.push(qtd(r.operacoes, 'operação', 'operações'));
  if (r.passos)
    out.push(qtd(r.passos, 'mudança de etapa em operação', 'mudanças de etapa em operações'));
  if (r.pareceres) out.push(qtd(r.pareceres, 'parecer', 'pareceres'));
  return out;
}

/** "Os 3 credores da pasta voltam pra Sem dono." / null sem credores. */
export function fraseCredoresLiberados(n: number): string | null {
  if (!n) return null;
  return n === 1
    ? 'O credor da pasta volta pra "Sem dono".'
    : `Os ${n.toLocaleString('pt-BR')} credores da pasta voltam pra "Sem dono".`;
}
