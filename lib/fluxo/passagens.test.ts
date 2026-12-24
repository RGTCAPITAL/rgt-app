import { describe, expect, it } from 'vitest';
import {
  acoesDisponiveis,
  comQuem,
  ehTarefaDoFluxo,
  podeFazer,
  type ContextoFluxo,
} from './passagens';

const ESTAGIARIO = 'u-estagiario';
const ADVOGADO = 'u-advogado';
const RENATO = 'u-renato';

const BASE: ContextoFluxo = {
  etapa: 'aceite',
  precoAceito: true,
  perfil: 'broker',
  userId: ESTAGIARIO,
  donoId: ESTAGIARIO,
  juridicoId: null,
  responsavelId: null,
  cedenteCompleto: false,
  certidoesCompletas: false,
  temEscritura: false,
  temComprovantePagamento: false,
};
const acoes = (c: Partial<ContextoFluxo>) =>
  acoesDisponiveis({ ...BASE, ...c }).map((a) => `${a.acao}${a.trava ? ' (travado)' : ''}`);

describe('com quem está', () => {
  it('null no banco = o dono', () => {
    expect(comQuem(BASE)).toBe(ESTAGIARIO);
    expect(comQuem({ ...BASE, responsavelId: ADVOGADO })).toBe(ADVOGADO);
  });
});

describe('aceite → jurídico', () => {
  it('só libera depois que o credor aceitou', () => {
    expect(acoes({})).toEqual(['enviar_juridico']);
    expect(acoes({ precoAceito: null })).toEqual(['enviar_juridico (travado)']);
  });
});

describe('DD jurídica: ida e volta estagiário ↔ advogado', () => {
  const dd = { etapa: 'due_diligence_juridica', juridicoId: ADVOGADO };

  it('com o advogado: ele aprova, reprova ou devolve', () => {
    expect(acoes({ ...dd, responsavelId: ADVOGADO, userId: ADVOGADO, perfil: 'juridico' })).toEqual(
      ['aprovar_juridico', 'reprovar_juridico', 'devolver_estagiario'],
    );
  });

  it('com o advogado: o estagiário só olha', () => {
    expect(acoes({ ...dd, responsavelId: ADVOGADO })).toEqual([]);
  });

  it('devolvido: o estagiário manda de volta, o advogado espera', () => {
    expect(acoes({ ...dd, responsavelId: null })).toEqual(['devolver_juridico']);
    expect(acoes({ ...dd, responsavelId: null, userId: ADVOGADO, perfil: 'juridico' })).toEqual([]);
  });

  it('sem advogado definido: o primeiro passo é escolher um', () => {
    expect(acoes({ etapa: 'due_diligence_juridica' })).toEqual(['enviar_juridico']);
  });

  it('estagiária com perfil jurídico (Roberta) não vira advogada', () => {
    expect(
      acoes({ ...dd, responsavelId: ADVOGADO, userId: 'u-roberta', perfil: 'juridico' }),
    ).toEqual([]);
  });

  it('jurídico não conduz as outras etapas (só o parecer da dele)', () => {
    const adv = { userId: ADVOGADO, perfil: 'juridico' as const };
    expect(acoes({ ...adv })).toEqual([]);
    expect(acoes({ ...adv, etapa: 'due_diligence_fiscal' })).toEqual([]);
    expect(acoes({ ...adv, etapa: 'cartorio' })).toEqual([]);
    expect(acoes({ ...adv, etapa: 'due_diligence_juridica' })).toEqual([]);
  });

  it('admin decide no lugar do advogado', () => {
    expect(acoes({ ...dd, responsavelId: ADVOGADO, userId: RENATO, perfil: 'admin' })).toContain(
      'aprovar_juridico',
    );
  });
});

describe('trocar o advogado', () => {
  const dd = { etapa: 'due_diligence_juridica', juridicoId: ADVOGADO };
  const pode = (c: Partial<ContextoFluxo>) => podeFazer({ ...BASE, ...c }, 'trocar_juridico').ok;

  it('admin e gestão, com o advogado ou devolvida', () => {
    for (const perfil of ['admin', 'gestao'] as const) {
      expect(pode({ ...dd, perfil, userId: 'u-x', responsavelId: ADVOGADO })).toBe(true);
      expect(pode({ ...dd, perfil, userId: 'u-x', responsavelId: null })).toBe(true);
    }
  });

  it('gestão com a operação no advogado: trocar é a única ação', () => {
    expect(acoes({ ...dd, perfil: 'gestao', userId: 'u-x', responsavelId: ADVOGADO })).toEqual([
      'trocar_juridico',
    ]);
  });

  it('estagiário, broker e o próprio advogado não trocam', () => {
    for (const responsavelId of [ADVOGADO, null]) {
      expect(pode({ ...dd, perfil: 'comercial', responsavelId })).toBe(false);
      expect(pode({ ...dd, perfil: 'broker', responsavelId })).toBe(false);
      expect(pode({ ...dd, perfil: 'juridico', userId: ADVOGADO, responsavelId })).toBe(false);
    }
  });

  it('sem advogado definido, ou fora da DD Jurídica: não há o que trocar', () => {
    expect(pode({ ...dd, juridicoId: null, perfil: 'gestao' })).toBe(false);
    for (const etapa of ['aceite', 'due_diligence_fiscal', 'cartorio', 'finalizada'])
      expect(pode({ ...dd, etapa, perfil: 'admin' })).toBe(false);
  });
});

describe('DD fiscal → análise', () => {
  it('trava até cedente e certidões completos', () => {
    const c = { ...BASE, etapa: 'due_diligence_fiscal' };
    const r = podeFazer(c, 'enviar_analise');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('documentos do cedente e certidões e Serasa');
    expect(
      podeFazer({ ...c, cedenteCompleto: true, certidoesCompletas: true }, 'enviar_analise').ok,
    ).toBe(true);
  });
});

describe('puxar as certidões do credor', () => {
  const pode = (etapa: string, perfil: ContextoFluxo['perfil'], c: Partial<ContextoFluxo> = {}) =>
    podeFazer({ ...BASE, ...c, etapa, perfil }, 'puxar_certidoes').ok;

  it.each([
    ['admin', true],
    ['gestao', true],
    ['comercial', true],
    // Parceiro externo anexa à mão; o jurídico não conduz essas etapas.
    ['broker', false],
    ['juridico', false],
  ] as const)('%s na DD fiscal e no cartório: %s', (perfil, sim) => {
    expect(pode('due_diligence_fiscal', perfil)).toBe(sim);
    expect(pode('cartorio', perfil)).toBe(sim);
  });

  it('nas outras etapas ninguém puxa, nem o admin', () => {
    for (const etapa of [
      'aceite',
      'due_diligence_juridica',
      'analise_investimento',
      'pagamento',
      'finalizada',
    ])
      expect(pode(etapa, 'admin', { juridicoId: ADVOGADO })).toBe(false);
  });

  it('documento faltando não trava o botão, só o envio para análise', () => {
    expect(acoes({ etapa: 'due_diligence_fiscal', perfil: 'comercial' })).toEqual([
      'enviar_analise (travado)',
      'puxar_certidoes',
    ]);
  });
});

describe('análise, cartório e pagamento', () => {
  it('só admin aprova a compra', () => {
    expect(acoes({ etapa: 'analise_investimento' })).toEqual([]);
    expect(acoes({ etapa: 'analise_investimento', perfil: 'admin', userId: RENATO })).toEqual([
      'aprovar_compra',
      'reprovar_compra',
    ]);
  });

  it('cartório pede a escritura; pagamento pede o comprovante e é da gestão', () => {
    expect(acoes({ etapa: 'cartorio' })).toEqual([
      'agendar_cartorio',
      'enviar_pagamento (travado)',
    ]);
    expect(acoes({ etapa: 'cartorio', temEscritura: true })).toEqual([
      'agendar_cartorio',
      'enviar_pagamento',
    ]);
    expect(acoes({ etapa: 'pagamento' })).toEqual([]);
    expect(acoes({ etapa: 'pagamento', perfil: 'gestao', temComprovantePagamento: true })).toEqual([
      'finalizar',
    ]);
  });

  it('podeFazer recusa ação de outra etapa', () => {
    expect(podeFazer(BASE, 'aprovar_compra').ok).toBe(false);
  });
});

describe('tarefas do fluxo', () => {
  it('reconhece pelo começo do título', () => {
    expect(ehTarefaDoFluxo('Parecer jurídico: Fulano')).toBe(true);
    expect(ehTarefaDoFluxo('Ligar pro credor')).toBe(false);
  });
});
