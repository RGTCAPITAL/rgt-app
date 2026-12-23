import { describe, expect, it } from 'vitest';
import { idsAConcluir } from './concluir-tarefas';
import { TAREFA } from './passagens';

// Nome inventado (o repositório é público).
const CREDOR = 'Credor Teste';

const abertas = [
  { id: 'marcar', titulo: `${TAREFA.cartorio}: ${CREDOR}` },
  { id: 'marcado', titulo: `${TAREFA.cartorioMarcado}: ${CREDOR} · 23/12/2026 às 10:00` },
  { id: 'pagar', titulo: `${TAREFA.pagamento}: ${CREDOR}` },
  { id: 'manual', titulo: 'Ligar para o cartório' },
];

describe('idsAConcluir', () => {
  it('Enviar para pagamento fecha as duas tarefas de cartório', () => {
    expect(idsAConcluir(abertas, [TAREFA.cartorio, TAREFA.cartorioMarcado])).toEqual([
      'marcar',
      'marcado',
    ]);
  });

  it('o "Cartório marcado" com data e hora no título entra pelo começo do título', () => {
    expect(idsAConcluir(abertas, [TAREFA.cartorioMarcado])).toEqual(['marcado']);
  });

  it("'todas' fecha só as tarefas do fluxo", () => {
    expect(idsAConcluir(abertas, 'todas')).toEqual(['marcar', 'marcado', 'pagar']);
  });

  it("tarefa criada à mão só fecha com 'tudo' (Finalizar operação)", () => {
    expect(idsAConcluir(abertas, 'tudo')).toEqual(['marcar', 'marcado', 'pagar', 'manual']);
    expect(idsAConcluir(abertas, [TAREFA.cartorio])).not.toContain('manual');
  });

  it('lista vazia não fecha nada', () => {
    expect(idsAConcluir(abertas, [])).toEqual([]);
    expect(idsAConcluir([], 'tudo')).toEqual([]);
  });
});
