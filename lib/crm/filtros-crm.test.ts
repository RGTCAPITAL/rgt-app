import { describe, expect, it } from 'vitest';
import {
  aplicarFiltrosCrm,
  cabeNaVisao,
  casaBusca,
  contarVisoes,
  filtrosAtivosCrm,
  lerFiltrosCrm,
  ordenarCrm,
  resumoFechadosDoMes,
  sinaisDe,
  type Agora,
  type LeadFiltravel,
} from './filtros-crm';

// 16/12/2026, 12h em São Paulo.
const AGORA: Agora = { ms: Date.parse('2026-12-16T15:00:00Z'), hoje: '2026-12-16' };

function lead(p: Partial<LeadFiltravel> = {}): LeadFiltravel {
  return {
    id: Math.random().toString(36).slice(2),
    nome: 'Credor de Teste',
    telefone: '82999990000',
    cpf_cnpj: null,
    numero_processo: null,
    origem: 'site',
    status: 'novo',
    created_at: '2026-12-15T12:00:00Z',
    status_desde: '2026-12-15T12:00:00Z',
    dono_id: null,
    ente_devedor: null,
    valor_processo: null,
    valor_proposta_indicativa: null,
    motivo_perda: null,
    motivo_perda_codigo: null,
    distribuido_para: null,
    retornos: [],
    processo: null,
    ultima_saida: null,
    ultima_entrada: null,
    ...p,
  };
}

const semFiltro = lerFiltrosCrm(() => null);

describe('lerFiltrosCrm', () => {
  it('aceita os parâmetros antigos (origem de um valor só) e ignora visão/ordem inválidas', () => {
    const p = new URLSearchParams(
      'origem=site&visao=xpto&ordem=abc&devedor=INSS|Estado de Alagoas',
    );
    const f = lerFiltrosCrm((k) => p.get(k));
    expect(f.origem).toEqual(['site']);
    expect(f.visao).toBe('todos');
    expect(f.ordem).toBe('valor');
    expect(f.devedor).toEqual(['INSS', 'Estado de Alagoas']);
    expect(filtrosAtivosCrm(f)).toEqual(['origem', 'devedor']);
  });
});

describe('visões', () => {
  it('retorno hoje, atrasado, parado, sem primeiro contato e proposta sem resposta', () => {
    const hoje = lead({ retornos: [{ prazo: '2026-12-16', criado_por_id: 'u' }] });
    const atrasado = lead({ retornos: [{ prazo: '2026-12-14', criado_por_id: 'u' }] });
    const parado = lead({ status: 'em_contato', status_desde: '2026-12-05T12:00:00Z' });
    const contatado = lead({ ultima_saida: '2026-12-15T13:00:00Z' });
    const agendado = lead({ distribuido_para: '2026-12-17' });
    const proposta = lead({ status: 'proposta_enviada', status_desde: '2026-12-11T12:00:00Z' });
    const respondeu = lead({
      status: 'proposta_enviada',
      status_desde: '2026-12-11T12:00:00Z',
      ultima_entrada: '2026-12-12T12:00:00Z',
    });

    expect(cabeNaVisao('retorno-hoje', hoje, AGORA)).toBe(true);
    expect(cabeNaVisao('atrasados', atrasado, AGORA)).toBe(true);
    expect(cabeNaVisao('atrasados', hoje, AGORA)).toBe(false);
    expect(cabeNaVisao('parados', parado, AGORA)).toBe(true);
    expect(cabeNaVisao('parados', hoje, AGORA)).toBe(false);
    expect(cabeNaVisao('sem-contato', hoje, AGORA)).toBe(true);
    expect(cabeNaVisao('sem-contato', contatado, AGORA)).toBe(false);
    expect(cabeNaVisao('sem-contato', agendado, AGORA)).toBe(false);
    expect(cabeNaVisao('proposta', proposta, AGORA)).toBe(true);
    expect(cabeNaVisao('proposta', respondeu, AGORA)).toBe(false);

    const c = contarVisoes([hoje, atrasado, parado, proposta], semFiltro, AGORA);
    expect(c.todos).toBe(4);
    expect(c['retorno-hoje']).toBe(1);
    expect(c.atrasados).toBe(1);
  });

  it('retorno agendado por pessoa vence a tarefa de regra', () => {
    const l = lead({
      retornos: [
        { prazo: '2026-12-10', criado_por_id: null },
        { prazo: '2026-12-18', criado_por_id: 'u' },
      ],
    });
    expect(cabeNaVisao('atrasados', l, AGORA)).toBe(false);
    expect(sinaisDe(l, AGORA).retornoDias).toBe(-2);
  });
});

describe('busca', () => {
  it('nome sem acento, CPF e processo por dígitos', () => {
    const l = lead({
      nome: 'José Antônio Brandão',
      cpf_cnpj: '123.456.789-00',
      numero_processo: '0001107-33.2019.8.02.0001',
    });
    expect(casaBusca(l, 'jose brandao')).toBe(true);
    expect(casaBusca(l, '456.789')).toBe(true);
    expect(casaBusca(l, '0001107')).toBe(true);
    expect(casaBusca(l, 'maria')).toBe(false);
  });
});

describe('filtros e ordem', () => {
  it('faixa de valor, devedor curto, processo não identificado e motivo da perda', () => {
    const a = lead({ valor_processo: 150_000, ente_devedor: 'ESTADO DE ALAGOAS' });
    const b = lead({
      valor_proposta_indicativa: 50_000,
      processo: {
        tribunal: 'TJAL',
        tipo_requisicao: 'RPV',
        natureza_credito: null,
        esfera: 'Estadual',
        vencimento_ano: 2027,
      },
    });
    const c = lead({ status: 'perdido', motivo_perda_codigo: 'sem_oficio', motivo_perda: 'x' });
    const f = (q: string) => lerFiltrosCrm((k) => new URLSearchParams(q).get(k));

    expect(aplicarFiltrosCrm([a, b, c], f('faixa=100-300'), AGORA)).toEqual([a]);
    expect(aplicarFiltrosCrm([a, b, c], f('faixa=sem'), AGORA)).toEqual([c]);
    expect(aplicarFiltrosCrm([a, b, c], f('devedor=Estado de Alagoas'), AGORA)).toEqual([a]);
    expect(aplicarFiltrosCrm([a, b, c], f('natureza=sem&tipo=RPV'), AGORA)).toEqual([b]);
    expect(aplicarFiltrosCrm([a, b, c], f('perda=Ofício ainda não saiu'), AGORA)).toEqual([c]);
  });

  it('maior valor primeiro; sem valor no fim, do mais recente pro mais antigo', () => {
    const velho = lead({ created_at: '2026-12-01T00:00:00Z' });
    const novo = lead({ created_at: '2026-12-10T00:00:00Z' });
    const caro = lead({ valor_processo: 900_000.55 });
    const barato = lead({ valor_proposta_indicativa: 10_000 });
    expect(ordenarCrm([velho, barato, novo, caro], 'valor', AGORA)).toEqual([
      caro,
      barato,
      novo,
      velho,
    ]);
  });
});

describe('resumoFechadosDoMes', () => {
  it('conta só o que fechou neste mês e agrupa os motivos', () => {
    const r = resumoFechadosDoMes(
      [
        lead({ status: 'ganho', status_desde: '2026-12-03T12:00:00Z', valor_processo: 1000.1 }),
        lead({ status: 'ganho', status_desde: '2026-11-28T12:00:00Z', valor_processo: 5 }),
        lead({
          status: 'perdido',
          status_desde: '2026-12-02T12:00:00Z',
          motivo_perda: 'Já vendeu',
        }),
        lead({
          status: 'perdido',
          status_desde: '2026-12-09T12:00:00Z',
          motivo_perda: 'Já vendeu',
        }),
      ],
      AGORA,
    );
    expect(r.ganhos).toHaveLength(1);
    expect(r.valorGanhos).toBeCloseTo(1000.1);
    expect(r.motivos).toEqual([['Já vendeu', 2]]);
  });
});
