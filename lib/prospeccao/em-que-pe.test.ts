import { describe, expect, it } from 'vitest';
import { emQuePe } from './em-que-pe';

const r = (red_flags: string[], judit_status = 'ok') => emQuePe({ red_flags, judit_status });

describe('emQuePe', () => {
  it('ofício citado vira frase boa', () => {
    expect(r(['X1', 'X7'])).toEqual({
      frase: 'Juiz mandou expedir o precatório',
      tom: 'bom',
      outras: [],
    });
  });

  it('o alerta que mais pesa vira a frase; os outros vão embaixo', () => {
    const s = r(['X1', '7', '1b']);
    expect(s.frase).toBe('Já foi vendido pra outro comprador');
    expect(s.tom).toBe('ruim');
    expect(s.outras).toEqual([
      'Credor faleceu: falar com os herdeiros',
      'Juiz mandou expedir o precatório',
    ]);
  });

  it('veio de "Conferir planilha": já é precatório, o ofício é passado', () => {
    const c = (red_flags: string[]) =>
      emQuePe({ red_flags, judit_status: 'ok', fonte_lote: 'conferida_ab12cd34' });
    expect(c(['X1', 'X5']).frase).toBe('Já é precatório, na fila de pagamento');
    expect(c([]).tom).toBe('bom');
    expect(c(['X1', '8'])).toEqual({
      frase: 'Tem penhora: parte do dinheiro está presa',
      tom: 'atencao',
      outras: [],
    });
  });

  it('RPV nunca aparece como coisa boa; citar RPV não é ser RPV', () => {
    const e = (tipo_requisicao: string, red_flags: string[]) =>
      emQuePe({ red_flags, judit_status: 'ok', tipo_requisicao });
    expect(e('RPV', ['X1', 'X4', '9'])).toEqual({
      frase: 'É RPV: valor pequeno, paga rápido',
      tom: 'atencao',
      outras: ['Ação ganha, sem recurso'],
    });
    expect(e('RPV', ['1', 'X4']).tom).toBe('ruim');
    expect(e('Precatório', ['X4']).tom).toBe('neutro');
  });

  it('boilerplate (X5, X7) não vira frase', () => {
    expect(r(['X5', 'X7']).frase).toBe('Sem novidade no Diário');
  });

  it('sem alerta: diz se o Diário foi consultado', () => {
    expect(r([], 'pendente').frase).toBe('Ainda não consultado no Diário');
    expect(r([], 'not_found').frase).toBe('Não achado no Diário');
  });

  it('no máximo duas "outras"', () => {
    expect(r(['8', '7', '5', '10', 'X1']).outras).toHaveLength(2);
  });
});
