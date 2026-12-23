import { describe, expect, it } from 'vitest';
import {
  diasUteis,
  esperandoParecer,
  inicioDoPeriodo,
  lerPeriodo,
  meiaNoiteSP,
  metaDoPeriodo,
  montarAtencao,
  montarMudancas,
  placarDoPeriodo,
  progresso,
  quandoCurto,
  resumirTrabalho,
  situacaoPessoa,
  type AtividadeLida,
  type OpAberta,
} from './painel-dono';

describe('período', () => {
  it('lê a URL e cai em hoje no que não conhece', () => {
    expect(lerPeriodo('7d')).toBe('7d');
    expect(lerPeriodo(['mes'])).toBe('mes');
    expect(lerPeriodo('ontem')).toBe('hoje');
    expect(lerPeriodo(undefined)).toBe('hoje');
  });

  it('começa no dia certo e termina hoje', () => {
    expect(inicioDoPeriodo('hoje', '2026-12-16')).toBe('2026-12-16');
    expect(inicioDoPeriodo('7d', '2026-12-16')).toBe('2026-12-10');
    expect(inicioDoPeriodo('30d', '2026-12-16')).toBe('2026-11-17');
    expect(inicioDoPeriodo('mes', '2026-12-16')).toBe('2026-12-01');
  });

  it('meia-noite em São Paulo é 03:00 UTC', () => {
    expect(meiaNoiteSP('2026-12-16')).toBe('2026-12-16T03:00:00.000Z');
  });

  it('meta é 16 por dia útil (hoje vale 16 mesmo no fim de semana)', () => {
    // 10/12/2026 é quinta: qui, sex, (sáb, dom), seg, ter, qua = 5 úteis.
    expect(diasUteis('2026-12-10', '2026-12-16')).toBe(5);
    expect(metaDoPeriodo('7d', '2026-12-16')).toBe(80);
    expect(metaDoPeriodo('hoje', '2026-12-19')).toBe(16);
  });
});

describe('resumirTrabalho', () => {
  const mov = (autor: string | null, lead: string, tipo: string, quando: string) => ({
    autor_id: autor,
    lead_id: lead,
    tipo,
    created_at: quando,
  });

  it('conta credores diferentes por pessoa e ignora distribuição e sistema', () => {
    const r = resumirTrabalho(
      [
        mov('a', 'l1', 'abriu', '2026-12-16T13:00:00Z'),
        mov('a', 'l1', 'mensagem', '2026-12-16T13:05:00Z'),
        mov('a', 'l2', 'etapa', '2026-12-16T14:00:00Z'),
        mov('g', 'l3', 'recebeu', '2026-12-16T12:00:00Z'),
        mov(null, 'l4', 'etapa', '2026-12-16T12:00:00Z'),
        // Antes do período: fica de fora.
        mov('b', 'l5', 'abriu', '2026-12-15T12:00:00Z'),
      ],
      '2026-12-16T03:00:00Z',
    );
    expect(r.porPessoa.a).toEqual({
      credores: 2,
      mensagens: 1,
      etapas: 1,
      ultimo: '2026-12-16T14:00:00Z',
    });
    expect(r.porPessoa.g).toBeUndefined();
    expect(r.porPessoa.b).toBeUndefined();
    expect(r.credoresDaEquipe).toBe(2);
  });

  it('situação e barra', () => {
    const agora = new Date('2026-12-16T18:00:00Z');
    expect(situacaoPessoa(null, agora)).toBe('sem-movimento');
    expect(situacaoPessoa('2026-12-16T17:30:00Z', agora)).toBe('trabalhando');
    expect(situacaoPessoa('2026-12-16T15:00:00Z', agora)).toBe('parada');
    expect(progresso(11, 16)).toBe(69);
    expect(progresso(20, 16)).toBe(100);
    expect(progresso(0, 0)).toBe(0);
  });
});

describe('montarAtencao', () => {
  const agora = new Date('2026-12-16T12:00:00Z');
  const op = (
    id: string,
    etapa: string,
    desde: string,
    resto: Partial<OpAberta> = {},
  ): OpAberta => ({
    id,
    numero_processo: '0000000-00.2020.8.02.0001',
    cedente_nome: 'Credor de teste',
    etapa_atual: etapa,
    valor_total: '412380.44',
    desde,
    juridico_id: null,
    responsavel_atual_id: null,
    com: 'Pessoa A',
    comHa: null,
    ...resto,
  });

  it('vazio quando está tudo em dia', () => {
    expect(montarAtencao([], { qtd: 0, valor: 0, maisAntigo: null }, agora)).toEqual([]);
  });

  it('DD > 14 dias e aceite > 7 dias, o mais parado primeiro, sem dono no fim', () => {
    const itens = montarAtencao(
      [
        op('a', 'aceite', '2026-12-07T12:00:00Z'), // 9 dias
        op('b', 'due_diligence_juridica', '2026-11-30T12:00:00Z', {
          juridico_id: 'adv',
          responsavel_atual_id: 'adv',
          com: 'Advogada B',
          comHa: 'há 3 dias',
        }), // 16 dias
        op('c', 'due_diligence_fiscal', '2026-12-10T12:00:00Z'), // 6 dias: no prazo
        op('d', 'precificacao', '2026-10-01T12:00:00Z'), // sem prazo
      ],
      { qtd: 12, valor: 2904117.86, maisAntigo: '2026-12-14T12:00:00Z' },
      agora,
    );
    expect(itens.map((i) => i.chave)).toEqual(['b', 'a', 'sem-dono']);
    expect(itens[0]).toMatchObject({
      titulo: 'DD Jurídica parada há',
      destaque: '16 dias',
      valor: 412380.44,
      acao: { texto: 'Cobrar jurídico', href: '/operacoes/b' },
      grave: true,
    });
    // A etapa parou há 16 dias, mas para ela chegou há 3: os dois números aparecem.
    expect(itens[0].detalhe).toBe(
      'Credor de teste · 0000000-00.2020.8.02.0001 · com Advogada B há 3 dias',
    );
    expect(itens[1]).toMatchObject({
      titulo: 'Aceite sem resposta há',
      acao: { texto: 'Pedir retorno', href: '/operacoes/a' },
      grave: false,
    });
    expect(itens[2]).toMatchObject({
      titulo: '12 credores sem dono',
      destaque: 'há 2 dias',
      acao: { texto: 'Distribuir', href: '/crm?dono=sem-dono' },
    });
    expect(itens[2].detalhe).toMatch(/R\$\s2\.904\.117,86/);
  });

  it('cobra quem está com a operação agora', () => {
    const texto = (etapa: string, resto: Partial<OpAberta>) =>
      montarAtencao(
        [op('x', etapa, '2026-11-01T12:00:00Z', resto)],
        { qtd: 0, valor: 0, maisAntigo: null },
        agora,
      )[0].acao.texto;
    const adv = { juridico_id: 'adv' };
    expect(texto('due_diligence_juridica', { ...adv, responsavel_atual_id: 'adv' })).toBe(
      'Cobrar jurídico',
    );
    // Devolvida: o banco deixa o responsável vazio (= o dono).
    expect(texto('due_diligence_juridica', adv)).toBe('Cobrar estagiário');
    expect(texto('due_diligence_juridica', {})).toBe('Escolher advogado');
    // Na DD Fiscal o advogado já terminou: quem junta as certidões é o estagiário.
    expect(texto('due_diligence_fiscal', adv)).toBe('Cobrar estagiário');
  });
});

describe('esperandoParecer', () => {
  const op = (etapa_atual: string, juridico_id: string | null, responsavel: string | null) =>
    esperandoParecer({ etapa_atual, juridico_id, responsavel_atual_id: responsavel });

  it('só na DD Jurídica e com o advogado', () => {
    expect(op('due_diligence_juridica', 'adv', 'adv')).toBe(true);
    expect(op('due_diligence_juridica', 'adv', null)).toBe(false);
    expect(op('due_diligence_juridica', null, null)).toBe(false);
    expect(op('due_diligence_fiscal', 'adv', 'adv')).toBe(false);
  });
});

describe('o que mudou', () => {
  const at = (p: Partial<AtividadeLida>): AtividadeLida => ({
    tipo: 'etapa',
    de: null,
    para: null,
    detalhe: null,
    created_at: '2026-12-16T15:00:00Z',
    autor: { nome: 'Pessoa A (Estagiária)' },
    lead: { nome: 'Credor X', valor_proposta_indicativa: '97640.12' },
    ...p,
  });

  it('placar soma ganhos, propostas e pagas', () => {
    const placar = placarDoPeriodo(
      [at({ para: 'proposta_enviada' }), at({ para: 'ganho' }), at({ para: 'em_contato' })],
      [
        {
          etapa: 'finalizada',
          entrou_em: '2026-12-16T14:05:00Z',
          autorizado_por: null,
          operacao: { cedente_nome: 'Credor Y', valor_total: 154877.03 },
        },
      ],
    );
    expect(placar.propostas).toEqual({ qtd: 1, valor: 97640.12 });
    expect(placar.ganhos).toEqual({ qtd: 1, valor: 97640.12 });
    expect(placar.pagas).toEqual({ qtd: 1, valor: 154877.03 });
  });

  it('linha do tempo junta credores, distribuição, operações e robô, mais novo primeiro', () => {
    const eventos = montarMudancas(
      [
        at({ para: 'proposta_enviada', created_at: '2026-12-16T18:52:00Z' }),
        at({ tipo: 'abriu', created_at: '2026-12-16T19:00:00Z' }),
        at({ tipo: 'recebeu', detalhe: 'distribuido', created_at: '2026-12-16T10:00:00Z' }),
        at({ tipo: 'recebeu', detalhe: 'distribuido', created_at: '2026-12-16T10:01:00Z' }),
      ],
      [
        {
          etapa: 'finalizada',
          entrou_em: '2026-12-16T14:05:00Z',
          autorizado_por: null,
          operacao: { cedente_nome: 'Credor Y', valor_total: 154877.03 },
        },
      ],
      [
        { terminado_em: '2026-12-16T09:12:00Z', novos: 30 },
        { terminado_em: '2026-12-16T09:10:00Z', novos: 8 },
      ],
    );
    expect(eventos.map((e) => `${e.quem} ${e.texto}`)).toEqual([
      'Pessoa enviou proposta a Credor X',
      'Pagamento concluído a Credor Y',
      'Pessoa distribuiu 2 credores pras pastas',
      'Robô do Diário trouxe 38 processos novos',
    ]);
    expect(eventos[1].tom).toBe('pago');
  });

  it('quando curto', () => {
    expect(quandoCurto('2026-12-16T14:05:00Z', '2026-12-16')).toBe('hoje, 11:05');
    expect(quandoCurto('2026-12-15T21:10:00Z', '2026-12-16')).toBe('ontem, 18:10');
    expect(quandoCurto('2026-12-12T12:00:00Z', '2026-12-16')).toBe('12/12, 09:00');
  });
});
