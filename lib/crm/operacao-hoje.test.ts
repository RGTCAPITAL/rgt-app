import { describe, expect, it } from 'vitest';
import { esperaDaOperacao, type OperacaoLida } from './operacao-hoje';

const EU = 'estagiario';

const op = (p: Partial<OperacaoLida>): OperacaoLida => ({
  id: 'op',
  etapa_atual: 'precificacao',
  preco_aceito: null,
  dono_id: EU,
  juridico_id: null,
  responsavel_atual_id: null,
  cartorio_em: null,
  tarefas: [],
  ...p,
});

describe('esperaDaOperacao', () => {
  it('precificação é do dono', () => {
    expect(esperaDaOperacao(op({}), EU)?.titulo).toBe('Mandar a proposta');
    expect(esperaDaOperacao(op({ dono_id: 'outro' }), EU)).toBeNull();
  });

  it('com o advogado não espera o estagiário; devolvida, mostra o pedido mais novo', () => {
    const dd = { etapa_atual: 'due_diligence_juridica', juridico_id: 'adv' };
    expect(esperaDaOperacao(op({ ...dd, responsavel_atual_id: 'adv' }), EU)).toBeNull();
    const pedido = (descricao: string, created_at: string, status = 'pendente') => ({
      titulo: 'Pedido do jurídico: Fulano',
      descricao,
      status,
      created_at,
    });
    expect(
      esperaDaOperacao(
        op({
          ...dd,
          tarefas: [
            pedido('Falta a procuração', '2026-12-20T12:00:00Z', 'concluida'),
            pedido('Falta a decisão da folha 183', '2026-12-22T12:00:00Z'),
          ],
        }),
        EU,
      ),
    ).toEqual({
      titulo: 'Responder o jurídico',
      detalhe: 'O jurídico pediu: Falta a decisão da folha 183',
    });
  });

  it('aceite muda depois que o credor aceita', () => {
    expect(esperaDaOperacao(op({ etapa_atual: 'aceite' }), EU)?.titulo).toBe(
      'Registrar a resposta',
    );
    expect(esperaDaOperacao(op({ etapa_atual: 'aceite', preco_aceito: true }), EU)?.titulo).toBe(
      'Enviar para o jurídico',
    );
  });

  it('cartório: marcar, e depois anexar a escritura, com o dia em Brasília', () => {
    expect(esperaDaOperacao(op({ etapa_atual: 'cartorio' }), EU)?.titulo).toBe('Marcar o cartório');
    const marcado = esperaDaOperacao(
      op({ etapa_atual: 'cartorio', cartorio_em: '2026-12-28T13:00:00Z' }),
      EU,
    );
    expect(marcado?.titulo).toBe('Anexar a escritura');
    expect(marcado?.detalhe).toContain('28/12');
    expect(marcado?.detalhe).toContain('10:00');
  });

  it('credor recusou: não pede para registrar de novo', () => {
    expect(esperaDaOperacao(op({ etapa_atual: 'aceite', preco_aceito: false }), EU)?.titulo).toBe(
      'Proposta recusada',
    );
  });

  it('gestão mudou a etapa e o responsável ficou o antigo: continua com o dono', () => {
    for (const etapa_atual of ['due_diligence_fiscal', 'cartorio'])
      expect(
        esperaDaOperacao(
          op({ etapa_atual, juridico_id: 'adv', responsavel_atual_id: 'dono-rgt' }),
          EU,
        ),
      ).not.toBeNull();
  });

  it('reprovada: espera ele avisar o credor, até a tarefa fechar', () => {
    const cancelada = (status: string) =>
      op({
        etapa_atual: 'cancelada',
        tarefas: [
          {
            titulo: 'Avisar o credor: Fulano',
            descricao: 'O jurídico não aprovou.',
            status,
            created_at: '2026-12-22T12:00:00Z',
          },
        ],
      });
    expect(esperaDaOperacao(cancelada('pendente'), EU)).toEqual({
      titulo: 'Avisar o credor',
      detalhe: 'O jurídico não aprovou.',
    });
    expect(esperaDaOperacao(cancelada('concluida'), EU)).toBeNull();
  });

  it('análise, pagamento, finalizada e cancelada sem aviso aberto não são dele', () => {
    for (const etapa_atual of ['analise_investimento', 'pagamento', 'finalizada', 'cancelada'])
      expect(esperaDaOperacao(op({ etapa_atual }), EU)).toBeNull();
  });
});
