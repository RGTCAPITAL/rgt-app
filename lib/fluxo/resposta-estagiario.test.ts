import { describe, expect, it } from 'vitest';
import {
  montarRespostaEstagiario,
  quandoBR,
  semAutor,
  type DocResp,
  type TarefaResp,
} from './resposta-estagiario';

// Nomes inventados (o repositório é público).
const ADV = { id: 'adv-1', nome: 'Beltrano Advogado' };
const EST = { id: 'est-1', nome: 'Fulano Estagiário' };
const CREDOR = 'Maria Exemplo';

const pedido = (created_at: string, texto: string, status = 'concluida'): TarefaResp => ({
  titulo: `Pedido do jurídico: ${CREDOR}`,
  descricao: `${ADV.nome}: ${texto}`,
  status,
  created_at,
  criado_por_id: ADV.id,
  criado_por: { nome: ADV.nome },
});

const resposta = (created_at: string, texto: string, status = 'pendente'): TarefaResp => ({
  titulo: `Estagiário respondeu: ${CREDOR}`,
  descricao: `${EST.nome}: ${texto}`,
  status,
  created_at,
  criado_por_id: EST.id,
  criado_por: { nome: EST.nome },
});

const doc = (id: string, uploaded_at: string, quem = EST, tipo = 'decisao_judicial'): DocResp => ({
  id,
  tipo,
  nome_original: `${id}.pdf`,
  storage_path: `op-teste/${id}.pdf`,
  uploaded_at,
  uploaded_by: quem.id,
  uploader: { nome: quem.nome },
});

const outras: TarefaResp[] = [
  {
    titulo: `Parecer jurídico: ${CREDOR}`,
    descricao: null,
    status: 'pendente',
    created_at: '2026-12-22T21:00:00Z',
    criado_por_id: 'gestao-1',
    criado_por: { nome: 'Ciclano Gestão' },
  },
];

describe('montarRespostaEstagiario', () => {
  it('sem resposta aberta (já decidida ou nunca houve) não mostra nada', () => {
    expect(montarRespostaEstagiario(outras, [])).toBeNull();
    const decidida = [
      ...outras,
      pedido('2026-12-22T22:13:32Z', 'Falta a decisão da folha 10'),
      resposta('2026-12-22T22:24:49Z', 'Anexei a decisão', 'concluida'),
    ];
    expect(montarRespostaEstagiario(decidida, [doc('d1', '2026-12-22T22:24:10Z')])).toBeNull();
  });

  it('resposta aberta: traz o pedido, tira o nome da frente e mostra a hora de Brasília', () => {
    const r = montarRespostaEstagiario(
      [
        ...outras,
        pedido('2026-12-22T22:13:32Z', 'Falta a decisão da folha 10'),
        resposta('2026-12-22T22:24:49Z', 'Anexei a decisão da folha 10', 'em_andamento'),
      ],
      [],
      ADV.id,
    );
    expect(r).not.toBeNull();
    expect(r!.pedido).toEqual({
      texto: 'Falta a decisão da folha 10',
      autor: ADV.nome,
      quando: '22/12/2026 às 19:13',
      ehSeu: true,
    });
    expect(r!.resposta).toEqual({
      texto: 'Anexei a decisão da folha 10',
      autor: EST.nome,
      quando: '22/12/2026 às 19:24',
    });
  });

  it('"Seu pedido" só para quem pediu', () => {
    const t = [pedido('2026-12-22T22:13:32Z', 'x'), resposta('2026-12-22T22:24:49Z', 'y')];
    expect(montarRespostaEstagiario(t, [], 'admin-1')!.pedido!.ehSeu).toBe(false);
    expect(montarRespostaEstagiario(t, [])!.pedido!.ehSeu).toBe(false);
  });

  it('arquivos: entra o que veio desde o pedido; sai o anterior e o que o advogado subiu', () => {
    const r = montarRespostaEstagiario(
      [
        pedido('2026-12-22T22:13:32Z', 'Falta a decisão'),
        resposta('2026-12-22T22:24:49Z', 'Feito'),
      ],
      [
        doc('depois-da-resposta', '2026-12-22T22:30:00Z'),
        doc('antes-do-pedido', '2026-12-22T20:00:00Z'),
        doc('do-advogado', '2026-12-22T22:20:00Z', ADV),
        doc('decisao', '2026-12-22T22:24:10Z'),
      ],
    );
    expect(r!.arquivos.map((a) => a.id)).toEqual(['decisao', 'depois-da-resposta']);
    expect(r!.arquivos[0]).toEqual({
      id: 'decisao',
      nome: 'decisao.pdf',
      tipo: 'Decisão judicial',
      storagePath: 'op-teste/decisao.pdf',
      autor: EST.nome,
      quando: '22/12/2026 às 19:24',
    });
  });

  it('duas rodadas: usa o segundo pedido e só os arquivos desde ele', () => {
    const r = montarRespostaEstagiario(
      [
        // fora de ordem de propósito
        resposta('2026-12-22T15:00:00Z', 'Segunda resposta'),
        pedido('2026-12-22T10:00:00Z', 'Primeiro pedido'),
        resposta('2026-12-22T11:00:00Z', 'Primeira resposta', 'concluida'),
        pedido('2026-12-22T14:00:00Z', 'Segundo pedido'),
      ],
      [doc('rodada-1', '2026-12-22T10:30:00Z'), doc('rodada-2', '2026-12-22T14:30:00Z')],
    );
    expect(r!.pedido!.texto).toBe('Segundo pedido');
    expect(r!.resposta.texto).toBe('Segunda resposta');
    expect(r!.arquivos.map((a) => a.id)).toEqual(['rodada-2']);
  });

  it('sem tarefa de pedido (operação antiga): só a resposta, sem arquivos', () => {
    const r = montarRespostaEstagiario(
      [resposta('2026-12-22T15:00:00Z', 'Feito')],
      [doc('qualquer', '2026-12-22T14:30:00Z')],
    );
    expect(r!.pedido).toBeNull();
    expect(r!.arquivos).toEqual([]);
  });
});

describe('montarRespostaEstagiario depois de trocar o advogado', () => {
  const NOVO = { id: 'adv-2', nome: 'Sicrana Advogada' };
  const parecer = (created_at: string, status = 'pendente'): TarefaResp => ({
    titulo: `Parecer jurídico: ${CREDOR}`,
    descricao: null,
    status,
    created_at,
    criado_por_id: 'gestao-1',
    criado_por: { nome: 'Ciclano Gestão' },
  });
  const ped = pedido('2026-12-22T10:00:00Z', 'Falta a decisão');

  it('trocou com o pedido aberto: o novo vê a resposta e o pedido do antigo', () => {
    const r = montarRespostaEstagiario(
      [ped, resposta('2026-12-22T12:00:00Z', 'Anexei')],
      [doc('decisao', '2026-12-22T11:00:00Z'), doc('do-novo', '2026-12-22T13:00:00Z', NOVO)],
      NOVO.id,
      { juridicoId: NOVO.id },
    );
    expect(r!.resposta.texto).toBe('Anexei');
    expect(r!.pedido).toMatchObject({ texto: 'Falta a decisão', autor: ADV.nome, ehSeu: false });
    expect(r!.arquivos.map((a) => a.id)).toEqual(['decisao']);
  });

  it('trocou depois da resposta: a tarefa do antigo fechou, mas o novo ainda lê', () => {
    const tarefas = [
      parecer('2026-12-22T09:00:00Z', 'concluida'),
      ped,
      resposta('2026-12-22T12:00:00Z', 'Anexei', 'concluida'),
      parecer('2026-12-22T13:00:00Z'),
    ];
    expect(montarRespostaEstagiario(tarefas, [], NOVO.id)!.resposta.texto).toBe('Anexei');
    // Saiu parecer depois da resposta: ela já foi usada, não volta à tela.
    expect(
      montarRespostaEstagiario(tarefas, [], NOVO.id, { ultimoParecerEm: '2026-12-22T12:30:00Z' }),
    ).toBeNull();
    // Parecer de antes da resposta não conta.
    expect(
      montarRespostaEstagiario(tarefas, [], NOVO.id, { ultimoParecerEm: '2026-12-21T12:30:00Z' }),
    ).not.toBeNull();
  });

  it('reenvio com um pedido mais novo sem retorno: a resposta velha não volta', () => {
    expect(
      montarRespostaEstagiario(
        [
          ped,
          resposta('2026-12-22T12:00:00Z', 'Anexei', 'concluida'),
          pedido('2026-12-22T14:00:00Z', 'Falta também a certidão'),
          parecer('2026-12-22T16:00:00Z'),
        ],
        [],
        ADV.id,
      ),
    ).toBeNull();
  });

  it('resposta fechada sem tarefa de parecer mais nova: continua sem caixa', () => {
    expect(
      montarRespostaEstagiario(
        [
          parecer('2026-12-22T09:00:00Z'),
          ped,
          resposta('2026-12-22T12:00:00Z', 'Anexei', 'concluida'),
        ],
        [],
      ),
    ).toBeNull();
  });
});

describe('semAutor', () => {
  it('tira o nome de quem escreveu', () => {
    expect(semAutor('Fulano Estagiário: Anexei', 'Fulano Estagiário')).toBe('Anexei');
  });
  it('tira as palavras de reserva do fluxo quando a pessoa não tem nome', () => {
    expect(semAutor('estagiário: Anexei', null)).toBe('Anexei');
    expect(semAutor('jurídico: Falta a folha 10', null)).toBe('Falta a folha 10');
  });
  it('sem prefixo conhecido, mostra o texto inteiro', () => {
    expect(semAutor('Outro Nome: texto', 'Fulano')).toBe('Outro Nome: texto');
    expect(semAutor(null, 'Fulano')).toBe('');
  });
});

describe('quandoBR', () => {
  it('fixa o horário de Brasília, inclusive na virada do dia em UTC', () => {
    expect(quandoBR('2026-12-23T01:30:00Z')).toBe('22/12/2026 às 22:30');
  });
});
