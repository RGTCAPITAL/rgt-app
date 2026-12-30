import { describe, expect, it } from 'vitest';
import { itensDoBloco, situacaoBloco, type ContextoDocumentos } from './blocos';

const BASE: ContextoDocumentos = { tipoAtivo: 'precatorio', hojeIso: '2026-12-03' };
const obrigatorios = (b: Parameters<typeof itensDoBloco>[0], c = BASE) =>
  itensDoBloco(b, c)
    .filter((i) => i.obrigatorio)
    .map((i) => i.tipo);

describe('itensDoBloco', () => {
  it('processo: ofício obrigatório quando o precatório já foi expedido', () => {
    expect(obrigatorios('processo')).toEqual(['oficio_requisitorio']);
  });

  it('processo: sem ofício (pré-precatório), cálculos e decisão passam a ser obrigatórios', () => {
    expect(obrigatorios('processo', { ...BASE, tipoAtivo: 'pre_precatorio' })).toEqual([
      'calculos',
      'decisao_judicial',
    ]);
  });

  it('cedente solteiro: 4 obrigatórios, certidão de nascimento', () => {
    expect(obrigatorios('cedente')).toEqual([
      'certidao_nascimento',
      'comprovante_bancario',
      'comprovante_residencia',
      'rg',
    ]);
  });

  it('cedente casado: certidão de casamento e documento do cônjuge', () => {
    const o = obrigatorios('cedente', { ...BASE, estadoCivil: 'casado' });
    expect(o).toContain('certidao_casamento');
    expect(o).toContain('documento_conjuge');
    expect(o).not.toContain('certidao_nascimento');
  });

  it.each(['divorciado', 'viuvo'])('cedente %s: uma das duas certidões basta', (estadoCivil) => {
    const itens = itensDoBloco('cedente', { ...BASE, estadoCivil });
    expect(itens.filter((i) => i.tipo.startsWith('certidao_'))).toHaveLength(1);
    const resto = ['rg', 'comprovante_bancario', 'comprovante_residencia'];
    const completo = (...certidoes: string[]) =>
      situacaoBloco(itens, new Set([...resto, ...certidoes])).completo;
    expect(completo()).toBe(false);
    expect(completo('certidao_casamento')).toBe(true);
    expect(completo('certidao_nascimento')).toBe(true);
    // As duas contam como um item só.
    const s = situacaoBloco(itens, new Set(['certidao_casamento', 'certidao_nascimento']));
    expect(s.enviados).toBe(1);
  });

  it('cedente com mais de 75 anos: laudo médico obrigatório', () => {
    expect(obrigatorios('cedente', { ...BASE, dataNascimento: '1950-01-01' })).toContain(
      'laudo_medico',
    );
    expect(obrigatorios('cedente', { ...BASE, dataNascimento: '1968-07-03' })).not.toContain(
      'laudo_medico',
    );
  });

  it('certidões: 10 obrigatórias, Serasa incluso', () => {
    const o = obrigatorios('certidoes');
    expect(o).toHaveLength(10);
    expect(o).toContain('serasa');
  });
});

describe('situacaoBloco', () => {
  it('completo só quando todos os obrigatórios têm arquivo', () => {
    const itens = itensDoBloco('processo', BASE);
    expect(situacaoBloco(itens, new Set(['calculos'])).completo).toBe(false);
    const s = situacaoBloco(itens, new Set(['oficio_requisitorio', 'calculos']));
    expect(s).toMatchObject({
      enviados: 2,
      total: 5,
      obrigatoriosEnviados: 1,
      obrigatoriosTotal: 1,
      completo: true,
    });
  });
});
