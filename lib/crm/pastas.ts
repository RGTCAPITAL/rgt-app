/**
 * Pastas do CRM (pedido do Renato na reunião de 03/12/2026): "cria colunas
 * com os funcionários… eu clico em cada um" e vejo a pasta daquela pessoa;
 * o estagiário entra e vê "hoje eu tenho 16 pessoas".
 *
 * Puro: recebe o dono e a etapa de cada credor (lead) e devolve os números de
 * cada pasta. A tela só desenha.
 */

export type LinhaPasta = {
  dono_id: string | null;
  status: string;
  /** Dia em que a gestão mandou o credor (Distribuir, migration 060). */
  distribuido_para?: string | null;
};
export type Funcionario = { id: string; nome: string | null };

export type ContagemPasta = {
  /** Etapa "Novo": recebeu e ainda não começou (sem contar os agendados). */
  novos: number;
  /** Etapa "Novo" mandados pra um dia que ainda não chegou (ex.: amanhã). */
  agendados: number;
  /** Em contato, Qualificado e Proposta enviada. */
  emConversa: number;
  ganhos: number;
  /** Tudo menos Perdido. */
  ativos: number;
};

export type Pasta = ContagemPasta & {
  /** id do usuário, 'todos' ou 'sem-dono'. */
  chave: string;
  nome: string;
};

const EM_CONVERSA = new Set(['em_contato', 'qualificado', 'proposta_enviada']);

/**
 * `hoje` (YYYY-MM-DD) separa os agendados: credor distribuído pra amanhã não
 * entra no "Hoje você tem N". Sem `hoje`, todo Novo conta como novo.
 */
export function contar(linhas: readonly LinhaPasta[], hoje?: string): ContagemPasta {
  const c: ContagemPasta = { novos: 0, agendados: 0, emConversa: 0, ganhos: 0, ativos: 0 };
  for (const l of linhas) {
    if (l.status === 'perdido') continue;
    c.ativos++;
    if (l.status === 'novo') {
      if (hoje && l.distribuido_para && l.distribuido_para > hoje) c.agendados++;
      else c.novos++;
    } else if (EM_CONVERSA.has(l.status)) c.emConversa++;
    else if (l.status === 'ganho') c.ganhos++;
  }
  return c;
}

/**
 * "Todos" primeiro, depois uma pasta por funcionário (os que podem receber
 * credores e os que já têm algum), em ordem alfabética, e por fim "Sem dono"
 * quando houver credor sem dono (o robô do WhatsApp cria assim).
 */
export function montarPastas(
  linhas: readonly LinhaPasta[],
  funcionarios: readonly Funcionario[],
  hoje?: string,
): Pasta[] {
  const porDono = new Map<string, LinhaPasta[]>();
  const semDono: LinhaPasta[] = [];
  for (const l of linhas) {
    if (!l.dono_id) semDono.push(l);
    else porDono.set(l.dono_id, [...(porDono.get(l.dono_id) ?? []), l]);
  }

  const nomes = new Map(funcionarios.map((f) => [f.id, f.nome?.trim() || 'Sem nome']));
  // Dono que não está na lista (ex.: conta desativada) continua aparecendo:
  // o credor dele não pode sumir da visão do Renato.
  for (const id of porDono.keys()) if (!nomes.has(id)) nomes.set(id, 'Conta desativada');

  const pessoas: Pasta[] = [...nomes.entries()]
    .map(([id, nome]) => ({ chave: id, nome, ...contar(porDono.get(id) ?? [], hoje) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  const pastas: Pasta[] = [{ chave: 'todos', nome: 'Todos', ...contar(linhas, hoje) }, ...pessoas];
  if (semDono.length)
    pastas.push({ chave: 'sem-dono', nome: 'Sem dono', ...contar(semDono, hoje) });
  return pastas;
}

/** "Beatriz (Diretora Operacional)" → nome "Beatriz", cargo "Diretora Operacional". */
export function separarCargo(nome: string): { nome: string; cargo: string | null } {
  const m = nome.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  return m ? { nome: m[1], cargo: m[2] } : { nome, cargo: null };
}

/** "1 credor" / "16 credores". */
export function credores(n: number): string {
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? 'credor' : 'credores'}`;
}
