import { describe, expect, it } from 'vitest';
import {
  idsCitados,
  montarHistorico,
  type AtividadeBruta,
  type MensagemBruta,
  type TarefaBruta,
} from './historico';

// Nomes fictícios: o repo é público.
const nomes = { g: 'Gestora (Diretora Operacional)', e: 'Estagiária', f: 'Fulano' };
const A = (o: Partial<AtividadeBruta> & Pick<AtividadeBruta, 'tipo'>): AtividadeBruta => ({
  autor_id: null,
  de: null,
  para: null,
  detalhe: null,
  created_at: '2026-12-07T17:00:00Z',
  ...o,
});
const so = (atividades: AtividadeBruta[], m: MensagemBruta[] = [], t: TarefaBruta[] = []) =>
  montarHistorico({ atividades, mensagens: m, tarefas: t, nomes });

describe('montarHistorico', () => {
  it('distribuído: quem mandou e pra pasta de quem (sem o cargo)', () => {
    const [item] = so([A({ tipo: 'recebeu', autor_id: 'g', para: 'e', detalhe: 'distribuido' })]);
    expect(item.texto).toBe('Gestora mandou pra pasta de Estagiária');
    expect(item.detalhe).toBe('Distribuído do Banco de processos');
  });

  it('chegou sozinho (robô do WhatsApp) e credor de antes do histórico', () => {
    expect(so([A({ tipo: 'recebeu', detalhe: 'whatsapp' })])[0]).toMatchObject({
      texto: 'Chegou no CRM sozinho',
      detalhe: 'Origem: WhatsApp · sem dono',
    });
    expect(so([A({ tipo: 'recebeu', para: 'e', detalhe: 'antes_do_historico' })])[0].texto).toBe(
      'Entrou no CRM antes do histórico começar',
    );
  });

  it('etapa com motivo de perda e troca de dono com motivo', () => {
    const [etapa] = so([
      A({ tipo: 'etapa', autor_id: 'e', de: 'em_contato', para: 'perdido', detalhe: 'Já vendeu' }),
    ]);
    expect(etapa.texto).toBe('Estagiária mudou de Em contato pra Perdido');
    expect(etapa.detalhe).toBe('Motivo: Já vendeu');

    const [dono] = so([
      A({ tipo: 'dono', autor_id: 'g', de: 'e', para: 'f', detalhe: 'Estagiária saiu' }),
    ]);
    expect(dono.texto).toBe('Gestora passou de Estagiária pra Fulano');
    expect(dono.detalhe).toBe('Motivo: Estagiária saiu');
  });

  it('dados: achou telefone, trocou e-mail, proposta em reais', () => {
    const itens = so([
      A({
        tipo: 'dados',
        autor_id: 'e',
        para: '82999990000',
        detalhe: 'telefone',
        created_at: '1',
      }),
      A({
        tipo: 'dados',
        autor_id: 'e',
        de: 'a@x',
        para: 'b@x',
        detalhe: 'email',
        created_at: '2',
      }),
      A({ tipo: 'dados', autor_id: 'e', para: '45000', detalhe: 'proposta', created_at: '3' }),
    ]);
    // toLocaleString põe espaço não separável depois do "R$".
    expect(itens.map((i) => i.texto.replace(/\s/g, ' '))).toEqual([
      'Estagiária colocou a proposta em R$ 45.000,00',
      'Estagiária trocou o e-mail',
      'Estagiária achou o telefone',
    ]);
    expect(itens[1].detalhe).toBe('a@x → b@x');
    expect(itens[2].detalhe).toBe('(82) 99999-0000');
  });

  it('sem autor é o sistema; autor desconhecido não quebra', () => {
    expect(so([A({ tipo: 'etapa', de: 'novo', para: 'qualificado' })])[0].texto).toBe(
      'O sistema mudou de Novo pra Qualificado',
    );
    expect(so([A({ tipo: 'abriu', autor_id: 'zzz' })])[0].texto).toBe('Alguém da equipe abriu');
  });

  it('junta mensagens e retornos e ordena do mais novo pro mais velho', () => {
    const itens = montarHistorico({
      nomes,
      atividades: [A({ tipo: 'abriu', autor_id: 'e', created_at: '2026-12-07T17:03:00Z' })],
      mensagens: [
        {
          direcao: 'saida',
          autor: 'humano',
          autor_id: 'e',
          template_nome: null,
          created_at: '2026-12-07T17:05:00Z',
        },
        {
          direcao: 'entrada',
          autor: 'contato',
          autor_id: null,
          template_nome: null,
          created_at: '2026-12-07T17:30:00Z',
        },
      ],
      tarefas: [
        {
          titulo: 'Ligar de novo',
          prazo: '2026-12-09',
          criado_por_id: 'e',
          created_at: '2026-12-07T17:10:00Z',
          concluida_em: null,
          concluida_por_id: null,
        },
      ],
    });
    expect(itens.map((i) => i.texto)).toEqual([
      'O credor respondeu no WhatsApp',
      'Estagiária agendou retorno',
      'Estagiária mandou mensagem no WhatsApp',
      'Estagiária abriu',
    ]);
    expect(itens[1].detalhe).toBe('Ligar de novo · 09/12');
  });
});

describe('idsCitados', () => {
  it('pega autores, donos de/para e quem criou/concluiu retorno, sem repetir', () => {
    expect(
      idsCitados({
        atividades: [
          A({ tipo: 'dono', autor_id: 'g', de: 'e', para: 'f' }),
          A({ tipo: 'abriu', autor_id: 'e' }),
        ],
        mensagens: [],
        tarefas: [
          {
            titulo: 't',
            prazo: null,
            criado_por_id: 'g',
            created_at: '1',
            concluida_em: '2',
            concluida_por_id: 'f',
          },
        ],
      }).sort(),
    ).toEqual(['e', 'f', 'g']);
  });

  it('em "etapa" e "dados", de/para não são pessoas', () => {
    expect(
      idsCitados({
        atividades: [A({ tipo: 'etapa', de: 'novo', para: 'ganho' })],
        mensagens: [],
        tarefas: [],
      }),
    ).toEqual([]);
  });

  it('retorno cancelado e o "Respondeu" da tela Hoje', () => {
    const t = (o: Partial<TarefaBruta>): TarefaBruta => ({
      titulo: 'Tentar de novo: não atendeu (14h)',
      prazo: '2026-12-08',
      criado_por_id: 'e',
      created_at: '2026-12-07T17:00:00Z',
      concluida_em: null,
      concluida_por_id: null,
      status: 'pendente',
      ...o,
    });
    expect(so([], [], [t({ status: 'cancelada' })])[0].detalhe).toBe(
      'Tentar de novo: não atendeu (14h) · 08/12 · cancelado',
    );
    // Um item só, não "agendou" e "concluiu".
    expect(
      so(
        [],
        [],
        [
          t({
            titulo: 'O credor respondeu',
            prazo: null,
            status: 'concluida',
            concluida_em: '2026-12-07T17:00:00Z',
            concluida_por_id: 'e',
          }),
        ],
      ),
    ).toMatchObject([{ texto: 'O credor respondeu', detalhe: 'Registrado por Estagiária' }]);
  });
});
