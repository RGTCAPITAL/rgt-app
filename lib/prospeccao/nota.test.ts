import { describe, expect, it } from 'vitest';
import { faixaNota, notaProcesso, resolverOrdem, type LinhaNota } from './nota';

// Nomes fictícios: o repo é público.
const base: LinhaNota = {
  red_flags: [],
  tipo_requisicao: null,
  cedente_nome_provavel: null,
  advogado_nome: null,
  esfera: null,
  valor_face: null,
  vencimento_ano: null,
};
const L = (o: Partial<LinhaNota>): LinhaNota => ({ ...base, ...o });
const ANO = 2026;

describe('notaProcesso', () => {
  it('processo do Diário típico: precatório expedido, federal, com nome e advogado', () => {
    const n = notaProcesso(
      L({
        red_flags: ['X1', '9'],
        tipo_requisicao: 'Precatório',
        esfera: 'Federal',
        cedente_nome_provavel: 'Fulano de Tal',
        advogado_nome: 'Beltrano',
      }),
      ANO,
    );
    // 25 + 20 + 15 + 5 + 5
    expect(n.nota).toBe(70);
    expect(n.bloqueado).toBe(false);
    expect(n.sinais.map((s) => s.texto)).toEqual([
      'Precatório já expedido',
      'Nome do credor achado',
      'Devedor federal',
      'Ação ganha, sem recurso',
      'Advogado identificado',
    ]);
  });

  it('planilha do tribunal: tipo Precatório conta como expedido; valor e ano somam', () => {
    const n = notaProcesso(
      L({
        tipo_requisicao: 'Precatório',
        esfera: 'Estadual',
        cedente_nome_provavel: 'Ciclana',
        valor_face: 250_000,
        vencimento_ano: 2027,
      }),
      ANO,
    );
    // 25 + 20 + 10 + 15 + 10
    expect(n.nota).toBe(80);
    expect(n.sinais.some((s) => s.texto === 'Paga até 2027')).toBe(true);
  });

  it('alerta grave (vendido, pago, penhorado) zera e marca bloqueado', () => {
    const n = notaProcesso(
      L({ red_flags: ['X1', '1a'], esfera: 'Federal', cedente_nome_provavel: 'Fulano' }),
      ANO,
    );
    expect(n).toMatchObject({ nota: 0, bloqueado: true });
  });

  it('sinais ruins descontam, e a nota nunca fica negativa', () => {
    expect(notaProcesso(L({ red_flags: ['10', '5', '6', '7'] }), ANO).nota).toBe(0);
    const n = notaProcesso(
      L({
        red_flags: ['10'],
        tipo_requisicao: 'Precatório',
        esfera: 'Federal',
        cedente_nome_provavel: 'Fulano',
      }),
      ANO,
    );
    expect(n.nota).toBe(50); // 25 + 20 + 15 − 10
  });

  it('RPV vai pro fim da fila, mesmo federal, com nome e ofício', () => {
    const n = notaProcesso(
      L({
        red_flags: ['X1', 'X4', '9'],
        tipo_requisicao: 'RPV',
        esfera: 'Federal',
        cedente_nome_provavel: 'Fulano',
        advogado_nome: 'Beltrano',
      }),
      ANO,
    );
    expect(n).toMatchObject({ nota: 0, bloqueado: false });
  });

  it('dívida de município também vai pro fim', () => {
    const n = notaProcesso(
      L({ tipo_requisicao: 'Precatório', esfera: 'Municipal', cedente_nome_provavel: 'Fulano' }),
      ANO,
    );
    expect(n.nota).toBe(0);
  });

  it('citar RPV só desconta quando o tipo não é conhecido', () => {
    expect(notaProcesso(L({ red_flags: ['X4'] }), ANO).sinais).toEqual([
      { texto: 'Provável RPV (valor pequeno)', pontos: -20 },
    ]);
    expect(notaProcesso(L({ red_flags: ['X4'], tipo_requisicao: 'Precatório' }), ANO).nota).toBe(
      25,
    );
    expect(notaProcesso(L({ red_flags: ['X4', 'X1'] }), ANO).nota).toBe(10);
  });

  it('faixas de valor e de ano não se somam entre si', () => {
    expect(notaProcesso(L({ valor_face: 70_000 }), ANO).nota).toBe(5);
    expect(notaProcesso(L({ valor_face: 30_000 }), ANO).nota).toBe(0);
    expect(notaProcesso(L({ vencimento_ano: 2028 }), ANO).nota).toBe(5);
    expect(notaProcesso(L({ vencimento_ano: 2030 }), ANO).nota).toBe(0);
    // Atrasado (ano já passou) continua "paga até": o devedor já deve.
    expect(notaProcesso(L({ vencimento_ano: 2025 }), ANO).nota).toBe(10);
  });

  it('nome só com espaços não conta', () => {
    expect(notaProcesso(L({ cedente_nome_provavel: '   ' }), ANO).nota).toBe(0);
  });
});

describe('faixaNota', () => {
  it('alta a partir de 60, média a partir de 35', () => {
    expect(faixaNota(60, false)).toBe('alta');
    expect(faixaNota(59, false)).toBe('media');
    expect(faixaNota(35, false)).toBe('media');
    expect(faixaNota(34, false)).toBe('baixa');
    expect(faixaNota(0, true)).toBe('bloqueada');
  });
});

describe('resolverOrdem', () => {
  it('padrão é "melhores"; valor desconhecido na URL também', () => {
    expect(resolverOrdem(undefined)).toBe('melhores');
    expect(resolverOrdem('xyz')).toBe('melhores');
    expect(resolverOrdem('valor')).toBe('valor');
    expect(resolverOrdem('recentes')).toBe('recentes');
  });
});
