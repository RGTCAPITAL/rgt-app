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

import { semConferencia, type Conferencia } from '@/lib/certidoes/conferencia';
import { itensDoBloco } from '@/lib/documentos/blocos';
import { atualizarOperacaoComo } from '@/lib/fluxo/gravar';
import { decidirCompra, enviarParaAnalise, enviarParaPagamento } from './fluxo-actions';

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

/** Respondeu a pergunta com todos os arquivos na tela ("nada consta", se não disser onde). */
const conferi = (...comProblema: string[]): Conferencia => ({
  arquivos: mundo.documentos.map((d) => String(d.id)),
  comProblema,
});
const semRestricao = (texto = '', resposta: Conferencia | null = conferi()) =>
  enviarParaAnalise('op-1', false, texto, 'analista', resposta);
const comRestricao = (texto: string, resposta: Conferencia | null = conferi()) =>
  enviarParaAnalise('op-1', true, texto, 'analista', resposta);

/** Recusou com esta frase, sem parecer, sem tarefa e sem mudar a etapa. */
async function recusa(r: Promise<unknown>, frase: RegExp) {
  expect(await r).toEqual({ ok: false, error: expect.stringMatching(frase) });
  expect(mundo.gravados).toEqual([]);
  expect(atualizarOperacaoComo).not.toHaveBeenCalled();
}

/** Foi para a análise com este parecer fiscal. */
async function vai(r: Promise<unknown>, decisao: 'aprovado' | 'reprovado', texto: string) {
  expect(await r).toEqual({ ok: true });
  const [parecer] = mundo.gravados;
  expect(parecer).toMatchObject({ tabela: 'pareceres', tipo: 'fiscal', decisao });
  // A linha da conferência é conferida nos testes dela.
  expect(semConferencia(String(parecer.texto))).toBe(texto);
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

describe('enviarParaAnalise: os arquivos que a plataforma não lê', () => {
  const DO_ORGAO =
    'Cível federal, Criminal federal, Trabalhista, Impostos federais, Impostos do estado, Cível do TJ, Execução fiscal do TJ, Criminal do TJ';
  const gravado = (tabela: string) => mundo.gravados.find((g) => g.tabela === tabela);

  it('ninguém respondeu: não vai, nem "Com restrição"', async () => {
    await recusa(semRestricao('', null), /responda onde apareceu dívida ou processo/);
    await recusa(comRestricao('Tem dívida', null), /responda onde apareceu dívida ou processo/);
  });

  it('nada consta: vai, e a resposta fica no parecer', async () => {
    await vai(semRestricao(), 'aprovado', 'Sem restrição.');
    expect(gravado('pareceres')?.texto).toBe(
      `Sem restrição.\nConferência dos arquivos: nada consta em ${DO_ORGAO}, Serasa e Documentos diversos.`,
    );
  });

  it('dívida no Serasa não vai "Sem restrição", nem sem contar o que é', async () => {
    await recusa(semRestricao('É pouca coisa', conferi('serasa')), /processo em Serasa\. Marque/);
    await recusa(comRestricao(' ', conferi('serasa')), /Descreva a restrição/);
  });

  it('dívida no Serasa vai "Com restrição", para o Renato decidir', async () => {
    await vai(
      comRestricao('Deve no banco', conferi('serasa')),
      'reprovado',
      'Com restrição: Deve no banco',
    );
    expect(gravado('pareceres')?.texto).toBe(
      `Com restrição: Deve no banco\nConferência dos arquivos: apareceu dívida ou processo em Serasa; nada consta em ${DO_ORGAO} e Documentos diversos.`,
    );
    // A tarefa aparece para o dono, que pode ser o parceiro externo.
    expect(gravado('tarefas')?.descricao).toBe('DD fiscal concluída. Com restrição: Deve no banco');
  });

  it('chegou arquivo com a tela aberta: responde de novo', async () => {
    const resposta = conferi();
    mundo.documentos.push({ id: 'serasa-2', tipo: 'serasa', uploaded_at: '2026-12-21T12:00:00Z' });
    await recusa(semRestricao('', resposta), /Os arquivos mudaram/);
  });

  it('a que o órgão respondeu não entra na pergunta', async () => {
    trabalhista({});
    await vai(semRestricao(), 'aprovado', 'Sem restrição.');
    expect(gravado('pareceres')?.texto).not.toMatch(/Trabalhista/);
  });

  it('nada consta no órgão, e depois anexaram outra à mão: entra na pergunta', async () => {
    trabalhista({});
    const antes = conferi();
    mundo.documentos.push({
      id: 'trabalhista-2',
      tipo: 'certidao_trabalhista',
      uploaded_at: '2026-12-21T12:00:00Z',
    });
    await recusa(semRestricao('', antes), /Os arquivos mudaram/);
    await recusa(semRestricao('', conferi('trabalhista')), /processo em Trabalhista\. Marque/);
  });

  it('"Não aprovar" só com a conferência: a tarefa não fica sem motivo', async () => {
    Object.assign(mundo, { perfil: 'admin', etapa: 'analise_investimento' });
    const soIsso = 'Conferência dos arquivos: apareceu dívida em Serasa';
    expect(await decidirCompra('op-1', 'reprovado', soIsso, null)).toEqual({ ok: true });
    expect(gravado('tarefas')?.descricao).toMatch(/Motivo: pergunte a quem decidiu\.$/);
  });

  it('a linha escrita à mão no texto não vale como resposta', async () => {
    const fingida = 'Conferência dos arquivos: nada consta em Serasa.';
    await recusa(semRestricao(fingida, null), /responda onde apareceu/);
    mundo.perfil = 'broker';
    await vai(semRestricao(`Ok\n${fingida}`, null), 'aprovado', 'Sem restrição: Ok');
    expect(gravado('pareceres')?.texto).toBe('Sem restrição: Ok');
  });

  it('"Não aprovar" não leva a conferência na tarefa de avisar o credor', async () => {
    Object.assign(mundo, { perfil: 'admin', etapa: 'analise_investimento' });
    const r = await decidirCompra(
      'op-1',
      'reprovado',
      'Fiscal: Com restrição. Conferência dos arquivos: apareceu dívida ou processo em Serasa. Conclusão: dívida alta',
      null,
    );
    expect(r).toEqual({ ok: true });
    expect(gravado('tarefas')?.descricao).toBe(
      'Alguém não aprovou a compra. Motivo: Fiscal: Com restrição. Conclusão: dívida alta',
    );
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

  it('tudo limpo: vai normalmente, com a observação dele e sem a pergunta', async () => {
    trabalhista({});
    await vai(semRestricao('Serasa ok', null), 'aprovado', 'Sem restrição: Serasa ok');
    expect(mundo.gravados[0].texto).toBe('Sem restrição: Serasa ok');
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
