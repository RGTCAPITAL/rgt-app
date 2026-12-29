import { describe, expect, it } from 'vitest';
import {
  acoesPorDia,
  linhaDoTempo,
  numerosDaPessoa,
  pendenciasDaPessoa,
  quandoFoi,
  type AtividadeDaPessoa,
  type CredorDaPasta,
  type TarefaAberta,
} from './resumo';

const EU = 'u-ana';
const HOJE = '2026-12-07';

const credor = (c: Partial<CredorDaPasta>): CredorDaPasta => ({
  id: 'c1',
  nome: 'Credor A',
  status: 'novo',
  valor_processo: null,
  valor_proposta_indicativa: null,
  status_desde: null,
  distribuido_para: null,
  telefone: '82999990000',
  email: null,
  ...c,
});

const tarefa = (t: Partial<TarefaAberta>): TarefaAberta => ({
  id: 't1',
  titulo: 'Ligar',
  prazo: null,
  lead_id: null,
  operacao_id: null,
  criado_por_id: null,
  credor: null,
  operacao: null,
  ...t,
});

describe('numerosDaPessoa', () => {
  it('soma pasta, propostas em conversa e operações abertas', () => {
    const n = numerosDaPessoa(
      [
        credor({ status: 'novo', valor_processo: 100 }),
        credor({ status: 'em_contato', valor_processo: '200', valor_proposta_indicativa: 50 }),
        credor({
          status: 'proposta_enviada',
          valor_processo: 300,
          valor_proposta_indicativa: '70',
        }),
        credor({ status: 'ganho', valor_processo: 400 }),
        credor({ status: 'perdido', valor_processo: 999 }),
      ],
      [
        { id: 'o1', cedente_nome: 'X', etapa_atual: 'aceite', valor_total: 1000 },
        { id: 'o2', cedente_nome: 'Y', etapa_atual: 'finalizada', valor_total: 5000 },
      ],
    );
    expect(n).toEqual({
      credores: 4,
      valorProcessos: 1000,
      emConversa: 2,
      valorPropostas: 120,
      ganhos: 1,
      perdidos: 1,
      opsAbertas: 1,
      valorOps: 1000,
    });
  });
});

describe('pendenciasDaPessoa', () => {
  const base = { pessoaId: EU, hoje: HOJE, credores: [], tarefas: [], operacoesNaMao: [] };

  it('tarefa atrasada vem primeiro, depois a de hoje, depois as com prazo adiante', () => {
    const p = pendenciasDaPessoa({
      ...base,
      tarefas: [
        tarefa({ id: 'a', titulo: 'Mais tarde', prazo: '2026-12-20' }),
        tarefa({ id: 'b', titulo: 'Hoje', prazo: HOJE }),
        tarefa({
          id: 'c',
          titulo: 'Enviar proposta',
          prazo: '2026-10-23',
          lead_id: 'L1',
          criado_por_id: EU,
          credor: 'Credor A',
        }),
      ],
    });
    expect(p.map((x) => [x.texto, x.nivel, x.detalhe])).toEqual([
      ['Retorno: Enviar proposta', 'atrasado', 'Credor A · atrasado desde 23/10'],
      ['Hoje', 'hoje', 'vence hoje'],
      ['Mais tarde', 'normal', 'até 20/12'],
    ]);
    expect(p[0].href).toBe('/crm?lead=L1');
  });

  it('tarefa automática (sem quem agendou) não leva "Retorno:"', () => {
    const [p] = pendenciasDaPessoa({
      ...base,
      tarefas: [
        tarefa({ titulo: 'Conferir documentos', operacao_id: 'O1', operacao: 'Cedente X' }),
      ],
    });
    expect(p.texto).toBe('Conferir documentos');
    expect(p.detalhe).toBe('Cedente X');
    expect(p.href).toBe('/operacoes/O1');
  });

  it('não repete embaixo o nome que já está no título', () => {
    const [p] = pendenciasDaPessoa({
      ...base,
      tarefas: [
        tarefa({
          titulo: 'Parecer jurídico: Cedente X',
          prazo: '2026-12-20',
          operacao_id: 'O1',
          operacao: 'Cedente X',
        }),
      ],
    });
    expect(p.detalhe).toBe('até 20/12');
  });

  it('conta os novos que já chegaram e quantos estão sem contato; agendado pra amanhã fica de fora', () => {
    const [p] = pendenciasDaPessoa({
      ...base,
      credores: [
        credor({ status: 'novo' }),
        credor({ status: 'novo', telefone: null, email: null }),
        credor({ status: 'novo', distribuido_para: '2026-12-08' }),
      ],
    });
    expect(p.texto).toBe('2 credores novos esperando o primeiro contato');
    expect(p.detalhe).toBe('1 ainda sem telefone nem e-mail');
    expect(p.href).toBe(`/crm?dono=${EU}`);
  });

  it('aponta credor parado há mais de 14 dias na mesma etapa', () => {
    const [p] = pendenciasDaPessoa({
      ...base,
      credores: [
        credor({ nome: 'Credor A', status: 'qualificado', status_desde: '2026-11-01T12:00:00Z' }),
        credor({ nome: 'Credor B', status: 'em_contato', status_desde: '2026-12-01T12:00:00Z' }),
        // Ganho não é "parado".
        credor({ nome: 'Credor C', status: 'ganho', status_desde: '2026-10-01T12:00:00Z' }),
      ],
    });
    expect(p.texto).toBe('1 credor parado há mais de 14 dias na mesma etapa');
    expect(p.detalhe).toBe('Credor A (Qualificado)');
  });

  it('operação na mão da pessoa aparece; encerrada não', () => {
    const p = pendenciasDaPessoa({
      ...base,
      operacoesNaMao: [
        {
          id: 'O1',
          cedente_nome: 'Cedente X',
          etapa_atual: 'due_diligence_juridica',
          valor_total: 1,
        },
        { id: 'O2', cedente_nome: 'Cedente Y', etapa_atual: 'finalizada', valor_total: 1 },
      ],
    });
    expect(p).toEqual([
      {
        texto: 'Operação esperando: Cedente X',
        detalhe: 'DD Jurídica',
        href: '/operacoes/O1',
        nivel: 'normal',
      },
    ]);
  });

  it('sem nada pendente, lista vazia', () => {
    expect(pendenciasDaPessoa(base)).toEqual([]);
  });
});

describe('linhaDoTempo', () => {
  const at = (a: Partial<AtividadeDaPessoa>): AtividadeDaPessoa => ({
    tipo: 'abriu',
    autor_id: EU,
    de: null,
    para: null,
    detalhe: null,
    created_at: '2026-12-07T18:00:00Z',
    lead_id: 'L1',
    credor: 'Credor A',
    ...a,
  });
  const vazio = { pessoaId: EU, atividades: [], mensagens: [], passos: [], pareceres: [] };
  const nomes = { 'u-bia': 'Beatriz' };

  it('escreve cada ação em português e ordena do mais novo pro mais velho', () => {
    const itens = linhaDoTempo({
      ...vazio,
      nomes,
      atividades: [
        at({ tipo: 'abriu', created_at: '2026-12-07T10:00:00Z' }),
        at({
          tipo: 'etapa',
          de: 'novo',
          para: 'em_contato',
          created_at: '2026-12-07T11:00:00Z',
        }),
        at({
          tipo: 'dados',
          detalhe: 'proposta',
          para: '50000',
          created_at: '2026-12-07T12:00:00Z',
        }),
        at({
          tipo: 'dados',
          detalhe: 'telefone',
          para: '82999990000',
          created_at: '2026-12-07T13:00:00Z',
        }),
      ],
    });
    // O "R$" vem com espaço inseparável; troca pra comparar.
    expect(itens.map((i) => i.texto.replace(/ /g, ' '))).toEqual([
      'Achou o telefone de Credor A',
      'Colocou a proposta de Credor A em R$ 50.000,00',
      'Mudou Credor A pra Em contato',
      'Abriu Credor A',
    ]);
    expect(itens[2].detalhe).toBe('Estava em Novo');
    expect(itens.every((i) => i.href === '/crm?lead=L1')).toBe(true);
  });

  it('virar operação não aparece como "Ganho"', () => {
    const [i] = linhaDoTempo({
      ...vazio,
      nomes,
      atividades: [at({ tipo: 'etapa', de: 'qualificado', para: 'ganho' })],
    });
    expect(i).toMatchObject({
      texto: 'Abriu a operação de Credor A',
      detalhe: 'Estava em Qualificado',
    });
  });

  it('credor recebido da gestão entra na linha, mas não conta como ação da pessoa', () => {
    const [i] = linhaDoTempo({
      ...vazio,
      nomes,
      atividades: [at({ tipo: 'recebeu', autor_id: 'u-bia', para: EU, detalhe: 'distribuido' })],
    });
    expect(i).toMatchObject({
      texto: 'Recebeu Credor A',
      detalhe: 'Distribuído por Beatriz',
      dela: false,
      acoes: 0,
    });
  });

  it('agrupa as mensagens por credor e por dia', () => {
    const itens = linhaDoTempo({
      ...vazio,
      nomes,
      mensagens: [
        { created_at: '2026-12-07T10:00:00Z', lead_id: 'L1', credor: 'Credor A' },
        { created_at: '2026-12-07T10:05:00Z', lead_id: 'L1', credor: 'Credor A' },
        { created_at: '2026-12-07T10:07:00Z', lead_id: 'L2', credor: 'Credor B' },
        { created_at: '2026-12-06T15:00:00Z', lead_id: 'L1', credor: 'Credor A' },
      ],
    });
    expect(itens.map((i) => [i.texto, i.acoes])).toEqual([
      ['Mandou 1 mensagem no WhatsApp pra Credor B', 1],
      ['Mandou 2 mensagens no WhatsApp pra Credor A', 2],
      ['Mandou 1 mensagem no WhatsApp pra Credor A', 1],
    ]);
  });

  it('passo de operação e parecer apontam pra operação', () => {
    const itens = linhaDoTempo({
      ...vazio,
      nomes,
      passos: [
        {
          etapa: 'cartorio',
          entrou_em: '2026-12-07T10:00:00Z',
          operacao_id: 'O1',
          cedente: 'Cedente X',
        },
      ],
      pareceres: [
        {
          tipo: 'juridico',
          decisao: 'aprovado',
          created_at: '2026-12-07T09:00:00Z',
          operacao_id: 'O1',
          cedente: 'Cedente X',
        },
      ],
    });
    expect(itens.map((i) => [i.texto, i.detalhe, i.href])).toEqual([
      ['Passou a operação de Cedente X pra Cartório', null, '/operacoes/O1'],
      ['Deu parecer jurídico na operação de Cedente X', 'Aprovado', '/operacoes/O1'],
    ]);
  });
});

describe('acoesPorDia', () => {
  it('7 dias terminando hoje, só ações da própria pessoa, no dia de Maceió', () => {
    const dias = acoesPorDia(
      [
        {
          quando: '2026-12-07T18:00:00Z',
          texto: '',
          detalhe: null,
          href: null,
          acoes: 2,
          dela: true,
        },
        // 01:30 UTC do dia 7 ainda é dia 6 em Maceió.
        {
          quando: '2026-12-07T01:30:00Z',
          texto: '',
          detalhe: null,
          href: null,
          acoes: 1,
          dela: true,
        },
        {
          quando: '2026-12-07T18:00:00Z',
          texto: '',
          detalhe: null,
          href: null,
          acoes: 0,
          dela: false,
        },
        {
          quando: '2026-11-20T18:00:00Z',
          texto: '',
          detalhe: null,
          href: null,
          acoes: 5,
          dela: true,
        },
      ],
      HOJE,
    );
    expect(dias.map((d) => d.dia)).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
    ]);
    expect(dias.map((d) => d.acoes)).toEqual([0, 0, 0, 0, 0, 1, 2]);
  });
});

describe('quandoFoi', () => {
  it('hoje, ontem ou a data, sempre na hora de Maceió', () => {
    expect(quandoFoi('2026-12-07T21:15:00Z', HOJE)).toBe('hoje às 18:15');
    expect(quandoFoi('2026-12-06T12:02:00Z', HOJE)).toBe('ontem às 09:02');
    expect(quandoFoi('2026-12-03T17:40:00Z', HOJE)).toBe('03/12 às 14:40');
  });
});
