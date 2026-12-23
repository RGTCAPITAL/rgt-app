import { describe, expect, it } from 'vitest';
import { destinoDaTarefa } from './destino';

const ADVOGADO = 'usuario-advogado';
const OUTRO_ADVOGADO = 'usuario-outro-advogado';
const ESTAGIARIA = 'usuario-ana';

const base = {
  criador: 'gestao',
  perfil: null,
  pessoaId: null,
  pessoaPerfil: null,
  juridicoId: ADVOGADO,
};

describe('destinoDaTarefa', () => {
  it('"Jurídico" vira o advogado da operação', () => {
    expect(destinoDaTarefa({ ...base, perfil: 'juridico' })).toEqual({
      ok: true,
      destinatario_id: ADVOGADO,
      destinatario_perfil: null,
    });
  });

  it('"Jurídico" sem advogado na operação: diz o que fazer antes', () => {
    expect(destinoDaTarefa({ ...base, perfil: 'juridico', juridicoId: null })).toEqual({
      ok: false,
      error: 'Esta operação ainda não tem advogado. Envie para o jurídico antes de criar a tarefa.',
    });
  });

  it('pessoa do jurídico: só o advogado da operação', () => {
    expect(
      destinoDaTarefa({ ...base, pessoaId: ADVOGADO, pessoaPerfil: 'juridico' }),
    ).toMatchObject({ ok: true, destinatario_id: ADVOGADO });

    const recusa = {
      ok: false,
      error: 'Esta pessoa não é o advogado desta operação e não conseguiria abrir a tarefa.',
    };
    expect(
      destinoDaTarefa({ ...base, pessoaId: OUTRO_ADVOGADO, pessoaPerfil: 'juridico' }),
    ).toEqual(recusa);
    expect(
      destinoDaTarefa({
        ...base,
        pessoaId: OUTRO_ADVOGADO,
        pessoaPerfil: 'juridico',
        juridicoId: null,
      }),
    ).toEqual(recusa);
  });

  it('o broker cria como sempre criou, com ou sem advogado', () => {
    expect(
      destinoDaTarefa({ ...base, criador: 'broker', perfil: 'juridico', juridicoId: null }),
    ).toEqual({ ok: true, destinatario_id: null, destinatario_perfil: 'juridico' });
  });

  it('os outros perfis e pessoas vão como foram escolhidos, com ou sem advogado', () => {
    for (const perfil of ['admin', 'gestao', 'broker', 'comercial']) {
      expect(destinoDaTarefa({ ...base, perfil, juridicoId: null })).toEqual({
        ok: true,
        destinatario_id: null,
        destinatario_perfil: perfil,
      });
      expect(
        destinoDaTarefa({
          ...base,
          pessoaId: ESTAGIARIA,
          pessoaPerfil: perfil,
          juridicoId: null,
        }),
      ).toEqual({ ok: true, destinatario_id: ESTAGIARIA, destinatario_perfil: null });
    }
  });
});
