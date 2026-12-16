import { describe, expect, it } from 'vitest';
import {
  aplicarFiltrosOp,
  contarVisoes,
  docsPendentes,
  esperando,
  lerFiltrosOperacoes,
  montarFunil,
  montarGruposOp,
  noPeriodo,
  ordenarOp,
  sinalPrazo,
  type Agora,
  type OperacaoFiltravel,
} from './filtros-operacoes';

const HOJE = '2026-12-16';
const agora: Agora = { ms: Date.parse(`${HOJE}T15:00:00Z`), hoje: HOJE, userId: 'eu' };
const diasAtras = (n: number) => new Date(agora.ms - n * 86400000).toISOString();
const completo = { enviados: 6, total: 6, completo: true };
const faltando = { enviados: 2, total: 6, completo: false };

function op(p: Partial<OperacaoFiltravel> = {}): OperacaoFiltravel {
  return {
    id: Math.random().toString(36).slice(2),
    numero_processo: '0001234-56.2024.8.02.0001',
    cedente_nome: 'CREDOR FICTICIO DE TESTE',
    cpf: '00000000191',
    tribunal: 'TJAL - Tribunal de Justiça de Alagoas',
    esfera: 'estadual',
    tipo: 'precatorio',
    natureza: 'alimentar',
    valor_total: 150_000.55,
    preco_proposto: null,
    preco_aceito: null,
    loa: 2027,
    etapa_atual: 'due_diligence_juridica',
    created_at: diasAtras(20),
    dono_id: 'estagiaria',
    juridico_id: 'advogado',
    com_quem_id: 'advogado',
    entrou_na_etapa: diasAtras(1),
    aceita_em: diasAtras(1),
    paga_em: null,
    devedor: 'ESTADO DE ALAGOAS',
    docs_cedente: completo,
    docs_certidoes: completo,
    ...p,
  };
}

const ler = (q: Record<string, string>) => lerFiltrosOperacoes((k) => q[k]);

describe('lerFiltrosOperacoes', () => {
  it('sem nada: visão Em andamento, ordem por dias na etapa', () => {
    const f = ler({});
    expect(f.visao).toBe('andamento');
    expect(f.ordem).toBe('dias');
    expect(f.page).toBe(1);
  });

  it('link antigo do Dashboard (?etapa=) mostra a etapa inteira, até finalizada', () => {
    const f = ler({ etapa: 'finalizada' });
    expect(f.visao).toBe('todas');
    const paga = op({ etapa_atual: 'finalizada' });
    expect(aplicarFiltrosOp([paga, op()], f, agora)).toEqual([paga]);
  });

  it('aceita os parâmetros antigos de um valor e os novos de vários', () => {
    const f = ler({ esfera: 'federal,estadual', tipo: 'rpv', devedor: 'INSS|Estado de Alagoas' });
    expect(f.esfera).toEqual(['federal', 'estadual']);
    expect(f.tipo).toEqual(['rpv']);
    expect(f.devedor).toEqual(['INSS', 'Estado de Alagoas']);
  });
});

describe('prazo da etapa', () => {
  it('DD Jurídica tem 5 dias: 1 no prazo, 4 vence, 6 estourado', () => {
    expect(sinalPrazo(op({ entrou_na_etapa: diasAtras(1) }), agora)).toBe('no-prazo');
    expect(sinalPrazo(op({ entrou_na_etapa: diasAtras(4) }), agora)).toBe('vence');
    expect(sinalPrazo(op({ entrou_na_etapa: diasAtras(6) }), agora)).toBe('estourado');
  });

  it('finalizada não tem prazo', () => {
    expect(sinalPrazo(op({ etapa_atual: 'finalizada' }), agora)).toBeNull();
  });
});

describe('sinais', () => {
  it('proposta feita e sem aceite: esperando o credor', () => {
    expect(esperando(op({ etapa_atual: 'aceite', preco_proposto: 90_000.1 }))).toBe('credor');
    expect(esperando(op())).toBe('equipe');
  });

  it('documentos: cedente cobrado da DD Jurídica em diante, certidões da DD Fiscal', () => {
    expect(docsPendentes(op({ etapa_atual: 'aceite', docs_cedente: faltando }))).toEqual([]);
    expect(docsPendentes(op({ docs_cedente: faltando, docs_certidoes: faltando }))).toEqual([
      'cedente',
    ]);
    expect(
      docsPendentes(op({ etapa_atual: 'due_diligence_fiscal', docs_certidoes: faltando })),
    ).toEqual(['certidoes']);
  });
});

describe('visões e filtros', () => {
  const minha = op({ com_quem_id: 'eu' });
  const parada = op({ entrou_na_etapa: diasAtras(9) });
  const paga = op({ etapa_atual: 'finalizada' });
  const cancelada = op({ etapa_atual: 'cancelada' });
  const todas = [minha, parada, paga, cancelada];

  it('conta cada visão', () => {
    const c = contarVisoes(todas, ler({}), agora);
    expect(c).toMatchObject({
      andamento: 2,
      voce: 1,
      paradas: 1,
      finalizadas: 1,
      encerradas: 1,
      todas: 4,
    });
  });

  it('busca por nome sem acento e por CPF', () => {
    const f = ler({ visao: 'todas', q: 'ficticio' });
    expect(aplicarFiltrosOp(todas, f, agora)).toHaveLength(4);
    expect(
      aplicarFiltrosOp([op({ cpf: '11122233344' })], ler({ q: '111.222' }), agora),
    ).toHaveLength(1);
  });

  it('com quem está e faixa de valor', () => {
    expect(aplicarFiltrosOp(todas, ler({ com: 'eu' }), agora)).toEqual([minha]);
    const grande = op({ valor_total: 1_500_000.01 });
    expect(aplicarFiltrosOp([grande, minha], ler({ faixa: 'acima1000' }), agora)).toEqual([grande]);
  });

  it('período: aceita este mês', () => {
    expect(noPeriodo(diasAtras(1), 'mes', agora)).toBe(true);
    expect(noPeriodo(diasAtras(40), 'mes', agora)).toBe(false);
    expect(noPeriodo(null, 'mes', agora)).toBe(false);
  });

  it('ordena por etapa e, dentro dela, por dias na etapa', () => {
    const preco = op({ etapa_atual: 'precificacao', entrou_na_etapa: diasAtras(1) });
    const r = ordenarOp([minha, parada, preco], 'dias', agora);
    expect(r).toEqual([preco, parada, minha]);
  });

  it('funil soma valor com centavos e conta paradas', () => {
    const f = montarFunil([minha, parada], agora).find((e) => e.etapa === 'due_diligence_juridica');
    expect(f).toMatchObject({ qtd: 2, paradas: 1, valor: 300_001.1 });
  });

  it('opções do + Filtro contam sem o próprio campo', () => {
    const grupos = montarGruposOp({
      ops: todas,
      filtros: ler({ tipo: 'rpv' }),
      agora,
      pessoas: [{ id: 'eu', nome: 'Pessoa Teste' }],
      tipos: [
        { value: 'precatorio', label: 'Precatório' },
        { value: 'rpv', label: 'RPV' },
      ],
      esferas: [{ value: 'estadual', label: 'Estadual' }],
      rotuloNatureza: (v) => v,
    });
    const tipo = grupos.flatMap((g) => g.campos).find((c) => c.chave === 'tipo')!;
    expect(tipo.opcoes.find((o) => o.valor === 'precatorio')?.qtd).toBe(2);
  });
});
