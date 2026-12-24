import { describe, expect, it } from 'vitest';
import { blocoAtual, destaqueDaEtapa } from './acao-principal';
import type { Acao } from './passagens';

type Entrada = Parameters<typeof destaqueDaEtapa>[0];
const base: Omit<Entrada, 'acao'> = {
  trava: null,
  advogadoEscolhido: false,
  subiuArquivo: false,
  cartorioMarcado: false,
};
const d = (acao: Acao | null, extra: Partial<Omit<Entrada, 'acao'>> = {}) =>
  destaqueDaEtapa({ ...base, ...extra, acao });

describe('destaqueDaEtapa', () => {
  it('Próximo passo: jurídico — primeiro escolher o advogado, depois enviar', () => {
    expect(d('enviar_juridico')).toBe('escolher_advogado');
    expect(d('enviar_juridico', { advogadoEscolhido: true })).toBe('enviar_juridico');
  });

  it('Pedido do jurídico — primeiro subir o documento, depois devolver', () => {
    expect(d('devolver_juridico')).toBe('subir_pedido');
    expect(d('devolver_juridico', { subiuArquivo: true })).toBe('devolver_juridico');
  });

  it('DD Fiscal — faltando documento, "Ver documentos"; completo, enviar', () => {
    expect(d('enviar_analise', { trava: 'Faltam os obrigatórios: certidões.' })).toBe(
      'ver_documentos',
    );
    expect(d('enviar_analise')).toBe('enviar_analise');
  });

  it('DD Fiscal — com certidão para puxar, o botão "Puxar certidões" vem antes', () => {
    const falta = { trava: 'Faltam os obrigatórios: certidões.', temCertidaoPraPuxar: true };
    expect(d('enviar_analise', falta)).toBe('puxar_certidoes');
    expect(d('enviar_analise', { ...falta, temCertidaoPraPuxar: false })).toBe('ver_documentos');
    // Checklist completo, mas uma venceu ou saiu para outro estado: puxar primeiro.
    expect(d('enviar_analise', { temCertidaoPraPuxar: true })).toBe('puxar_certidoes');
    expect(d('enviar_analise', { temCertidaoPraPuxar: false })).toBe('enviar_analise');
  });

  it('certidão para puxar só muda o destaque da DD Fiscal', () => {
    const tem = { temCertidaoPraPuxar: true };
    expect(d('enviar_pagamento', { ...tem, cartorioMarcado: true })).toBe('enviar_pagamento');
    expect(d('finalizar', tem)).toBe('finalizar');
  });

  it('Cartório — sem data marcada, nenhum destaque extra (a agenda é o principal)', () => {
    expect(d('enviar_pagamento')).toBeNull();
    expect(d('enviar_pagamento', { trava: 'Anexe a escritura.' })).toBeNull();
  });

  it('Cartório marcado — anexar a escritura, depois enviar para pagamento', () => {
    expect(d('enviar_pagamento', { cartorioMarcado: true, trava: 'Anexe a escritura.' })).toBe(
      'anexar',
    );
    expect(d('enviar_pagamento', { cartorioMarcado: true })).toBe('enviar_pagamento');
  });

  it('Pagamento — anexar o comprovante, depois finalizar (cartório não importa)', () => {
    expect(d('finalizar', { trava: 'Anexe o comprovante.' })).toBe('anexar');
    expect(d('finalizar')).toBe('finalizar');
  });

  it('par de decisão e nada a fazer: sem destaque', () => {
    expect(d('aprovar_juridico')).toBeNull();
    expect(d('aprovar_compra')).toBeNull();
    expect(d(null)).toBeNull();
  });
});

describe('blocoAtual', () => {
  it('segue a ordem do painel, não a ordem da lista', () => {
    expect(
      blocoAtual([
        { acao: 'reprovar_juridico', trava: null },
        { acao: 'devolver_estagiario', trava: null },
        { acao: 'aprovar_juridico', trava: null },
      ])?.acao,
    ).toBe('aprovar_juridico');
    expect(
      blocoAtual([
        { acao: 'agendar_cartorio', trava: null },
        { acao: 'enviar_pagamento', trava: 'Anexe a escritura.' },
      ]),
    ).toEqual({ acao: 'enviar_pagamento', trava: 'Anexe a escritura.' });
  });

  it('sem ação que abra bloco: null', () => {
    expect(blocoAtual([])).toBeNull();
    expect(blocoAtual([{ acao: 'agendar_cartorio', trava: null }])).toBeNull();
  });

  it('"Trocar advogado" nunca é a ação principal', () => {
    const trocar = { acao: 'trocar_juridico', trava: null } as const;
    expect(blocoAtual([trocar])).toBeNull();
    expect(blocoAtual([trocar, { acao: 'devolver_juridico', trava: null }])?.acao).toBe(
      'devolver_juridico',
    );
    expect(d('trocar_juridico')).toBeNull();
  });

  it('"Puxar certidões" não abre bloco: aparece dentro do da etapa', () => {
    const puxar = { acao: 'puxar_certidoes', trava: null } as const;
    expect(blocoAtual([puxar])).toBeNull();
    expect(blocoAtual([puxar, { acao: 'enviar_analise', trava: 'Faltam.' }])?.acao).toBe(
      'enviar_analise',
    );
  });
});
