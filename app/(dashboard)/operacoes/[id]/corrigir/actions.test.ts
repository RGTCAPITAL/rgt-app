import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Corrigir dados com o banco simulado em memória (nomes e CPFs inventados). */
type Linha = Record<string, unknown>;
const banco = vi.hoisted(() => ({
  perfil: 'gestao',
  tabelas: {} as Record<string, Record<string, unknown>[]>,
  /** Tabela em que o próximo UPDATE falha. */
  quebra: null as string | null,
  /** Roda antes de gravar a operação: outra pessoa clicou no meio. */
  noMeio: null as (() => void) | null,
}));
const buscarDepois = vi.hoisted(() => vi.fn());

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/certidoes/buscar-depois', () => ({ buscarDepois }));
vi.mock('@/lib/auth/roles', () => ({
  exigirPerfil: async (permitidos: string[]) =>
    permitidos.includes(banco.perfil)
      ? { ok: true, userId: 'eu', role: banco.perfil }
      : { ok: false, error: 'Sem permissão para esta ação.' },
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ from: consulta }) }));
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({ from: consulta }) }));

function consulta(tabela: string) {
  const filtros: ((l: Linha) => boolean)[] = [];
  let mudanca: Linha | null = null;
  const rodar = () => {
    if (mudanca && banco.quebra === tabela) return { data: null, error: { message: 'caiu' } };
    if (mudanca && tabela === 'operacoes') banco.noMeio?.();
    const alvo = (banco.tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l)));
    for (const l of mudanca ? alvo : []) {
      const etapa = mudanca?.etapa_atual;
      if (tabela === 'operacoes' && etapa && etapa !== l.etapa_atual) {
        for (const h of banco.tabelas.etapas_operacao) h.saiu_em ??= 'agora';
        banco.tabelas.etapas_operacao.push({ id: 'h2', operacao_id: 'op', etapa, saiu_em: null });
      }
      Object.assign(l, mudanca);
    }
    return { data: alvo.map((l) => ({ ...l })), error: null };
  };
  const um = async () => {
    const r = rodar();
    return { ...r, data: r.data?.[0] ?? null };
  };
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => (c.includes('.') || filtros.push((l) => l[c] === v), q),
    neq: (c: string, v: unknown) => (filtros.push((l) => l[c] !== v), q),
    is: (c: string, v: unknown) => (filtros.push((l) => (l[c] ?? null) === v), q),
    in: (c: string, v: unknown[]) => (filtros.push((l) => v.includes(l[c])), q),
    like: () => q,
    order: () => q,
    limit: () => q,
    returns: () => q,
    update: (m: Linha) => ((mudanca = m), q),
    insert: async (l: Linha | Linha[]) => {
      (banco.tabelas[tabela] ??= []).push(...[l].flat().map((x) => ({ status: 'pendente', ...x })));
      return { error: null };
    },
    single: um,
    maybeSingle: um,
    then: (ok: (v: unknown) => unknown) => Promise.resolve(rodar()).then(ok),
  };
  return q;
}

import { corrigirDados } from './actions';
import type { OperacaoLida } from './ler';
import { formularioDaOperacao, type Formulario } from './regras';

const CPF = '52998224725';
const NOVO_CPF = '11144477735';
const ENTE = '550e8400-e29b-41d4-a716-446655440000';
const ENTE_ESPECIAL = '550e8400-e29b-41d4-a716-446655440001';
const op = () => banco.tabelas.operacoes[0] as unknown as OperacaoLida & Linha;
const historico = () => banco.tabelas.etapas_operacao.map((h) => h.observacao ?? null);
const avisos = () => banco.tabelas.notificacoes;
const valores = { valor_principal: '90.000,00' };

function montar(etapa_atual: string, resto: Linha = {}) {
  banco.tabelas = {
    operacoes: [
      {
        id: 'op',
        numero_processo: '0001234-56.2020.8.02.0001',
        tipo: 'precatorio',
        esfera: 'estadual',
        natureza: 'alimentar',
        especie: 'credito_total',
        tribunal: 'TJAL - Tribunal de Justiça de Alagoas',
        ente_devedor_id: ENTE,
        valor_total: 120_000,
        valor_principal: 100_000,
        valor_juros: 20_000,
        valor_selic: null,
        retencao_honorarios_pct: 0,
        percentual_aquisicao: 100,
        pss_ativo: false,
        pss_pct: null,
        pss_valor: null,
        previdencia_orgao: null,
        rra_ativo: false,
        rra_meses: null,
        data_base: '2024-03-15',
        atualizar_valores_ate: null,
        indice_correcao: 'selic',
        data_autuacao: null,
        data_expedicao_oficio: null,
        loa: 2027,
        cedente_nome: 'Credora Teste',
        cedente_cpf: CPF,
        observacoes: null,
        etapa_atual,
        preco_proposto: 80_000.1,
        preco_proposto_em: 'antes',
        preco_proposto_por: 'dono',
        preco_justificativa: 'ok',
        fator_loa_id: 'f1',
        preco_aceito: ['precificacao', 'aceite'].includes(etapa_atual) ? null : true,
        updated_at: 'v1',
        dono_id: 'dono',
        juridico_id: 'adv',
        juridico: { ativo: true },
        cedente: null,
        ...resto,
      },
    ],
    etapas_operacao: [
      { id: 'h1', operacao_id: 'op', etapa: etapa_atual, saiu_em: null, observacao: 'Já escrito.' },
    ],
    usuarios: [{ id: 'eu', nome: 'Beatriz Teste' }],
    entes_devedores: [
      { id: ENTE, nome: 'Estado de Alagoas', situacao: 'regular' },
      { id: ENTE_ESPECIAL, nome: 'Estado Inventado', situacao: 'regime_especial' },
    ],
    operacao_cedente: [{ operacao_id: 'op', uf: 'AL', pix_chave: '529.982.247-25' }],
    certidao_consultas: [],
    documentos: [],
    tarefas: [],
    notificacoes: [],
  };
}

function corrigir(
  mudar: { s1?: Partial<Formulario['s1']>; s2?: Partial<Formulario['s2']> },
  { motivo = 'trocado no ofício', lidaEm = 'v1' } = {},
) {
  const f = formularioDaOperacao(op());
  return corrigirDados('op', {
    form: { s1: { ...f.s1, ...mudar.s1 }, s2: { ...f.s2, ...mudar.s2 } },
    motivo,
    lidaEm,
  });
}

beforeEach(() => {
  banco.perfil = 'gestao';
  banco.quebra = null;
  banco.noMeio = null;
  buscarDepois.mockClear();
  montar('aceite');
});

describe('quem e quando', () => {
  it.each(['comercial', 'juridico', 'broker'])('%s não corrige', async (perfil) => {
    banco.perfil = perfil;
    expect(await corrigir({ s2: valores })).toMatchObject({ ok: false });
    expect(op().valor_principal).toBe(100_000);
  });

  it.each(['analise_investimento', 'cartorio', 'pagamento', 'finalizada', 'cancelada'])(
    'em %s não corrige',
    async (etapa) => {
      montar(etapa);
      expect(await corrigir({ s2: valores })).toMatchObject({
        ok: false,
        error: expect.stringContaining('Mudar etapa'),
      });
    },
  );

  it('sem motivo, sem mudança ou com campo errado, nada é gravado', async () => {
    const antes = structuredClone(banco.tabelas);
    expect(await corrigir({ s2: valores }, { motivo: '  ' })).toMatchObject({ ok: false });
    expect(await corrigir({})).toEqual({ ok: false, error: 'Nenhum dado mudou.' });
    expect(await corrigir({ s1: { esfera: 'xis' } })).toMatchObject({ ok: false });
    expect(banco.tabelas).toEqual(antes);
  });

  it('a operação mudou depois que a tela abriu, ou no meio do clique: não grava', async () => {
    expect(await corrigir({ s2: valores }, { lidaEm: 'v0' })).toMatchObject({
      ok: false,
      error: expect.stringContaining('Atualize a página'),
    });
    banco.noMeio = () => (op().updated_at = 'v2');
    expect(await corrigir({ s1: { cedente_nome: 'Outra Credora' } })).toMatchObject({
      ok: false,
      error: expect.stringContaining('Atualize a página'),
    });
    expect(op().cedente_nome).toBe('Credora Teste');
    expect(historico()).toEqual(['Já escrito.']);
  });

  it('processo que já tem operação é recusado antes de mexer nas certidões', async () => {
    banco.tabelas.operacoes.push({ id: 'op2', numero_processo: '0009999-56.2020.8.02.0001' });
    banco.tabelas.documentos = [
      { id: 'd', operacao_id: 'op', tipo: 'serasa', nome_original: 's.pdf' },
    ];
    expect(
      await corrigir({
        s1: { numero_processo: '0009999-56.2020.8.02.0001', cedente_cpf: NOVO_CPF },
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining('Já existe') });
    expect(banco.tabelas.documentos[0].tipo).toBe('serasa');
  });
});

describe('o que a correção puxa junto', () => {
  it('nome: grava só o nome, junta o registro ao Histórico e não avisa ninguém', async () => {
    expect(await corrigir({ s1: { cedente_nome: 'outra credora' } })).toEqual({ ok: true });
    expect(op()).toMatchObject({
      cedente_nome: 'Outra Credora',
      etapa_atual: 'aceite',
      preco_proposto: 80_000.1,
    });
    expect(historico()).toHaveLength(1);
    expect(historico()[0]).toMatch(
      /^Já escrito\.\n\nDados corrigidos por Beatriz Teste em .+\nNome do cedente: estava Credora Teste, fica Outra Credora\nMotivo: trocado no ofício$/,
    );
    expect(avisos()).toEqual([]);
  });

  it('valor antes do aceite: o preço some inteiro, volta e avisa o dono', async () => {
    expect(await corrigir({ s2: valores })).toEqual({ ok: true });
    expect(op()).toMatchObject({
      valor_principal: 90_000,
      valor_total: 110_000,
      etapa_atual: 'precificacao',
      preco_proposto: null,
      preco_proposto_em: null,
      preco_proposto_por: null,
      preco_justificativa: null,
      fator_loa_id: null,
      preco_aceito: null,
    });
    expect(historico()[0]).toBe('Já escrito.');
    expect(historico()[1]).toMatch(/Preço apagado: R\$ 80\.000,10\nMotivo/);
    expect(avisos()).toEqual([
      expect.objectContaining({ destinatario: 'dono', titulo: 'Credora Teste: refaça o preço' }),
    ]);
  });

  it('na Precificação o preço some e a etapa fica; quem corrige não avisa a si mesmo', async () => {
    montar('precificacao', { dono_id: 'eu' });
    expect(await corrigir({ s2: valores })).toEqual({ ok: true });
    expect(op()).toMatchObject({ etapa_atual: 'precificacao', preco_proposto: null });
    expect(historico()).toHaveLength(1);
    expect(avisos()).toEqual([]);
  });

  it('na DD Jurídica: o preço aceito fica e o advogado sabe o que mudou', async () => {
    montar('due_diligence_juridica');
    expect(
      await corrigir({ s1: { numero_processo: '0009999-56.2020.8.02.0001' }, s2: valores }),
    ).toEqual({ ok: true });
    expect(op()).toMatchObject({
      etapa_atual: 'due_diligence_juridica',
      preco_proposto: 80_000.1,
      preco_aceito: true,
    });
    expect(historico()[0]).toContain('Preço mantido: R$ 80.000,10, que o credor já tinha aceitado');
    expect(avisos()).toEqual([
      expect.objectContaining({
        destinatario: 'adv',
        descricao:
          'Mudou: Número do processo, Valor principal. Se já enviou os autos, envie de novo.',
      }),
    ]);
  });

  it('número na DD Fiscal: volta ao advogado, e a tarefa não conta os dados', async () => {
    montar('due_diligence_fiscal');
    expect(
      await corrigir({
        s1: { numero_processo: '0009999-56.2020.8.02.0001', cedente_nome: 'Outra Credora' },
      }),
    ).toEqual({ ok: true });
    expect(op()).toMatchObject({
      numero_processo: '0009999-56.2020.8.02.0001',
      etapa_atual: 'due_diligence_juridica',
      responsavel_atual_id: 'adv',
      preco_aceito: true,
    });
    expect(banco.tabelas.tarefas).toEqual([
      expect.objectContaining({
        destinatario_id: 'adv',
        titulo: expect.stringContaining('Outra Credora'),
        descricao: 'Os dados foram corrigidos. Veja no Histórico.',
      }),
    ]);
    expect(avisos()).toEqual([]);
  });
});

describe('CPF', () => {
  const novo = { s1: { cedente_cpf: NOVO_CPF } };
  beforeEach(() => {
    montar('due_diligence_fiscal', {
      cedente: { pix_tipo: 'cpf', pix_chave: '529.982.247-25' },
    });
    banco.tabelas.certidao_consultas = [
      {
        id: 'c1',
        operacao_id: 'op',
        consulta: 'trabalhista',
        uf: 'AL',
        status: 'pronta',
        resultado: 'limpa',
        uid: 'x',
        custo_brl: 0.36,
        documento_ids: ['d1'],
        created_at: '2026-12-20T12:00:00Z',
        concluida_em: '2026-12-20T12:00:00Z',
      },
    ];
    banco.tabelas.documentos = [
      { id: 'd1', operacao_id: 'op', tipo: 'certidao_trabalhista', nome_original: 'cndt.pdf' },
      { id: 'd2', operacao_id: 'op', tipo: 'serasa', nome_original: 'serasa.pdf' },
      { id: 'd3', operacao_id: 'op', tipo: 'rg', nome_original: 'rg.pdf' },
    ];
  });

  it('as certidões do CPF antigo saem, os arquivos ficam guardados e a chave Pix muda', async () => {
    expect(await corrigir(novo)).toEqual({ ok: true });
    expect(op().cedente_cpf).toBe(NOVO_CPF);
    expect(banco.tabelas.certidao_consultas[0]).toMatchObject({
      status: 'falhou',
      resultado: null,
      custo_brl: 0.36,
    });
    expect(banco.tabelas.documentos.map((d) => [d.tipo, d.nome_original])).toEqual([
      ['diversos_cedente', 'CPF antigo - cndt.pdf'],
      ['diversos_cedente', 'CPF antigo - serasa.pdf'],
      ['rg', 'rg.pdf'],
    ]);
    expect(banco.tabelas.operacao_cedente[0].pix_chave).toBe('111.444.777-35');
    expect(historico()[0]).toContain('Chave Pix: estava 529.982.247-25, fica 111.444.777-35');
  });

  it('com conta do banco preenchida, pede para conferir; não apaga', async () => {
    const cedente = { pix_tipo: null, pix_chave: null, conta: '56789-0' };
    op().cedente = cedente;
    expect(await corrigir({ s1: { cedente_nome: 'Outra Credora' } })).toEqual({ ok: true });
    op().updated_at = 'v1';
    expect(await corrigir(novo)).toEqual({
      ok: true,
      aviso: 'Confira a conta do banco em Documentos, etapa 2.',
    });
    // O CPF antigo não fecha a conta dos números: foi erro de digitação, não outra pessoa.
    montar('aceite', { cedente_cpf: '12345678900', cedente });
    expect(await corrigir(novo)).toEqual({ ok: true });
  });

  const tarefa = (status: string) => ({
    id: 't',
    operacao_id: 'op',
    titulo: 'Certidões e Serasa: Credora Teste',
    status,
    concluida_por_id: status === 'concluida' ? 'dono' : null,
  });

  it('o dono sabe que tem que juntar de novo, e a tarefa que já tinha fechado reabre', async () => {
    banco.tabelas.tarefas = [tarefa('concluida')];
    await corrigir(novo);
    expect(banco.tabelas.tarefas).toEqual([
      expect.objectContaining({ id: 't', status: 'pendente', concluida_por_id: null }),
    ]);
    expect(avisos()).toEqual([
      expect.objectContaining({
        destinatario: 'dono',
        titulo: 'Credora Teste: junte as certidões de novo',
      }),
    ]);
  });

  it('fora da DD Fiscal a tarefa não reabre; quem corrige não avisa a si mesmo', async () => {
    op().etapa_atual = 'due_diligence_juridica';
    op().dono_id = 'eu';
    banco.tabelas.tarefas = [tarefa('concluida')];
    await corrigir(novo);
    expect(banco.tabelas.tarefas[0].status).toBe('concluida');
    expect(avisos().map((a) => a.destinatario)).toEqual(['adv']);
  });

  it('sem nenhuma certidão no lugar, ninguém é avisado', async () => {
    banco.tabelas.certidao_consultas = [];
    banco.tabelas.documentos = [];
    expect(await corrigir(novo)).toEqual({ ok: true });
    expect(avisos()).toEqual([]);
  });

  it('clicaram em Puxar certidões no meio, com o CPF antigo: essa também sai', async () => {
    banco.noMeio = () =>
      banco.tabelas.certidao_consultas.push({ id: 'c2', operacao_id: 'op', status: 'reservada' });
    expect(await corrigir(novo)).toEqual({ ok: true });
    expect(banco.tabelas.certidao_consultas.map((c) => c.status)).toEqual(['falhou', 'falhou']);
  });

  it.each([
    ['ente em regime especial', { ente_devedor_id: ENTE_ESPECIAL }, /regime especial/],
    ['esfera municipal', { esfera: 'municipal' }, /municipal/],
    ['processo repetido', { numero_processo: '0009999-56.2020.8.02.0001' }, /Já existe/],
  ])('o banco recusaria (%s): recusa antes de tirar as certidões', async (_qual, s1, frase) => {
    banco.tabelas.operacoes.push({ id: 'op2', numero_processo: '00099995620208020001' });
    expect(await corrigir({ s1: { ...novo.s1, ...s1 } })).toEqual({
      ok: false,
      error: expect.stringMatching(frase),
    });
    expect(banco.tabelas.documentos[0].tipo).toBe('certidao_trabalhista');
    expect(banco.tabelas.certidao_consultas[0].status).toBe('pronta');
  });

  it('a operação mudou depois de as certidões saírem: a mensagem conta', async () => {
    banco.noMeio = () => (op().updated_at = 'v2');
    expect(await corrigir(novo)).toEqual({
      ok: false,
      error: expect.stringMatching(/Atualize a página.+Documentos diversos/),
    });
    expect(op().cedente_cpf).toBe(CPF);
  });

  it('se só os arquivos saíram, a pendência que o órgão respondeu continua valendo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    banco.tabelas.certidao_consultas[0].resultado = 'pendencia';
    banco.quebra = 'certidao_consultas';
    expect(await corrigir(novo)).toMatchObject({ ok: false });
    expect(banco.tabelas.certidao_consultas[0]).toMatchObject({
      status: 'pronta',
      resultado: 'pendencia',
    });
  });

  it('enquanto uma certidão está chegando, espera', async () => {
    Object.assign(banco.tabelas.certidao_consultas[0], { status: 'esperando', resultado: null });
    expect(await corrigir(novo)).toEqual({
      ok: false,
      error: 'Ainda está puxando: Trabalhista. Espere terminar.',
    });
    expect(buscarDepois).toHaveBeenCalledWith('op');
    expect(op().cedente_cpf).toBe(CPF);
  });

  it.each(['certidao_consultas', 'documentos'])(
    'não deu para mexer em %s: o CPF não muda',
    async (tabela) => {
      banco.quebra = tabela;
      vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(await corrigir(novo)).toMatchObject({ ok: false });
      expect(op().cedente_cpf).toBe(CPF);
    },
  );

  it('CPF antigo com os números errados: nada foi puxado nele, os arquivos ficam', async () => {
    op().cedente_cpf = '12345678900';
    op().cedente = null;
    expect(await corrigir(novo)).toEqual({ ok: true });
    expect(banco.tabelas.documentos[1].tipo).toBe('serasa');
    expect(banco.tabelas.certidao_consultas[0].status).toBe('pronta');
  });

  it('o que falha depois de corrigir vira aviso, não erro', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    banco.quebra = 'operacao_cedente';
    expect(await corrigir(novo)).toEqual({ ok: true, aviso: expect.stringMatching(/chave Pix/) });
    montar('aceite');
    banco.quebra = 'etapas_operacao';
    expect(await corrigir({ s1: { cedente_nome: 'Outra Credora' } })).toEqual({
      ok: true,
      aviso: expect.stringMatching(/não ficou registrado/),
    });
    expect(op().cedente_nome).toBe('Outra Credora');
  });
});
