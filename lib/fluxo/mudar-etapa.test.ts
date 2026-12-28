import { describe, expect, it } from 'vitest';
import { ETAPAS_FLUXO, type Etapa } from '@/lib/workflow';
import { idsAConcluir } from './concluir-tarefas';
import {
  analistaPadrao,
  comQuemFica,
  etapaAntesDeCancelar,
  tarefasQueFecham,
  tarefasQueVoltam,
} from './mudar-etapa';

const PESSOAS = { juridicoId: 'adv', analistaId: 'admin' };

describe('comQuemFica', () => {
  it('jurídica fica com o advogado e a análise com quem decide, com a tarefa de cada um', () => {
    expect(comQuemFica('due_diligence_juridica', PESSOAS)).toEqual({
      responsavel: 'adv',
      tarefa: 'Parecer jurídico',
    });
    expect(comQuemFica('analise_investimento', PESSOAS)).toEqual({
      responsavel: 'admin',
      tarefa: 'Análise de investimento',
    });
  });

  it('nas outras etapas volta para o dono, sem tarefa', () => {
    const outras: Etapa[] = [...ETAPAS_FLUXO.map((e) => e.value), 'cancelada' as const].filter(
      (e) => e !== 'due_diligence_juridica' && e !== 'analise_investimento',
    );
    expect(outras).toHaveLength(7);
    for (const etapa of outras)
      expect(comQuemFica(etapa, PESSOAS), etapa).toEqual({ responsavel: null, tarefa: null });
  });

  it('jurídica com um pedido do advogado esperando resposta: a vez é do estagiário', () => {
    const pessoas = { ...PESSOAS, pedidoDoJuridico: true };
    expect(comQuemFica('due_diligence_juridica', pessoas).responsavel).toBeNull();
    expect(comQuemFica('analise_investimento', pessoas).responsavel).toBe('admin');
  });

  it('jurídica ainda sem advogado: fica com o dono, que escolhe um', () => {
    expect(comQuemFica('due_diligence_juridica', { ...PESSOAS, juridicoId: null })).toEqual({
      responsavel: null,
      tarefa: null,
    });
  });
});

describe('tarefasQueVoltam', () => {
  const EM = '2026-12-28T12:00:00.000Z';
  const fechada = (titulo: string, mais: object = {}) => ({
    titulo: `${titulo}: Fulano`,
    concluida_em: '2026-12-28T12:00:00.400Z',
    concluida_por_id: 'quem-cancelou',
    ...mais,
  });
  const voltam = (tarefas: ReturnType<typeof fechada>[], temAdvogado = true) =>
    tarefasQueVoltam(tarefas, { em: EM, porId: 'quem-cancelou' }, temAdvogado).map((t) =>
      t.titulo.replace(': Fulano', ''),
    );

  it('as que o cancelamento fechou, não as que alguém já tinha feito', () => {
    expect(
      voltam([
        fechada('Pagar o cedente'),
        fechada('Marcar o cartório', { concluida_em: '2026-12-20T10:00:00.000Z' }),
        fechada('Certidões e Serasa', { concluida_por_id: 'outra-pessoa' }),
        fechada('Ligar para o contador'),
      ]),
    ).toEqual(['Pagar o cedente']);
  });

  it('o relógio do servidor pode estar um pouco atrás do relógio do banco', () => {
    const em = (concluida_em: string) => voltam([fechada('Cartório marcado', { concluida_em })]);
    expect(em('2026-12-28T11:59:58.000Z')).toHaveLength(1);
    expect(em('2026-12-28T11:59:30.000Z')).toHaveLength(0);
    expect(em('2026-12-28T12:05:00.000Z')).toHaveLength(0);
  });

  it('o parecer e a análise nascem de novo; o aviso ao credor não vale mais', () => {
    expect(
      voltam([
        fechada('Parecer jurídico'),
        fechada('Análise de investimento'),
        fechada('Avisar o credor'),
        fechada('Pedir os documentos ao credor'),
      ]),
    ).toEqual(['Pedir os documentos ao credor']);
  });

  it('sem advogado, o pedido e a resposta do jurídico não têm mais dono', () => {
    const t = [fechada('Pedido do jurídico'), fechada('Estagiário respondeu')];
    expect(voltam(t)).toHaveLength(2);
    expect(voltam(t, false)).toEqual([]);
  });
});

describe('tarefasQueFecham', () => {
  const ABERTAS = [
    { id: 'analise', titulo: 'Análise de investimento: Fulano' },
    { id: 'docs', titulo: 'Pedir os documentos ao credor: Fulano' },
    { id: 'mao', titulo: 'Ligar para o cartório' },
  ];
  const fecha = (de: string, para: Etapa) => idsAConcluir(ABERTAS, tarefasQueFecham(de, para));

  it('fecha só as da etapa de onde saiu', () => {
    expect(fecha('analise_investimento', 'due_diligence_fiscal')).toEqual(['analise']);
    expect(fecha('due_diligence_fiscal', 'due_diligence_juridica')).toEqual([]);
    expect(fecha('precificacao', 'aceite')).toEqual([]);
  });

  it('cancelar fecha as do fluxo; finalizar fecha todas', () => {
    expect(fecha('due_diligence_fiscal', 'cancelada')).toEqual(['analise', 'docs']);
    expect(fecha('pagamento', 'finalizada')).toEqual(['analise', 'docs', 'mao']);
  });

  it('reabrir fecha o "Avisar o credor", que não vale mais', () => {
    const abertas = [
      { id: 'avisar', titulo: 'Avisar o credor: Fulano' },
      { id: 'mao', titulo: 'Ligar para o cartório' },
    ];
    expect(idsAConcluir(abertas, tarefasQueFecham('cancelada', 'due_diligence_juridica'))).toEqual([
      'avisar',
    ]);
  });
});

describe('analistaPadrao', () => {
  it('é o Renato; sem ele, o primeiro admin; sem admin, ninguém', () => {
    const outro = { id: '1', nome: 'Ana' };
    expect(analistaPadrao([outro, { id: '2', nome: 'Renato' }])).toBe('2');
    expect(analistaPadrao([{ id: '0', nome: null }, outro])).toBe('0');
    expect(analistaPadrao([])).toBeNull();
  });
});

describe('etapaAntesDeCancelar', () => {
  // Do mais novo para o mais antigo, como a página carrega.
  const hist = (...etapas: string[]) => etapas.map((etapa) => ({ etapa }));

  it('é a última etapa antes do cancelamento, mesmo já tendo sido reaberta antes', () => {
    expect(
      etapaAntesDeCancelar(hist('cancelada', 'due_diligence_juridica', 'aceite', 'precificacao')),
    ).toBe('due_diligence_juridica');
    expect(
      etapaAntesDeCancelar(
        hist('cancelada', 'analise_investimento', 'cancelada', 'cartorio', 'precificacao'),
      ),
    ).toBe('analise_investimento');
  });

  it('não há para onde voltar: operação andando, finalizada ou sem histórico', () => {
    expect(etapaAntesDeCancelar(hist('due_diligence_fiscal', 'cancelada', 'aceite'))).toBeNull();
    expect(etapaAntesDeCancelar(hist('finalizada', 'pagamento'))).toBeNull();
    expect(etapaAntesDeCancelar(hist('cancelada', 'finalizada', 'pagamento'))).toBeNull();
    expect(etapaAntesDeCancelar(hist('cancelada'))).toBeNull();
    expect(etapaAntesDeCancelar([])).toBeNull();
  });
});
