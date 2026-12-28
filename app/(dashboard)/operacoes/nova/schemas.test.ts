import { describe, expect, it } from 'vitest';
import { erroNoCpf, selicParaGravar, step1Schema, step2Schema, TIPOS_ATIVO } from './schemas';

/**
 * O banco passou a exigir 20 dígitos no CNJ e a recusar duplicata comparando só
 * os dígitos (migration 025). Estes testes travam a validação equivalente no
 * formulário — sem ela, o usuário receberia o erro cru do Postgres.
 */

const base = {
  cedente_nome: 'João da Silva',
  cedente_cpf: '529.982.247-25',
  numero_processo: '0001234-56.2020.5.19.0001',
  tipo: 'precatorio' as const,
  natureza: 'alimentar' as const,
  esfera: 'estadual' as const,
  tribunal: 'TJAL - Tribunal de Justiça de Alagoas',
  ente_devedor_id: '550e8400-e29b-41d4-a716-446655440000',
  especie: 'credito_total' as const,
  data_base: '2026-01-15',
  indice_correcao: 'selic' as const,
};

function validarCnj(numero_processo: string) {
  return step1Schema.safeParse({ ...base, numero_processo });
}

/** Mostra qual campo reprovou, em vez de só "expected false to be true". */
function motivos(r: ReturnType<typeof validarCnj>): string {
  return r.success
    ? ''
    : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | ');
}

describe('step1Schema · número do processo', () => {
  it('aceita CNJ mascarado, que é o que a máscara do formulário produz', () => {
    const r = validarCnj('0001234-56.2020.5.19.0001');
    expect(motivos(r)).toBe('');
  });

  it('aceita CNJ só com dígitos', () => {
    const r = validarCnj('00012345620205190001');
    expect(motivos(r)).toBe('');
  });

  it('recusa texto de 20 caracteres que não é CNJ', () => {
    // O `min(20)` anterior deixava isto passar até o banco.
    const r = validarCnj('asdfasdfasdfasdfasdf');
    expect(r.success).toBe(false);
    if (r.success) return;
    expect(r.error.issues[0]?.message).toMatch(/20 d[íi]gitos/i);
  });

  it('recusa CPF no lugar do CNJ', () => {
    expect(validarCnj('529.982.247-25').success).toBe(false);
  });

  it('recusa CNJ com dígito faltando', () => {
    expect(validarCnj('0001234-56.2020.5.19.000').success).toBe(false);
  });

  it('recusa CNJ com dígito sobrando', () => {
    expect(validarCnj('0001234-56.2020.5.19.00012').success).toBe(false);
  });

  it('recusa campo vazio', () => {
    expect(validarCnj('').success).toBe(false);
  });

  it('ignora espaços nas pontas', () => {
    expect(validarCnj('  0001234-56.2020.5.19.0001  ').success).toBe(true);
  });
});

describe('step1Schema · índice de correção', () => {
  it('é obrigatório: sem ele a precificação não calcula', () => {
    const semIndice: Partial<typeof base> = { ...base };
    delete semIndice.indice_correcao;
    const r = step1Schema.safeParse(semIndice);
    expect(r.success).toBe(false);
  });

  it('só aceita série que o motor de índices conhece', () => {
    expect(step1Schema.safeParse({ ...base, indice_correcao: 'igpm' }).success).toBe(false);
    expect(step1Schema.safeParse({ ...base, indice_correcao: 'ipca_15' }).success).toBe(true);
  });
});

describe('step2Schema · valores em reais', () => {
  // Reteste de 21/12: "1.500.000,00" dava "Valor inválido"; só "300000,55" passava.
  const valores = (principal: string) =>
    step2Schema.shape.valor_principal.safeParse(principal).success;

  it('aceita como a pessoa digita, com ponto de milhar e centavos', () => {
    expect(valores('1.500.000,00')).toBe(true);
    expect(valores('300000,55')).toBe(true);
    expect(valores('R$ 187.430,07')).toBe(true);
  });

  it('recusa o que não é valor', () => {
    expect(valores('abc')).toBe(false);
    expect(valores('-10')).toBe(false);
  });
});

describe('erroNoCpf', () => {
  it('avisa quando os números não batem', () => {
    expect(erroNoCpf('529.982.247-25')).toBeNull();
    expect(erroNoCpf('529.982.247-52')).toMatch(/não batem/);
    expect(erroNoCpf('111.111.111-11')).toMatch(/não batem/);
  });

  it('incompleto fica com o aviso dos 11 dígitos, não com este', () => {
    expect(erroNoCpf('529.982')).toBeNull();
    expect(erroNoCpf('')).toBeNull();
  });
});

describe('selicParaGravar', () => {
  it('em branco vira zero só nos tipos em que o banco exige o número', () => {
    const emBranco = Object.fromEntries(
      TIPOS_ATIVO.map((t) => [t.value, selicParaGravar(t.value, 0)]),
    );
    expect(emBranco).toEqual({
      precatorio: null,
      rpv: null,
      pre_precatorio: 0,
      pre_rpv: 0,
      direito_creditorio: 0,
    });
    expect(selicParaGravar('precatorio', 1250.4)).toBe(1250.4);
    expect(selicParaGravar('pre_rpv', 1250.4)).toBe(1250.4);
  });
});
