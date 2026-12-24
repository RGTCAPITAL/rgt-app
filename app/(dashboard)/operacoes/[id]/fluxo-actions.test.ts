import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * "Enviar para análise" e "Enviar para pagamento": o servidor confere as
 * certidões de novo, porque a tela pode estar velha e o parceiro externo nem vê
 * as respostas dos órgãos. Banco simulado, dados inventados.
 */

type Reg = Record<string, unknown>;

const mundo = vi.hoisted(() => ({
  perfil: 'comercial',
  etapa: 'due_diligence_fiscal',
  documentos: [] as Record<string, unknown>[],
  consultas: [] as Record<string, unknown>[],
  /** Erro ao ler as certidões: no login da pessoa e no servidor. */
  erroCertidoes: null as { code: string; message: string } | null,
  gravados: [] as Record<string, unknown>[],
  /** O que ficou para depois da resposta (procurar as certidões que faltam). */
  depois: [] as (() => unknown)[],
}));
vi.mock('next/server', () => ({ after: (t: () => unknown) => void mundo.depois.push(t) }));

/** `servidor`: lê tudo. Sem ele vale a RLS, que esconde as consultas do broker. */
const cliente = vi.hoisted(() => (servidor: boolean) => ({
  auth: { getUser: async () => ({ data: { user: { id: 'eu' } } }) },
  from: (tabela: string) => {
    let id: unknown;
    const respostas: Record<string, () => { data: unknown; error?: unknown }> = {
      operacoes: () => ({
        data: {
          id: 'op-1',
          cedente_nome: 'Credora Teste',
          etapa_atual: mundo.etapa,
          dono_id: 'eu',
          juridico_id: null,
          tipo: 'precatorio',
          cedente_estado_civil: 'solteiro',
          cedente_data_nascimento: '1970-01-31',
          cartorio_em: null,
        },
      }),
      usuarios: () => ({
        data: {
          nome: 'Alguém',
          ativo: true,
          perfil: { slug: id === 'eu' ? mundo.perfil : 'admin' },
        },
      }),
      operacao_cedente: () => ({ data: { uf: 'AL' } }),
      documentos: () => ({ data: mundo.documentos }),
      certidao_consultas: () =>
        mundo.erroCertidoes
          ? { data: null, error: mundo.erroCertidoes }
          : { data: servidor || mundo.perfil !== 'broker' ? mundo.consultas : [] },
      tarefas: () => ({ data: [] }),
    };
    const ler = () => ({ error: null, ...(respostas[tabela]?.() ?? { data: null }) });
    const q = {
      select: () => q,
      eq: (_c: string, v: unknown) => {
        id = v;
        return q;
      },
      in: () => q,
      order: () => q,
      limit: () => q,
      returns: () => q,
      single: async () => ler(),
      maybeSingle: async () => ler(),
      insert: async (linha: Reg | Reg[]) => {
        mundo.gravados.push(...[linha].flat().map((l) => ({ tabela, ...l })));
        return { error: null };
      },
      then: (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) =>
        Promise.resolve().then(ler).then(ok, falha),
    };
    return q;
  },
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => cliente(false) }));
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => cliente(true) }));
vi.mock('@/lib/fluxo/gravar', () => ({
  atualizarOperacaoComo: vi.fn(async () => ({ ok: true })),
}));

import { itensDoBloco } from '@/lib/documentos/blocos';
import { atualizarOperacaoComo } from '@/lib/fluxo/gravar';
import { enviarParaAnalise, enviarParaPagamento } from './fluxo-actions';

/** O órgão respondeu a trabalhista. O PDF já estava em Documentos. */
function trabalhista(campos: Reg) {
  mundo.consultas = [
    {
      id: 'consulta-1',
      consulta: 'trabalhista',
      uf: 'AL',
      status: 'pronta',
      resultado: 'limpa',
      resumo: 'Nada consta.',
      detalhes: [],
      valida_ate: '2999-12-31',
      erro: null,
      documento_ids: ['doc-certidao_trabalhista'],
      created_at: '2026-12-20T11:59:00Z',
      concluida_em: '2026-12-20T12:01:00Z',
      criado_por: 'eu',
      ...campos,
    },
  ];
}
const PENDENCIA = { resultado: 'pendencia', resumo: 'Consta 1 processo contra o credor.' };
const CONFERIR = { resultado: 'conferir', resumo: 'A resposta do órgão não ficou clara.' };
const VENCIDA = { valida_ate: '2020-01-01' };
const PUXANDO = { status: 'esperando', resultado: null, resumo: null, concluida_em: null };

const semRestricao = (texto = '') => enviarParaAnalise('op-1', false, texto, 'analista');
const comRestricao = (texto: string) => enviarParaAnalise('op-1', true, texto, 'analista');

/** Recusou com esta frase, sem parecer, sem tarefa e sem mudar a etapa. */
async function recusa(r: Promise<unknown>, frase: RegExp) {
  expect(await r).toEqual({ ok: false, error: expect.stringMatching(frase) });
  expect(mundo.gravados).toEqual([]);
  expect(atualizarOperacaoComo).not.toHaveBeenCalled();
}

/** Foi para a análise com este parecer fiscal. */
async function vai(r: Promise<unknown>, decisao: 'aprovado' | 'reprovado', texto: string) {
  expect(await r).toEqual({ ok: true });
  expect(mundo.gravados[0]).toMatchObject({ tabela: 'pareceres', tipo: 'fiscal', decisao, texto });
  expect(vi.mocked(atualizarOperacaoComo).mock.calls).toEqual([
    ['op-1', 'eu', { etapa_atual: 'analise_investimento', responsavel_atual_id: 'analista' }],
  ]);
}

beforeEach(() => {
  const ctx = {
    tipoAtivo: 'precatorio',
    estadoCivil: 'solteiro',
    dataNascimento: '1970-01-31',
    hojeIso: '2026-12-24',
  };
  Object.assign(mundo, {
    perfil: 'comercial',
    etapa: 'due_diligence_fiscal',
    documentos: [...itensDoBloco('cedente', ctx), ...itensDoBloco('certidoes', ctx)].map(
      ({ tipo }) => ({ id: `doc-${tipo}`, tipo, uploaded_at: '2026-12-20T12:00:00Z' }),
    ),
    consultas: [],
    depois: [],
    erroCertidoes: null,
    gravados: [],
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('enviarParaAnalise: a trava das certidões no servidor', () => {
  it('tudo limpo: vai "Sem restrição"', async () => {
    trabalhista({});
    await vai(semRestricao(), 'aprovado', 'Sem restrição.');
  });

  it('com pendência não vai "Sem restrição", nem com texto', async () => {
    trabalhista(PENDENCIA);
    await recusa(semRestricao('Olhei e está tudo certo'), /Tem pendência em Trabalhista/);
  });

  it('com pendência vai "Com restrição"', async () => {
    trabalhista(PENDENCIA);
    await vai(comRestricao('Tem 1 processo'), 'reprovado', 'Com restrição: Tem 1 processo');
  });

  it('o órgão não deu papel: vai "Com restrição" sem anexar nada no lugar', async () => {
    trabalhista({ ...PENDENCIA, documento_ids: [] });
    mundo.documentos = mundo.documentos.filter((d) => d.tipo !== 'certidao_trabalhista');
    await vai(comRestricao('Não emitiram'), 'reprovado', 'Com restrição: Não emitiram');
  });

  it.each([
    ['para conferir', CONFERIR, /Escreva o que você conferiu em Trabalhista/],
    ['vencida', VENCIDA, /Venceu: Trabalhista/],
  ])('%s: pede a explicação e, com ela, vai', async (_nome, campos, frase) => {
    trabalhista(campos);
    await recusa(semRestricao(), frase);
    await vai(semRestricao('Li o PDF'), 'aprovado', 'Sem restrição: Li o PDF');
  });

  it('ainda puxando: espera, mesmo "Com restrição"', async () => {
    trabalhista(PUXANDO);
    await recusa(comRestricao('Tem 1 processo'), /Ainda está puxando: Trabalhista/);
  });

  it('não conseguiu ler as certidões: não vai', async () => {
    mundo.erroCertidoes = { code: 'XX000', message: 'o banco piscou' };
    await recusa(semRestricao(), /Não deu para conferir as certidões/);
  });

  it('banco ainda sem a tabela: vai como antes', async () => {
    mundo.erroCertidoes = { code: 'PGRST205', message: 'Could not find the table' };
    await vai(semRestricao(), 'aprovado', 'Sem restrição.');
  });
});

describe('enviarParaAnalise: o parceiro externo', () => {
  beforeEach(() => {
    mundo.perfil = 'broker';
  });

  it.each([
    ['pendência', PENDENCIA],
    ['para conferir', CONFERIR],
    ['vencida', VENCIDA],
    ['ainda puxando', PUXANDO],
  ])('%s: não vai, e a frase não conta o que o órgão respondeu', async (_nome, campos) => {
    trabalhista(campos);
    await recusa(semRestricao(), /^A gestão precisa conferir as certidões antes de enviar\.$/);
  });

  it.each([
    ['para conferir', CONFERIR],
    ['vencida', VENCIDA],
  ])('%s: o que ele escreve não libera, porque ele não viu a resposta', async (_nome, campos) => {
    trabalhista(campos);
    await recusa(semRestricao('Está tudo certo'), /^A gestão precisa conferir as certidões/);
  });

  it('tudo limpo: vai normalmente, com a observação dele', async () => {
    trabalhista({});
    await vai(semRestricao('Serasa ok'), 'aprovado', 'Sem restrição: Serasa ok');
  });
});

describe('enviarParaPagamento: espera a certidão que está chegando', () => {
  beforeEach(() => {
    mundo.etapa = 'cartorio';
    mundo.documentos.push({ id: 'escritura', tipo: 'escritura_cessao', uploaded_at: '' });
  });

  /** Passou para o pagamento, com a tarefa de pagar para a gestão. */
  async function vaiPagar() {
    expect(await enviarParaPagamento('op-1')).toEqual({ ok: true });
    expect(mundo.gravados).toEqual([
      expect.objectContaining({ tabela: 'tarefas', destinatario_perfil: 'gestao' }),
    ]);
    expect(vi.mocked(atualizarOperacaoComo).mock.calls).toEqual([
      ['op-1', 'eu', { etapa_atual: 'pagamento', responsavel_atual_id: null }],
    ]);
  }

  it.each(['reservada', 'esperando', 'guardando'])('%s: não vai', async (status) => {
    trabalhista({ ...PUXANDO, status });
    await recusa(enviarParaPagamento('op-1'), /^Ainda está puxando: Trabalhista\. Espere/);
    // O clique também faz a busca parada andar.
    expect(mundo.depois).toHaveLength(1);
  });

  it('para o parceiro externo, a frase não conta qual certidão é', async () => {
    mundo.perfil = 'broker';
    trabalhista(PUXANDO);
    await recusa(
      enviarParaPagamento('op-1'),
      /^Ainda tem documento chegando\. Tente de novo em alguns minutos\.$/,
    );
  });

  it('não conseguiu ler as certidões: não vai', async () => {
    mundo.erroCertidoes = { code: 'XX000', message: 'o banco piscou' };
    await recusa(enviarParaPagamento('op-1'), /Não deu para conferir as certidões/);
  });

  // A trava é só da espera: a pendência já apareceu na tela e no sino de quem aprovou.
  it.each([
    ['tudo limpo', {}],
    ['a pendência já chegou', PENDENCIA],
    ['a última tentativa falhou', { status: 'falhou', resultado: null, erro: 'Não veio.' }],
  ])('%s: vai', async (_nome, campos) => {
    trabalhista(campos);
    await vaiPagar();
  });

  it('banco ainda sem a tabela: vai como antes', async () => {
    mundo.erroCertidoes = { code: 'PGRST205', message: 'Could not find the table' };
    await vaiPagar();
  });
});
