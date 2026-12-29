import { describe, expect, it } from 'vitest';
import {
  caminhoNoPeriodo,
  chegadas,
  historicoLimpo,
  movimentoDoPasso,
  operacoesPorProcesso,
  semPropostaRepetida,
  type MudancaCredor,
  type PassoComPreco,
} from './caminho';

type Extra = { por?: string; preco?: number | string | null };

/** Histórico de uma operação: "etapa, dia de dezembro, quem fez". */
const hist = (
  id: string,
  passos: [etapa: string, dia: number, por?: string][],
  { por = 'ana', preco = null }: Extra = {},
): PassoComPreco[] =>
  passos.map(([etapa, dia, quem], i) => ({
    operacao_id: id,
    etapa,
    entrou_em: `2026-12-${String(dia).padStart(2, '0')}T15:${String(i).padStart(2, '0')}:00+00:00`,
    autorizado_por_id: quem ?? por,
    operacao: { preco_proposto: preco },
  }));
const dia = (iso: string | undefined) => (iso ? Number(iso.slice(8, 10)) : null);
const chegou = (h: PassoComPreco[]) => chegadas(historicoLimpo(h));

describe('historicoLimpo e movimentoDoPasso', () => {
  it('diz se avançou, voltou, cancelou ou reabriu, em qualquer ordem de leitura', () => {
    const h = hist('a', [
      ['precificacao', 1],
      ['aceite', 2],
      ['due_diligence_juridica', 3],
      ['aceite', 4],
      ['cancelada', 5],
      ['aceite', 6],
    ]);
    expect(historicoLimpo([...h].reverse()).map(movimentoDoPasso)).toEqual([
      'nova',
      'avancou',
      'avancou',
      'voltou',
      'cancelada',
      'reaberta',
    ]);
  });

  it('clique errado desfeito em minutos não aparece; horas depois é decisão', () => {
    const h = hist('a', [
      ['precificacao', 1],
      ['aceite', 2],
      ['precificacao', 2],
    ]);
    expect(historicoLimpo(h).map((p) => p.etapa)).toEqual(['precificacao']);
    // Mandou às 15h, o credor recusou e a mesma pessoa voltou às 20h.
    h[2].entrou_em = '2026-12-02T20:00:00+00:00';
    expect(historicoLimpo(h).map((p) => p.etapa)).toEqual([
      'precificacao',
      'aceite',
      'precificacao',
    ]);
  });
});

describe('chegadas', () => {
  it('voltar de etapa desfaz o que veio depois, e avançar de novo conta de novo', () => {
    const em = chegou(
      hist('a', [
        ['precificacao', 1],
        ['aceite', 2],
        ['due_diligence_juridica', 3],
        ['due_diligence_fiscal', 4],
        ['aceite', 5],
        ['due_diligence_juridica', 6],
      ]),
    );
    expect(dia(em.get('due_diligence_juridica'))).toBe(6);
    expect(em.has('due_diligence_fiscal')).toBe(false);
  });

  it('cancelada não apaga o que aconteceu, e reabrir não conta outra vez', () => {
    const antes: [string, number, string?][] = [
      ['precificacao', 1],
      ['aceite', 2],
      ['due_diligence_juridica', 3],
      ['cancelada', 4],
    ];
    expect(dia(chegou(hist('a', antes)).get('due_diligence_juridica'))).toBe(3);
    const reaberta = chegou(hist('a', [...antes, ['due_diligence_juridica', 9, 'renato']]));
    expect(dia(reaberta.get('due_diligence_juridica'))).toBe(3);
  });

  it('a gestão que volta e avança em seguida não muda a data da compra aprovada', () => {
    const em = chegou(
      hist('a', [
        ['precificacao', 1],
        ['aceite', 2],
        ['due_diligence_juridica', 3],
        ['due_diligence_fiscal', 4],
        ['analise_investimento', 5],
        ['cartorio', 10, 'renato'],
        ['analise_investimento', 29, 'gestao'],
        ['cartorio', 29, 'gestao'],
      ]),
    );
    expect(dia(em.get('cartorio'))).toBe(10);
  });
});

describe('caminhoNoPeriodo', () => {
  const desde = '2026-12-10T03:00:00.000Z';
  const conta = (historico: PassoComPreco[], mudancas: MudancaCredor[] = []) =>
    caminhoNoPeriodo({ desde, mudancas, historico: historicoLimpo(historico) });
  const mudou = (
    lead_id: string,
    de: string,
    para: string,
    lead: Partial<NonNullable<MudancaCredor['lead']>> = {},
  ): MudancaCredor => ({
    lead_id,
    de,
    para,
    lead: {
      nome: 'Credor Inventado',
      cpf_cnpj: null,
      valor_proposta_indicativa: null,
      operacao_id: null,
      numero_processo: null,
      ...lead,
    },
  });

  it('operação criada e sem proposta não conta como proposta', () => {
    const r = conta(hist('a', [['precificacao', 12]]), [mudou('l1', 'qualificado', 'ganho')]);
    expect(Object.values(r).map((p) => p.qtd)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('cada etapa conta no período em que o credor chegou nela, com o preço ao credor', () => {
    const r = conta([
      // Proposta e aceite antes do período: só o que veio depois conta.
      ...hist(
        'a',
        [
          ['precificacao', 1],
          ['aceite', 2],
          ['due_diligence_juridica', 3],
          ['due_diligence_fiscal', 11],
          ['analise_investimento', 12],
          ['cartorio', 13],
          ['pagamento', 14],
          ['finalizada', 15],
        ],
        { preco: '100000.10' },
      ),
      ...hist(
        'b',
        [
          ['precificacao', 11],
          ['aceite', 11],
          ['due_diligence_juridica', 12],
        ],
        { preco: 50000.25 },
      ),
    ]);
    expect(r).toEqual({
      contatado: { qtd: 0, valor: 0 },
      enviada: { qtd: 1, valor: 50000.25 },
      aceita: { qtd: 1, valor: 50000.25 },
      juridico: { qtd: 1, valor: 100000.1 },
      compra: { qtd: 1, valor: 100000.1 },
      paga: { qtd: 1, valor: 100000.1 },
    });
  });

  it('proposta recusada e refeita: foi enviada, e a nova conta no dia dela', () => {
    // Enviada antes do período, recusada, e a nova saiu hoje.
    const refeita = hist('a', [
      ['precificacao', 1],
      ['aceite', 2],
      ['precificacao', 5, 'gestao'],
      ['aceite', 20],
    ]);
    expect(conta(refeita).enviada.qtd).toBe(1);
    // Refeita pela mesma pessoa em poucos minutos: também conta.
    const rapida = hist('c', [
      ['precificacao', 1],
      ['aceite', 2],
      ['precificacao', 20],
      ['aceite', 20],
    ]);
    expect(conta(rapida).enviada.qtd).toBe(1);
    // Só recusada, dentro do período: foi enviada mesmo assim.
    const recusada = hist('b', [
      ['precificacao', 11],
      ['aceite', 12],
      ['precificacao', 13],
    ]);
    expect(conta(recusada).enviada.qtd).toBe(1);
  });

  it('voltar do jurídico para o Aceite, ou reabrir, não é mandar proposta de novo', () => {
    const r = conta(
      hist('a', [
        ['precificacao', 1],
        ['aceite', 2],
        ['due_diligence_juridica', 3],
        ['aceite', 12],
        ['cancelada', 13],
        ['aceite', 14],
      ]),
    );
    expect([r.enviada.qtd, r.aceita.qtd]).toEqual([0, 0]);
  });

  it('proposta marcada no CRM e depois na operação é um credor só', () => {
    const historico = historicoLimpo([
      ...hist(
        'a',
        [
          ['precificacao', 12],
          ['aceite', 13],
        ],
        { preco: 100000.1 },
      ),
      // Virou operação hoje e a proposta ainda não saiu por ela.
      ...hist('b', [['precificacao', 13]]),
    ]);
    const cedente = { cedente_nome: 'CREDOR INVENTADO DA SILVA', cedente_cpf: '111.222.333-44' };
    const processos = operacoesPorProcesso([
      { id: 'a', numero_processo: '0000001-00.2026.8.02.0001', ...cedente },
      { id: 'velha', numero_processo: '0000002-00.2026.8.02.0001', ...cedente },
    ]);
    const marcou = (id: string, lead: Partial<NonNullable<MudancaCredor['lead']>>) =>
      mudou(id, 'qualificado', 'proposta_enviada', {
        valor_proposta_indicativa: 90000,
        ...lead,
      });
    const mudancas = semPropostaRepetida(
      [
        marcou('ligado', { operacao_id: 'a' }),
        // Operação aberta direto, sem passar pelo CRM: a ligação é o processo.
        marcou('pelo-processo', { numero_processo: '00000010020268020001' }),
        // A operação dele não andou no período: a proposta é antiga.
        marcou('antigo', { numero_processo: '0000002-00.2026.8.02.0001' }),
        // Mesmo processo, outra pessoa: a proposta é dela.
        marcou('outro-cpf', { numero_processo: '00000010020268020001', cpf_cnpj: '99988877766' }),
        marcou('outro-nome', {
          numero_processo: '00000010020268020001',
          nome: 'Vizinha Inventada',
        }),
        marcou('so-no-crm', { valor_proposta_indicativa: '80000.05' }),
        marcou('sem-proposta-na-operacao', { operacao_id: 'b' }),
      ],
      historico,
      processos,
    );
    expect(mudancas.map((m) => m.lead_id)).toEqual([
      'outro-cpf',
      'outro-nome',
      'so-no-crm',
      'sem-proposta-na-operacao',
    ]);
    const r = caminhoNoPeriodo({ desde, mudancas, historico });
    expect(r.enviada.qtd).toBe(5);
    expect(r.enviada.valor).toBeCloseTo(450000.15, 2);
  });

  it('contatado é quem saiu de Novo ou de Perdido para falar com a equipe, uma vez', () => {
    const r = conta(
      [],
      [
        mudou('l1', 'novo', 'em_contato'),
        mudou('l1', 'em_contato', 'qualificado'),
        mudou('l1', 'novo', 'em_contato'),
        mudou('l2', 'novo', 'qualificado'),
        // Descartado sem ninguém procurar.
        mudou('l3', 'novo', 'perdido'),
        mudou('l4', 'perdido', 'em_contato'),
        // Voltou de Perdido: foi procurado, mas a proposta é a de antes.
        mudou('l5', 'perdido', 'proposta_enviada'),
      ],
    );
    expect(r.contatado).toEqual({ qtd: 4, valor: 0 });
    expect(r.enviada.qtd).toBe(0);
  });
});
