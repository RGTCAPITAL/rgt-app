/**
 * Para quem vai a tarefa criada à mão na operação. O jurídico só abre a
 * operação em que é o advogado (achado 1b, 22/12/2026): tarefa para o perfil
 * inteiro, ou para outro advogado, cairia na mão de quem não consegue abrir.
 */
export type DestinoTarefa =
  | { ok: true; destinatario_id: string | null; destinatario_perfil: string | null }
  | { ok: false; error: string };

export function destinoDaTarefa(p: {
  /** Perfil de quem cria. O broker (parceiro de fora) segue como sempre foi. */
  criador: string | null;
  /** Perfil escolhido na tela, se foi um perfil. */
  perfil: string | null;
  /** Pessoa escolhida na tela, se foi uma pessoa, e o perfil dela. */
  pessoaId: string | null;
  pessoaPerfil: string | null;
  /** O advogado da operação. */
  juridicoId: string | null;
}): DestinoTarefa {
  if (p.criador === 'broker')
    return { ok: true, destinatario_id: p.pessoaId, destinatario_perfil: p.perfil };
  if (p.pessoaId) {
    if (p.pessoaPerfil === 'juridico' && p.pessoaId !== p.juridicoId) {
      return {
        ok: false,
        error: 'Esta pessoa não é o advogado desta operação e não conseguiria abrir a tarefa.',
      };
    }
    return { ok: true, destinatario_id: p.pessoaId, destinatario_perfil: p.perfil };
  }
  if (p.perfil === 'juridico') {
    if (!p.juridicoId) {
      return {
        ok: false,
        error:
          'Esta operação ainda não tem advogado. Envie para o jurídico antes de criar a tarefa.',
      };
    }
    return { ok: true, destinatario_id: p.juridicoId, destinatario_perfil: null };
  }
  return { ok: true, destinatario_id: null, destinatario_perfil: p.perfil };
}
