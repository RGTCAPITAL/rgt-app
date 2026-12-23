import { describe, expect, it } from 'vitest';
import { montarPastas, type LinhaPasta } from '@/lib/crm/pastas';
import {
  desdeQuandoEspera,
  fraseEsperando,
  montarEquipe,
  resumirEspera,
  type PessoaAtiva,
} from './medidas';

// Quarta, 23/12/2026, 12h em São Paulo.
const HOJE = '2026-12-23';
const agora = new Date('2026-12-23T15:00:00Z');
const haDias = (n: number) => new Date(agora.getTime() - n * 86400000).toISOString();

const PESSOAS: PessoaAtiva[] = [
  { id: 'adm', nome: 'Admin', slug: 'admin' },
  { id: 'adv', nome: 'Advogada', slug: 'juridico' },
  { id: 'bro', nome: 'Broker', slug: 'broker' },
  { id: 'est1', nome: 'Ana (Comercial)', slug: 'comercial' },
  { id: 'est2', nome: 'Bia (Comercial)', slug: 'comercial' },
  { id: 'ges', nome: 'Gestora', slug: 'gestao' },
];

const credor = (dono_id: string | null, status = 'novo', para: string | null = null) =>
  ({ dono_id, status, distribuido_para: para }) satisfies LinhaPasta;
const varios = (n: number, l: LinhaPasta) => Array.from({ length: n }, () => l);
const trabalho = (credores: number, ultimo: string | null = null) => ({
  credores,
  mensagens: 0,
  etapas: 0,
  ultimo,
});

function equipe(p: {
  pessoas?: PessoaAtiva[];
  credores?: LinhaPasta[];
  noPeriodo?: Record<string, ReturnType<typeof trabalho>>;
  deHoje?: Record<string, ReturnType<typeof trabalho>>;
  meta?: number;
  esperando?: { juridico_id: string | null; desde: string }[];
  hoje?: string;
}) {
  const pessoas = p.pessoas ?? PESSOAS;
  const credores = p.credores ?? [];
  const hoje = p.hoje ?? HOJE;
  const comCredor = new Set(credores.map((c) => c.dono_id));
  return montarEquipe({
    // Como em carregar-pastas.ts: admin só entra nas pastas se tiver credor.
    pastas: montarPastas(
      credores,
      pessoas.filter((x) => x.slug !== 'admin' || comCredor.has(x.id)),
      hoje,
    ),
    pessoas,
    credores,
    noPeriodo: p.noPeriodo ?? {},
    deHoje: p.deHoje ?? {},
    meta: p.meta ?? 16,
    esperando: p.esperando ?? [],
    hoje,
    agora,
  });
}
const linha = (l: ReturnType<typeof equipe>, id: string) => l.find((x) => x.id === id);

describe('montarEquipe', () => {
  it('ordem: estagiário que trabalhou mais, gestão, jurídico, broker, conta desativada', () => {
    const l = equipe({
      credores: [credor('est1'), credor('saiu'), credor(null)],
      noPeriodo: { est2: trabalho(3), bro: trabalho(9), ges: trabalho(12) },
    });
    expect(l.map((x) => x.id)).toEqual(['est2', 'est1', 'ges', 'adv', 'bro', 'saiu']);
  });

  it('estagiário continua com credores trabalhados, meta e situação, no período', () => {
    const l = equipe({
      credores: [credor('est1'), credor('est1', 'em_contato'), credor('est1', 'perdido')],
      noPeriodo: { est1: trabalho(20) },
      deHoje: { est1: trabalho(3, '2026-12-23T14:40:00Z') },
      meta: 80,
    });
    expect(linha(l, 'est1')?.medida).toEqual({
      tipo: 'credores',
      naPasta: 2,
      feitos: 20,
      meta: 80,
      situacao: 'trabalhando',
      ultimoHoje: '11:40',
    });
  });

  it('broker e conta desativada seguem a medida de credores', () => {
    const l = equipe({ credores: [credor('saiu', 'em_contato')], noPeriodo: { bro: trabalho(2) } });
    expect(linha(l, 'bro')?.medida).toMatchObject({ tipo: 'credores', feitos: 2, meta: 16 });
    expect(linha(l, 'saiu')).toMatchObject({
      nome: 'Conta desativada',
      medida: { tipo: 'credores', naPasta: 1, feitos: 0, meta: 16 },
    });
  });

  it('admin não aparece nunca, nem com credor na pasta ou parecer esperando', () => {
    const l = equipe({
      credores: [credor('adm', 'em_contato')],
      noPeriodo: { adm: trabalho(5) },
      esperando: [{ juridico_id: 'adm', desde: haDias(1) }],
    });
    expect(linha(l, 'adm')).toBeUndefined();
  });

  it('gestão: vagas das pastas do próximo dia, só de quem recebe credor', () => {
    const l = equipe({
      credores: [
        ...varios(20, credor('est1', 'novo', '2026-12-24')), // passa de 16: não cobre a da Bia
        ...varios(4, credor('est2', 'novo', '2026-12-24')),
        credor('est2', 'novo', '2026-12-23'), // hoje
        credor('est2', 'novo', '2026-12-28'), // outro dia
        credor('est2', 'em_contato', '2026-12-24'), // já começou
        credor('ges', 'novo', '2026-12-24'), // gestão não recebe
        credor('bro', 'novo', '2026-12-24'),
      ],
      meta: 80, // o período não muda as vagas
    });
    expect(linha(l, 'ges')?.medida).toEqual({
      tipo: 'vagas',
      preenchidas: 20,
      total: 32,
      pasta: 'Pastas de amanhã (24/12)',
    });
  });

  it('gestão na sexta fala da segunda; sem estagiário ativo, zero vagas', () => {
    expect(linha(equipe({ hoje: '2026-12-25' }), 'ges')?.medida).toMatchObject({
      pasta: 'Pastas de segunda (28/12)',
    });
    const semEstagiario = equipe({ pessoas: PESSOAS.filter((p) => p.slug !== 'comercial') });
    expect(linha(semEstagiario, 'ges')?.medida).toMatchObject({ preenchidas: 0, total: 0 });
  });

  it('jurídico: só as dele, com a mais antiga', () => {
    const l = equipe({
      esperando: [
        { juridico_id: 'adv', desde: haDias(1) },
        { juridico_id: 'adv', desde: haDias(3) },
        { juridico_id: 'outro', desde: haDias(30) },
      ],
    });
    expect(linha(l, 'adv')).toMatchObject({
      medida: { tipo: 'parecer', qtd: 2, espera: 'a mais antiga há 3 dias', atrasada: false },
      tambemParecer: null,
    });
    expect(linha(equipe({}), 'adv')?.medida).toEqual({
      tipo: 'parecer',
      qtd: 0,
      espera: null,
      atrasada: false,
    });
  });

  it('gestão que é advogada de uma operação ganha a linha a mais', () => {
    const l = equipe({ esperando: [{ juridico_id: 'ges', desde: haDias(2) }] });
    expect(linha(l, 'ges')).toMatchObject({
      medida: { tipo: 'vagas' },
      tambemParecer: '+ 1 operação esperando parecer',
    });
    expect(linha(l, 'est1')?.tambemParecer).toBeNull();
  });
});

describe('espera do parecer', () => {
  it('chegou hoje, um dia, e vermelho só depois do prazo', () => {
    expect(resumirEspera([haDias(0)], agora).espera).toBe('chegou hoje');
    expect(resumirEspera([haDias(0), haDias(0)], agora).espera).toBe('chegaram hoje');
    expect(resumirEspera([haDias(1)], agora).espera).toBe('há 1 dia');
    expect(resumirEspera([haDias(14)], agora).atrasada).toBe(false);
    expect(resumirEspera([haDias(15)], agora).atrasada).toBe(true);
  });

  it('conta pelo calendário de Brasília, não por blocos de 24 horas', () => {
    // Chegou ontem às 17h; hoje é 9h.
    const manha = new Date('2026-12-23T12:00:00Z');
    expect(resumirEspera(['2026-12-22T20:00:00Z'], manha).espera).toBe('há 1 dia');
    // 22h30 em Brasília já é outro dia em UTC, mas ainda é hoje aqui.
    expect(resumirEspera(['2026-12-23T11:00:00Z'], new Date('2026-12-24T01:30:00Z')).espera).toBe(
      'chegou hoje',
    );
  });

  it('com uma só não fala em "a mais antiga"', () => {
    expect(resumirEspera([haDias(3)], agora).espera).toBe('há 3 dias');
    expect(resumirEspera([haDias(3), haDias(1)], agora).espera).toBe('a mais antiga há 3 dias');
  });

  it('frase', () => {
    expect(fraseEsperando(0)).toBe('Nenhuma operação esperando parecer');
    expect(fraseEsperando(1)).toBe('1 operação esperando parecer');
    expect(fraseEsperando(2)).toBe('2 operações esperando parecer');
  });

  it('conta da última vez que foi mandada para este advogado', () => {
    const op = { id: 'op1', juridico_id: 'adv', updated_at: '2026-12-22T12:00:00Z' };
    const t = (titulo: string, created_at: string, resto = {}) => ({
      operacao_id: 'op1',
      destinatario_id: 'adv',
      titulo,
      created_at,
      ...resto,
    });
    const entrou = '2026-12-10T12:00:00Z';
    expect(desdeQuandoEspera(op, entrou, [])).toBe(entrou);
    expect(desdeQuandoEspera(op, undefined, [])).toBe(op.updated_at);
    expect(
      desdeQuandoEspera(op, entrou, [
        t('Parecer jurídico: Maria Souza', '2026-12-10T12:00:01Z'),
        t('Estagiário respondeu: Maria Souza', '2026-12-18T12:00:00Z'),
        // Não contam: outro assunto, outro advogado, outra operação.
        t('Ligar para o cartório', '2026-12-20T12:00:00Z'),
        t('Parecer jurídico: Maria Souza', '2026-12-21T12:00:00Z', { destinatario_id: 'outro' }),
        t('Parecer jurídico: Maria Souza', '2026-12-21T12:00:00Z', { operacao_id: 'op2' }),
      ]),
    ).toBe('2026-12-18T12:00:00Z');
    // Voltou para a etapa depois da tarefa antiga: vale a entrada nova.
    expect(
      desdeQuandoEspera(op, '2026-12-19T12:00:00Z', [
        t('Parecer jurídico: Maria Souza', '2026-12-10T12:00:01Z'),
      ]),
    ).toBe('2026-12-19T12:00:00Z');
  });
});
