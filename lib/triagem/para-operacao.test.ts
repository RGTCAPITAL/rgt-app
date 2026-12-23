import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContextoFluxo } from '@/lib/fluxo/passagens';
import { createServiceClient } from '@/lib/supabase/service';
import { analiseDoBanco, podeVerAnalise, recorteDaLeitura } from './para-operacao';
import type { ResultadoTriagem } from './schema';

vi.mock('@/lib/supabase/service', () => ({ createServiceClient: vi.fn() }));

// Número inventado (o repositório é público).
const NUMERO = '0000001-11.2020.4.05.8000';
const DIGITOS = '00000011120204058000';

const ctx: ContextoFluxo = {
  etapa: 'due_diligence_juridica',
  precoAceito: true,
  perfil: 'juridico',
  userId: 'u-adv',
  donoId: 'u-estagiario',
  juridicoId: 'u-adv',
  responsavelId: 'u-adv',
  cedenteCompleto: false,
  certidoesCompletas: false,
  temEscritura: false,
  temComprovantePagamento: false,
};

const resultado = {
  decisao: 'BOM',
  motivo_em_uma_frase: 'Crédito sem sinal de venda.',
  fase: 'Precatório expedido',
  provas: [{ trecho: 'expeça-se o precatório', data: '01/02/2026', confere: true }],
  duvidas: [{ pergunta: 'Foi vendido?', como_resolveu: 'li as petições', resposta: 'Não.' }],
  pendencias: ['Confirmar o valor'],
  gancho_para_ligacao: 'SEGREDO-GANCHO',
  valor_do_credor: 123456,
  credor: 'Maria Souza',
} as unknown as ResultadoTriagem;
const leitura = { decisao: 'BOM' as const, resultado, created_at: '2026-12-20T12:00:00Z' };

describe('podeVerAnalise', () => {
  it('advogado da operação: em qualquer etapa não encerrada, também com ela devolvida', () => {
    for (const etapa of ['aceite', 'due_diligence_juridica', 'due_diligence_fiscal', 'pagamento'])
      expect(podeVerAnalise({ ...ctx, etapa, responsavelId: null })).toBe(true);
    for (const etapa of ['finalizada', 'cancelada'])
      expect(podeVerAnalise({ ...ctx, etapa })).toBe(false);
  });

  it('outro advogado, ou operação sem advogado: não', () => {
    expect(podeVerAnalise({ ...ctx, userId: 'u-outro' })).toBe(false);
    expect(podeVerAnalise({ ...ctx, juridicoId: null })).toBe(false);
  });

  it('admin: só quando pode dar o parecer', () => {
    const admin = { ...ctx, perfil: 'admin' as const, userId: 'u-admin' };
    expect(podeVerAnalise(admin)).toBe(true);
    expect(podeVerAnalise({ ...admin, responsavelId: null })).toBe(false);
    expect(podeVerAnalise({ ...admin, etapa: 'cartorio' })).toBe(false);
  });

  it('gestão que não é o advogado: não; estagiário e broker: nunca', () => {
    expect(podeVerAnalise({ ...ctx, perfil: 'gestao', userId: 'u-gestao' })).toBe(false);
    expect(podeVerAnalise({ ...ctx, perfil: 'comercial' })).toBe(false);
    expect(podeVerAnalise({ ...ctx, perfil: 'broker' })).toBe(false);
  });
});

describe('recorteDaLeitura', () => {
  it('leva só o combinado: nem gancho, nem valor, nem credor', () => {
    const r = recorteDaLeitura(leitura);
    expect(r).toEqual({
      decisao: 'BOM',
      motivo: 'Crédito sem sinal de venda.',
      fase: 'Precatório expedido',
      provas: [{ trecho: 'expeça-se o precatório', data: '01/02/2026', confere: true }],
      duvidas: [{ pergunta: 'Foi vendido?', resposta: 'Não.' }],
      pendencias: ['Confirmar o valor'],
      data: '2026-12-20T12:00:00Z',
    });
  });

  it('leitura antiga sem algum campo não quebra', () => {
    expect(recorteDaLeitura({ ...leitura, resultado: {} })).toMatchObject({
      motivo: '',
      provas: [],
      duvidas: [],
      pendencias: [],
    });
  });
});

describe('analiseDoBanco', () => {
  /** Banco de mentira: responde por tabela e guarda os filtros usados. */
  function banco(resposta: Record<string, { data: unknown; error: { message: string } | null }>) {
    const filtros: [string, string, ...unknown[]][] = [];
    const sb = {
      from: (tabela: string) => {
        const q: Record<string, unknown> = {
          returns: async () => resposta[tabela],
          maybeSingle: async () => resposta[tabela],
        };
        for (const m of ['select', 'in', 'not', 'order', 'limit'])
          q[m] = (...a: unknown[]) => (filtros.push([tabela, m, ...a]), q);
        return q;
      },
    };
    vi.mocked(createServiceClient).mockReturnValue(sb as never);
    return filtros;
  }
  const linhas = { data: [{ id: 'p1' }, { id: 'p2' }], error: null };

  let erro: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.mocked(createServiceClient).mockReset();
    erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => erro.mockRestore());

  it('procura o número com e sem máscara, em todas as linhas, só leituras prontas', async () => {
    const filtros = banco({
      prospeccao_precatorios: linhas,
      processo_triagens: { data: leitura, error: null },
    });
    expect(await analiseDoBanco(ctx, NUMERO)).toEqual(recorteDaLeitura(leitura));
    expect(filtros).toContainEqual([
      'prospeccao_precatorios',
      'in',
      'numero_processo',
      [DIGITOS, NUMERO],
    ]);
    expect(filtros).toContainEqual(['processo_triagens', 'in', 'prospeccao_id', ['p1', 'p2']]);
    expect(filtros).toContainEqual(['processo_triagens', 'not', 'decisao', 'is', null]);
    expect(filtros).toContainEqual([
      'processo_triagens',
      'order',
      'created_at',
      { ascending: false },
    ]);
  });

  it('quem não pode ver: nem abre a chave do servidor', async () => {
    expect(await analiseDoBanco({ ...ctx, userId: 'u-outro' }, NUMERO)).toBeNull();
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it('processo fora do Banco ou ainda sem leitura: null, sem erro', async () => {
    banco({ prospeccao_precatorios: { data: [], error: null } });
    expect(await analiseDoBanco(ctx, NUMERO)).toBeNull();
    banco({ prospeccao_precatorios: linhas, processo_triagens: { data: null, error: null } });
    expect(await analiseDoBanco(ctx, NUMERO)).toBeNull();
    expect(erro).not.toHaveBeenCalled();
  });

  it('falha ao ler: registra e devolve null, sem derrubar a página', async () => {
    banco({ prospeccao_precatorios: { data: null, error: { message: 'caiu' } } });
    expect(await analiseDoBanco(ctx, NUMERO)).toBeNull();
    banco({
      prospeccao_precatorios: linhas,
      processo_triagens: { data: null, error: { message: 'caiu' } },
    });
    expect(await analiseDoBanco(ctx, NUMERO)).toBeNull();
    vi.mocked(createServiceClient).mockImplementation(() => {
      throw new Error('sem chave');
    });
    expect(await analiseDoBanco(ctx, NUMERO)).toBeNull();
    expect(erro).toHaveBeenCalledTimes(3);
  });
});
