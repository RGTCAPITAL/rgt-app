import { describe, expect, it } from 'vitest';
import { ETAPAS_FLUXO, type Etapa } from '@/lib/workflow';
import { idsAConcluir } from './concluir-tarefas';
import { analistaPadrao, comQuemFica, tarefasQueFecham } from './mudar-etapa';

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

  it('jurídica ainda sem advogado: fica com o dono, que escolhe um', () => {
    expect(comQuemFica('due_diligence_juridica', { ...PESSOAS, juridicoId: null })).toEqual({
      responsavel: null,
      tarefa: null,
    });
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
});

describe('analistaPadrao', () => {
  it('é o Renato; sem ele, o primeiro admin; sem admin, ninguém', () => {
    const outro = { id: '1', nome: 'Ana' };
    expect(analistaPadrao([outro, { id: '2', nome: 'Renato' }])).toBe('2');
    expect(analistaPadrao([{ id: '0', nome: null }, outro])).toBe('0');
    expect(analistaPadrao([])).toBeNull();
  });
});
