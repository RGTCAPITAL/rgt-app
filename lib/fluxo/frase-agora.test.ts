import { describe, expect, it } from 'vitest';
import { estaComGestao, fraseAgora, type SituacaoAgora } from './frase-agora';

const DD = 'due_diligence_juridica';
const ETAPAS = [
  'precificacao',
  'aceite',
  DD,
  'due_diligence_fiscal',
  'analise_investimento',
  'cartorio',
  'pagamento',
  'finalizada',
  'cancelada',
];

const f = (s: Partial<SituacaoAgora>) =>
  fraseAgora({
    perfil: 'comercial',
    etapa: DD,
    precoAceito: true,
    ehAdvogado: false,
    comAdvogado: false,
    pedidoAberto: false,
    respondeu: false,
    cedenteCompleto: false,
    temPendencia: false,
    ...s,
  });

/** As frases de antes do achado 13, por etapa. */
const DE_SEMPRE: Record<string, string | null> = {
  precificacao: 'Defina o preço, mande a proposta e marque "Enviei a proposta".',
  aceite: 'O credor aceitou: escolha o advogado e peça os documentos pessoais.',
  due_diligence_juridica: 'O advogado dá o parecer; enquanto isso, junte os documentos do cedente.',
  due_diligence_fiscal: 'Junte as certidões e o Serasa do cedente e mande para análise.',
  analise_investimento: 'Decida a compra com o resumo abaixo.',
  cartorio: 'Marque o cartório e assine a escritura de cessão.',
  pagamento: 'Pague o cedente e anexe o comprovante para finalizar.',
  finalizada: null,
  cancelada: null,
};

describe('fraseAgora: broker', () => {
  it('lê exatamente as frases de sempre, em qualquer etapa e situação', () => {
    const simNao = [false, true];
    for (const etapa of ETAPAS)
      for (const comAdvogado of simNao)
        for (const pedidoAberto of simNao)
          for (const respondeu of simNao)
            for (const cedenteCompleto of simNao)
              expect(
                f({
                  perfil: 'broker',
                  etapa,
                  comAdvogado,
                  pedidoAberto,
                  respondeu,
                  cedenteCompleto,
                  temPendencia: respondeu,
                }),
              ).toBe(DE_SEMPRE[etapa]);
  });

  it('credor recusou: quem toca a proposta lê o que fazer (achado 22)', () => {
    for (const perfil of ['comercial', 'gestao', 'admin'])
      expect(f({ perfil, etapa: 'aceite', precoAceito: false }), perfil).toMatch(
        /^O credor recusou este preço\. Negocie/,
      );
    expect(f({ perfil: 'juridico', etapa: 'aceite', precoAceito: false })).toBe(
      'Nada para você agora.',
    );
  });

  it('Aceite sem resposta do credor (ou recusado): sem frase', () => {
    expect(f({ perfil: 'broker', etapa: 'aceite', precoAceito: null })).toBeNull();
    expect(f({ perfil: 'broker', etapa: 'aceite', precoAceito: false })).toBeNull();
  });
});

describe('fraseAgora: jurídico', () => {
  const adv = { perfil: 'juridico', ehAdvogado: true };

  it('na vez dele: o parecer; se o estagiário respondeu, conferir', () => {
    expect(f({ ...adv, comAdvogado: true })).toBe('Sua vez: leia os autos e dê o parecer.');
    expect(f({ ...adv, comAdvogado: true, respondeu: true })).toBe(
      'O estagiário respondeu. Confira e dê o parecer.',
    );
  });

  it('pedido com o estagiário: espera, sem dizer quem pediu (o advogado pode ter trocado)', () => {
    expect(f({ ...adv, pedidoAberto: true })).toBe(
      'Há um pedido com o estagiário. Volta para você quando ele responder.',
    );
  });

  it('DD Jurídica reaberta sem pedido: não diz que ele devolveu', () => {
    expect(f(adv)).toBe('Nada para você agora.');
  });

  it('nas outras etapas não encerradas, com ou sem o aceite: nada', () => {
    for (const etapa of ETAPAS.filter((e) => ![DD, 'finalizada', 'cancelada'].includes(e)))
      for (const precoAceito of [null, false, true])
        expect(f({ ...adv, etapa, precoAceito })).toBe('Nada para você agora.');
  });

  it('com tarefa aberta ao lado, manda olhar as pendências', () => {
    expect(f({ ...adv, etapa: 'due_diligence_fiscal', temPendencia: true })).toBe(
      'Veja suas pendências.',
    );
    expect(f({ ...adv, comAdvogado: true, temPendencia: true })).toBe(
      'Sua vez: leia os autos e dê o parecer.',
    );
  });

  it('operação encerrada: sem frase', () => {
    expect(f({ ...adv, etapa: 'finalizada' })).toBeNull();
    expect(f({ ...adv, etapa: 'cancelada' })).toBeNull();
  });
});

describe('fraseAgora: estagiário', () => {
  it('com o advogado: junta os documentos ou não tem nada a fazer', () => {
    expect(f({ comAdvogado: true })).toBe(
      'O advogado está com o parecer. Enquanto isso, junte os documentos do cedente.',
    );
    expect(f({ comAdvogado: true, cedenteCompleto: true })).toBe(
      'O advogado está com o parecer. Nada para você agora.',
    );
  });

  it('devolvida com um pedido: responder', () => {
    expect(f({ pedidoAberto: true, cedenteCompleto: true })).toBe(
      'O jurídico devolveu com um pedido. Responda abaixo.',
    );
  });

  it('decisão da compra e pagamento não são dele', () => {
    expect(f({ etapa: 'analise_investimento' })).toBe(
      'A compra está em decisão. Nada para você agora.',
    );
    expect(f({ etapa: 'pagamento' })).toBe('Nada para você agora.');
    expect(f({ comAdvogado: true, cedenteCompleto: true, temPendencia: true })).toBe(
      'O advogado está com o parecer. Veja suas pendências.',
    );
  });

  it('no resto, as frases de sempre', () => {
    for (const etapa of ['precificacao', 'aceite', DD, 'due_diligence_fiscal', 'cartorio'])
      expect(f({ etapa })).toBe(DE_SEMPRE[etapa]);
  });
});

describe('fraseAgora: gestão e admin', () => {
  it('gestão espera a decisão da compra; no resto, as frases de sempre', () => {
    for (const etapa of ETAPAS)
      expect(f({ perfil: 'gestao', etapa, comAdvogado: true })).toBe(
        etapa === 'analise_investimento' ? 'Esperando a decisão da compra.' : DE_SEMPRE[etapa],
      );
  });

  it('admin: tudo como sempre, menos quando ele é o advogado da operação', () => {
    for (const etapa of ETAPAS)
      expect(f({ perfil: 'admin', etapa, comAdvogado: true })).toBe(DE_SEMPRE[etapa]);
    expect(f({ perfil: 'admin', ehAdvogado: true, comAdvogado: true })).toBe(
      'Sua vez: leia os autos e dê o parecer.',
    );
    expect(f({ perfil: 'admin', ehAdvogado: true, etapa: 'analise_investimento' })).toBe(
      DE_SEMPRE.analise_investimento,
    );
  });
});

describe('estaComGestao', () => {
  it('só no Pagamento, e nunca para o broker', () => {
    for (const perfil of ['admin', 'gestao', 'juridico', 'comercial']) {
      expect(estaComGestao(perfil, 'pagamento')).toBe(true);
      expect(estaComGestao(perfil, 'cartorio')).toBe(false);
    }
    expect(estaComGestao('broker', 'pagamento')).toBe(false);
  });
});
