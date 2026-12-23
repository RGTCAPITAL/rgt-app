import { describe, expect, it } from 'vitest';
import {
  corDoPrazo,
  ehMinha,
  ehTarefaDeDocumentos,
  fechaPeloFluxo,
  montarPendencias,
  resumirOutros,
  tarefasDoJuridico,
  tarefasProntasParaFechar,
  type TarefaPendencia,
} from './pendencias';

// Ids e nomes inventados: nenhum dado de credor de verdade.
const HOJE = '2026-12-23';
const EU = 'usuario-estagiario';
const ADVOGADO = 'usuario-advogado';
const DONO = 'usuario-dono';

const DOCS_INCOMPLETOS = { cedenteCompleto: false, certidoesCompletas: false };
const SO_CEDENTE = { cedenteCompleto: true, certidoesCompletas: false };
const TUDO_COMPLETO = { cedenteCompleto: true, certidoesCompletas: true };

function tarefa(p: Partial<TarefaPendencia> & { id: string }): TarefaPendencia {
  return {
    titulo: `Tarefa ${p.id}`,
    prazo: null,
    destinatario_id: null,
    destinatario_perfil: null,
    criado_por_id: null,
    destinatario: null,
    ...p,
  };
}

describe('corDoPrazo', () => {
  it('prazo antes de hoje: vermelho', () => {
    expect(corDoPrazo('2026-12-22', HOJE)).toBe('vermelho');
  });
  it('prazo hoje: amarelo', () => {
    expect(corDoPrazo('2026-12-23', HOJE)).toBe('amarelo');
  });
  it('prazo depois de hoje: neutro', () => {
    expect(corDoPrazo('2026-12-24', HOJE)).toBe('neutro');
  });
  it('sem prazo: neutro', () => {
    expect(corDoPrazo(null, HOJE)).toBe('neutro');
  });
  it('prazo com hora vale pelo dia', () => {
    expect(corDoPrazo('2026-12-23T18:00:00Z', HOJE)).toBe('amarelo');
    expect(corDoPrazo('2026-12-01T10:00:00Z', HOJE)).toBe('vermelho');
  });
});

describe('ehMinha', () => {
  it('endereçada a mim', () => {
    expect(ehMinha({ destinatario_id: EU, destinatario_perfil: null }, EU, 'juridico')).toBe(true);
  });
  it('endereçada a outra pessoa, mesmo do meu perfil', () => {
    expect(
      ehMinha({ destinatario_id: ADVOGADO, destinatario_perfil: 'juridico' }, EU, 'juridico'),
    ).toBe(false);
  });
  it('sem pessoa, para o meu perfil', () => {
    expect(ehMinha({ destinatario_id: null, destinatario_perfil: 'gestao' }, EU, 'gestao')).toBe(
      true,
    );
  });
  it('sem pessoa, para outro perfil', () => {
    expect(ehMinha({ destinatario_id: null, destinatario_perfil: 'gestao' }, EU, 'juridico')).toBe(
      false,
    );
  });
  it('perfil vazio nunca casa com tarefa sem perfil', () => {
    expect(ehMinha({ destinatario_id: null, destinatario_perfil: null }, EU, '')).toBe(false);
  });
});

describe('ehTarefaDeDocumentos', () => {
  it('reconhece as duas tarefas de documentos', () => {
    expect(ehTarefaDeDocumentos('Pedir os documentos ao credor: Ana Exemplo')).toBe(true);
    expect(ehTarefaDeDocumentos('Certidões e Serasa: Ana Exemplo')).toBe(true);
  });
  it('as outras não', () => {
    expect(ehTarefaDeDocumentos('Parecer jurídico: Ana Exemplo')).toBe(false);
    expect(ehTarefaDeDocumentos('Ligar para a Ana')).toBe(false);
  });
});

describe('fechaPeloFluxo', () => {
  it('as que saem com uma ação do bloco "Agora"', () => {
    for (const titulo of [
      'Parecer jurídico: Ana Exemplo',
      'Pedido do jurídico: Ana Exemplo',
      'Estagiário respondeu: Ana Exemplo',
      'Análise de investimento: Ana Exemplo',
      'Marcar o cartório: Ana Exemplo',
      'Cartório marcado: Ana Exemplo',
      'Pagar o cedente: Ana Exemplo',
    ]) {
      expect(fechaPeloFluxo(titulo)).toBe(true);
    }
  });
  it('as de documentos, o "Avisar o credor" e as escritas à mão ficam de fora', () => {
    for (const titulo of [
      'Pedir os documentos ao credor: Ana Exemplo',
      'Certidões e Serasa: Ana Exemplo',
      'Avisar o credor: Ana Exemplo',
      'Ligar para a Ana amanhã',
    ]) {
      expect(fechaPeloFluxo(titulo)).toBe(false);
    }
  });
});

describe('tarefasProntasParaFechar', () => {
  const abertas = [
    { id: 'pedir', titulo: 'Pedir os documentos ao credor: Ana Exemplo' },
    { id: 'certidoes', titulo: 'Certidões e Serasa: Ana Exemplo' },
    { id: 'parecer', titulo: 'Parecer jurídico: Ana Exemplo' },
    { id: 'manual', titulo: 'Conferir o RG' },
  ];

  it('documentos incompletos: nenhuma', () => {
    expect(tarefasProntasParaFechar(abertas, DOCS_INCOMPLETOS)).toEqual([]);
  });
  it('só o cedente completo: só a de pedir os documentos', () => {
    expect(tarefasProntasParaFechar(abertas, SO_CEDENTE)).toEqual(['pedir']);
  });
  it('cedente e certidões completos: as duas de documentos', () => {
    expect(tarefasProntasParaFechar(abertas, TUDO_COMPLETO)).toEqual(['pedir', 'certidoes']);
  });
  it('certidões completas sem o cedente: a de certidões ainda não', () => {
    expect(
      tarefasProntasParaFechar(abertas, { cedenteCompleto: false, certidoesCompletas: true }),
    ).toEqual([]);
  });
  it('lista vazia', () => {
    expect(tarefasProntasParaFechar([], TUDO_COMPLETO)).toEqual([]);
  });
});

describe('montarPendencias', () => {
  const base = { userId: EU, perfil: 'juridico', hojeIso: HOJE, docs: DOCS_INCOMPLETOS };

  it('minhas primeiro; em cada grupo, vencida, vence hoje e no prazo; empate na ordem original', () => {
    const tarefas = [
      tarefa({ id: 'outro-neutro', destinatario_id: ADVOGADO, prazo: '2026-12-30' }),
      tarefa({ id: 'minha-neutra-1', destinatario_id: EU }),
      tarefa({ id: 'outro-vencida', destinatario_id: ADVOGADO, prazo: '2026-12-20' }),
      tarefa({ id: 'minha-hoje', destinatario_id: EU, prazo: HOJE }),
      tarefa({ id: 'minha-neutra-2', destinatario_id: EU, prazo: '2027-01-05' }),
      tarefa({ id: 'minha-vencida', destinatario_id: EU, prazo: '2026-12-01' }),
      tarefa({ id: 'outro-hoje', destinatario_id: ADVOGADO, prazo: HOJE }),
    ];
    const ids = montarPendencias({ ...base, tarefas }).map((t) => t.id);
    expect(ids).toEqual([
      'minha-vencida',
      'minha-hoje',
      'minha-neutra-1',
      'minha-neutra-2',
      'outro-vencida',
      'outro-hoje',
      'outro-neutro',
    ]);
  });

  it('não muda o array recebido', () => {
    const tarefas = [
      tarefa({ id: 'a', destinatario_id: ADVOGADO }),
      tarefa({ id: 'b', destinatario_id: EU }),
    ];
    montarPendencias({ ...base, tarefas });
    expect(tarefas.map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('quem: "Você", nome, perfil escrito ou "Sem responsável"', () => {
    const tarefas = [
      tarefa({ id: 'minha', destinatario_id: EU, destinatario: { nome: 'Bia Teste' } }),
      tarefa({ id: 'pessoa', destinatario_id: ADVOGADO, destinatario: { nome: 'Caio Teste' } }),
      tarefa({ id: 'perfil', destinatario_perfil: 'gestao' }),
      tarefa({ id: 'perfil-desconhecido', destinatario_perfil: 'financeiro' }),
      tarefa({ id: 'ninguem' }),
    ];
    const quem = Object.fromEntries(
      montarPendencias({ ...base, tarefas }).map((t) => [t.id, t.quem]),
    );
    expect(quem).toEqual({
      minha: 'Você',
      pessoa: 'Caio Teste',
      perfil: 'Gestão',
      'perfil-desconhecido': 'financeiro',
      ninguem: 'Sem responsável',
    });
  });

  it('tarefa do meu perfil, sem pessoa: é minha e aparece como "Você"', () => {
    const [item] = montarPendencias({
      ...base,
      tarefas: [tarefa({ id: 'do-perfil', destinatario_perfil: 'juridico' })],
    });
    expect(item.minha).toBe(true);
    expect(item.quem).toBe('Você');
  });

  it('cor de cada item segue o prazo', () => {
    const tarefas = [
      tarefa({ id: 'v', prazo: '2026-12-22' }),
      tarefa({ id: 'a', prazo: HOJE }),
      tarefa({ id: 'n', prazo: '2026-12-24' }),
    ];
    const cor = Object.fromEntries(
      montarPendencias({ ...base, tarefas }).map((t) => [t.id, t.cor]),
    );
    expect(cor).toEqual({ v: 'vermelho', a: 'amarelo', n: 'neutro' });
  });

  describe('podeMarcar (mesma regra do banco)', () => {
    const tarefas = [
      tarefa({ id: 'para-mim', destinatario_id: EU }),
      tarefa({ id: 'criei', destinatario_id: ADVOGADO, criado_por_id: EU }),
      tarefa({ id: 'de-outro', destinatario_id: ADVOGADO, criado_por_id: DONO }),
      tarefa({ id: 'meu-perfil', destinatario_perfil: 'juridico', criado_por_id: DONO }),
    ];
    const marcar = (perfil: string) =>
      Object.fromEntries(
        montarPendencias({ ...base, perfil, tarefas }).map((t) => [t.id, t.podeMarcar]),
      );

    it('jurídico: só a endereçada a ele e a que ele criou', () => {
      expect(marcar('juridico')).toEqual({
        'para-mim': true,
        criei: true,
        'de-outro': false,
        // A RLS não deixa as pessoas do perfil fecharem tarefa endereçada só ao perfil.
        'meu-perfil': false,
      });
    });
    it('admin e gestão marcam qualquer uma', () => {
      for (const perfil of ['admin', 'gestao']) {
        expect(Object.values(marcar(perfil)).every(Boolean)).toBe(true);
      }
    });
    it('tarefa que o fluxo fecha: sem botão, nem para o destinatário nem para o admin', () => {
      const doFluxo = [
        tarefa({ id: 'parecer', titulo: 'Parecer jurídico: Ana Exemplo', destinatario_id: EU }),
        tarefa({ id: 'pedido', titulo: 'Pedido do jurídico: Ana Exemplo', destinatario_id: EU }),
        tarefa({
          id: 'documentos',
          titulo: 'Pedir os documentos ao credor: Ana Exemplo',
          destinatario_id: EU,
        }),
      ];
      for (const perfil of ['juridico', 'admin']) {
        const r = Object.fromEntries(
          montarPendencias({ ...base, perfil, tarefas: doFluxo }).map((t) => [t.id, t.podeMarcar]),
        );
        expect(r).toEqual({ parecer: false, pedido: false, documentos: true });
      }
    });
  });

  it('documentos incompletos: nenhuma pronta para fechar', () => {
    const itens = montarPendencias({
      ...base,
      tarefas: [
        tarefa({ id: 'pedir', titulo: 'Pedir os documentos ao credor: Ana Exemplo' }),
        tarefa({ id: 'certidoes', titulo: 'Certidões e Serasa: Ana Exemplo' }),
      ],
    });
    expect(itens.every((t) => !t.prontaParaFechar)).toBe(true);
  });

  it('documentos completos: as de documentos ficam prontas para fechar, as outras não', () => {
    const itens = montarPendencias({
      ...base,
      docs: TUDO_COMPLETO,
      tarefas: [
        tarefa({ id: 'pedir', titulo: 'Pedir os documentos ao credor: Ana Exemplo' }),
        tarefa({ id: 'certidoes', titulo: 'Certidões e Serasa: Ana Exemplo' }),
        tarefa({ id: 'parecer', titulo: 'Parecer jurídico: Ana Exemplo' }),
      ],
    });
    expect(Object.fromEntries(itens.map((t) => [t.id, t.prontaParaFechar]))).toEqual({
      pedir: true,
      certidoes: true,
      parecer: false,
    });
  });

  it('sem tarefas: lista vazia', () => {
    expect(montarPendencias({ ...base, tarefas: [] })).toEqual([]);
  });
});

describe('resumirOutros', () => {
  const perfilPorId = new Map([
    [ADVOGADO, 'juridico'],
    ['outro-advogado', 'juridico'],
    [DONO, 'comercial'],
    ['gestora', 'gestao'],
    ['diretor', 'admin'],
  ]);
  const resumo = (tarefas: TarefaPendencia[]) =>
    resumirOutros({ tarefas, userId: ADVOGADO, perfil: 'juridico', hojeIso: HOJE, perfilPorId });

  it('junta por perfil, conta as atrasadas e deixa as dele de fora', () => {
    expect(
      resumo([
        tarefa({ id: 'minha', destinatario_id: ADVOGADO, prazo: '2026-12-01' }),
        tarefa({ id: 'do-meu-perfil', destinatario_perfil: 'juridico' }),
        tarefa({ id: 'gestao-perfil', destinatario_perfil: 'gestao' }),
        tarefa({ id: 'dono-vencida', destinatario_id: DONO, prazo: '2026-12-22' }),
        tarefa({ id: 'dono-hoje', destinatario_id: DONO, prazo: HOJE }),
        tarefa({ id: 'gestao-pessoa', destinatario_id: 'gestora' }),
      ]),
    ).toEqual([
      { rotulo: 'Com o estagiário', total: 2, atrasadas: 1 },
      { rotulo: 'Com a gestão', total: 2, atrasadas: 0 },
    ]);
  });

  it('a pessoa vale mais que o perfil escrito na tarefa', () => {
    expect(
      resumo([tarefa({ id: 'x', destinatario_id: 'diretor', destinatario_perfil: 'gestao' })]),
    ).toEqual([{ rotulo: 'Com o admin', total: 1, atrasadas: 0 }]);
  });

  it('outro advogado, conta desativada e sem responsável', () => {
    expect(
      resumo([
        tarefa({ id: 'ninguem' }),
        tarefa({ id: 'desativada', destinatario_id: 'conta-que-saiu' }),
        tarefa({ id: 'colega', destinatario_id: 'outro-advogado' }),
      ]).map((g) => g.rotulo),
    ).toEqual(['Com outro advogado', 'Com outra pessoa', 'Sem responsável']);
  });

  it('só tarefas dele, ou nenhuma: vazio', () => {
    expect(resumo([tarefa({ id: 'minha', destinatario_id: ADVOGADO })])).toEqual([]);
    expect(resumo([])).toEqual([]);
  });
});

describe('tarefasDoJuridico', () => {
  it('as dele, as que ele criou e os pedidos e respostas; o resto sai', () => {
    const ids = tarefasDoJuridico(
      [
        tarefa({ id: 'minha', destinatario_id: ADVOGADO }),
        tarefa({ id: 'do-perfil', destinatario_perfil: 'juridico' }),
        tarefa({ id: 'criei', destinatario_id: DONO, criado_por_id: ADVOGADO }),
        tarefa({
          id: 'pedido-de-outro',
          titulo: 'Pedido do jurídico: Ana Exemplo',
          destinatario_id: DONO,
          criado_por_id: 'outro-advogado',
        }),
        tarefa({
          id: 'resposta-a-outro',
          titulo: 'Estagiário respondeu: Ana Exemplo',
          destinatario_id: 'outro-advogado',
          criado_por_id: DONO,
        }),
        tarefa({
          id: 'certidoes',
          titulo: 'Certidões e Serasa: Ana Exemplo',
          destinatario_id: DONO,
        }),
        tarefa({ id: 'pagar', destinatario_perfil: 'gestao', criado_por_id: DONO }),
      ],
      ADVOGADO,
    ).map((t) => t.id);
    expect(ids).toEqual(['minha', 'do-perfil', 'criei', 'pedido-de-outro', 'resposta-a-outro']);
  });
});
