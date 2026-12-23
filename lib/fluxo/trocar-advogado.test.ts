import { describe, expect, it } from 'vitest';
import type { ContextoFluxo } from './passagens';
import { trocaDeAdvogado } from './trocar-advogado';

const comEle: ContextoFluxo = {
  etapa: 'due_diligence_juridica',
  precoAceito: true,
  perfil: 'gestao',
  userId: 'u-gestao',
  donoId: 'u-estagiario',
  juridicoId: 'u-adv-1',
  responsavelId: 'u-adv-1',
  cedenteCompleto: false,
  certidoesCompletas: false,
  temEscritura: false,
  temComprovantePagamento: false,
};
const JURIDICO = { perfil: 'juridico' };

describe('trocaDeAdvogado', () => {
  it('com o advogado: a operação passa ao novo, que recebe a tarefa do parecer', () => {
    expect(trocaDeAdvogado(comEle, 'u-adv-2', JURIDICO)).toEqual({
      ok: true,
      responsavel: 'u-adv-2',
      concluir: ['Parecer jurídico', 'Estagiário respondeu'],
      avisarAgora: true,
    });
  });

  it('devolvida ao estagiário: continua com ele; só fecha o parecer do antigo', () => {
    const r = trocaDeAdvogado({ ...comEle, responsavelId: null }, 'u-adv-2', JURIDICO);
    expect(r).toEqual({ ok: true, concluir: ['Parecer jurídico'], avisarAgora: false });
    expect(r).not.toHaveProperty('responsavel');
  });

  it('recusa o mesmo advogado', () => {
    expect(trocaDeAdvogado(comEle, 'u-adv-1', JURIDICO).ok).toBe(false);
  });

  it('recusa conta inativa ou inexistente e quem não é do jurídico', () => {
    expect(trocaDeAdvogado(comEle, 'u-x', null).ok).toBe(false);
    for (const perfil of ['admin', 'gestao', 'comercial', 'broker'])
      expect(trocaDeAdvogado(comEle, 'u-x', { perfil }).ok).toBe(false);
  });
});
