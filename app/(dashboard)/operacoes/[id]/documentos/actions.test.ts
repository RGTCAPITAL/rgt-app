import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BancoEmMemoria as Banco, Linha } from '@/lib/__tests__/helpers/banco-em-memoria';

/**
 * Salvar "Informações do cedente": o que vai para o banco, e o que não vai. O
 * estado (UF) decide de qual órgão saem as certidões: só entra o que está na
 * lista, e em branco não apaga o que o "Puxar certidões" gravou. Banco simulado,
 * dados inventados.
 */

const mundo = vi.hoisted(() => ({ banco: null as unknown as Banco }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => mundo.banco.cliente('eu', (tabela) => tabela !== 'documento_leituras'),
}));
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => mundo.banco.cliente() }));

import { BancoEmMemoria } from '@/lib/__tests__/helpers/banco-em-memoria';
import { salvarCedente, type DadosCedente } from './actions';

const CPF = '529.982.247-25';
const FORM: DadosCedente = {
  tipo_pessoa: 'fisica',
  rg: '',
  rg_orgao: '',
  data_nascimento: '1950-01-31',
  naturalidade: '',
  naturalidade_uf: '',
  profissao: '',
  nome_pai: '',
  nome_mae: '',
  telefone: '',
  email: '',
  estado_civil: 'solteiro',
  e_notariado: false,
  cep: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade: 'Maceió',
  uf: 'AL',
  banco: '',
  agencia: '',
  conta: '',
  tipo_conta: '',
  pix_tipo: '',
  pix_chave: '',
};
const salvar = (campos: Partial<DadosCedente> = {}, gravado?: DadosCedente) =>
  salvarCedente('op-1', { ...FORM, ...campos }, CPF, gravado);

function montar(perfil = 'comercial', cedente: Linha[] = []) {
  mundo.banco = new BancoEmMemoria({
    usuarios: [{ id: 'eu', ativo: true, perfil: { slug: perfil } }],
    operacoes: [
      {
        id: 'op-1',
        tipo: 'precatorio',
        cedente_nome: 'Ana Teste Exemplo',
        cedente_cpf: '52998224725',
        cedente_data_nascimento: '1950-01-31',
        cedente_estado_civil: 'solteiro',
      },
    ],
    operacao_cedente: cedente,
    documentos: [],
    documento_leituras: [],
    tarefas: [],
  });
}
const operacao = () => mundo.banco.tabelas.operacoes[0];
const cadastro = () => mundo.banco.tabelas.operacao_cedente[0];
/** O que foi mandado para uma tabela, na ordem. */
const gravado = (tabela: string) =>
  mundo.banco.gravacoes.filter((g) => g.tabela === tabela).map((g) => g.campos);

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  montar();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('salvarCedente: o estado do credor', () => {
  it.each(['AL', 'al', ' Al '])('%j: grava AL', async (uf) => {
    expect(await salvar({ uf })).toEqual({ ok: true });
    expect(cadastro()).toMatchObject({ operacao_id: 'op-1', uf: 'AL', atualizado_por: 'eu' });
  });

  it.each(['Alagoas', 'XX', 'A', 'toString'])(
    '%j não está na lista: não grava nada',
    async (uf) => {
      expect(await salvar({ uf })).toEqual({ ok: false, error: 'Escolha a UF na lista.' });
      expect(mundo.banco.gravacoes).toEqual([]);
    },
  );

  it.each(['', '  '])('em branco (%j): salva o resto e não mexe na UF', async (uf) => {
    expect(await salvar({ uf })).toEqual({ ok: true });
    expect(cadastro()).toMatchObject({ cidade: 'Maceió' });
    expect(cadastro()).not.toHaveProperty('uf');
  });

  it('os outros campos em branco são apagados', async () => {
    await salvar({ cidade: ' ' });
    expect(cadastro()).toMatchObject({ cidade: null, uf: 'AL' });
  });
});

describe('salvarCedente: quando não grava nada', () => {
  it('conta desativada, ou operação que a pessoa não enxerga', async () => {
    mundo.banco.tabelas.usuarios[0].ativo = false;
    expect(await salvar()).toMatchObject({ ok: false });
    montar();
    mundo.banco.tabelas.operacoes = [];
    expect(await salvar()).toMatchObject({ ok: false });
    expect(mundo.banco.gravacoes).toEqual([]);
  });

  it.each<[string, Partial<DadosCedente>]>([
    ['tipo de conta', { tipo_conta: 'salario' }],
    ['tipo de Pix', { pix_tipo: 'cartao' }],
    ['data que não existe', { data_nascimento: '1950-02-31' }],
    ['data pela metade', { data_nascimento: '1950-02' }],
    ['estado civil', { estado_civil: 'separado' }],
    ['e-mail', { email: 'ana@' }],
    ['tipo de cedente', { tipo_pessoa: 'outra' as never }],
  ])('%s inválido: recusa antes da primeira gravação', async (_, campos) => {
    expect(await salvar(campos)).toMatchObject({ ok: false });
    expect(mundo.banco.gravacoes).toEqual([]);
  });

  it('corrigiram o CPF com esta tela aberta: a chave Pix antiga não volta', async () => {
    operacao().cedente_cpf = '11144477735';
    expect(await salvar({ pix_tipo: 'cpf', pix_chave: CPF })).toEqual({
      ok: false,
      error: expect.stringMatching(/CPF do credor mudou/),
    });
    expect(mundo.banco.gravacoes).toEqual([]);
  });

  it.each(['comercial', 'broker'])(
    'trocaram o CPF no meio do clique (%s): nascimento e estado civil não entram',
    async (perfil) => {
      montar(perfil);
      mundo.banco.noMeio = ({ tabela, acao }) => {
        if (tabela === 'operacoes' && acao === 'update') operacao().cedente_cpf = '11144477735';
      };
      expect(await salvar({ data_nascimento: '1960-05-10', estado_civil: 'casado' })).toEqual({
        ok: false,
        error: expect.stringMatching(/CPF do credor mudou/),
      });
      expect(operacao()).toMatchObject({
        cedente_data_nascimento: '1950-01-31',
        cedente_estado_civil: 'solteiro',
      });
      expect(cadastro()).toBeUndefined();
    },
  );

  it('o banco recusou: o registro do sistema não repete o RG nem a conta', async () => {
    mundo.banco.noMeio = ({ tabela, acao }) =>
      tabela === 'operacao_cedente' && acao === 'upsert'
        ? { code: '23514', message: 'Failing row: 12.345.678-9, 56789-0' }
        : undefined;
    expect(await salvar({ rg: '12.345.678-9', conta: '56789-0' })).toMatchObject({ ok: false });
    const registro = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(registro).toContain('23514');
    expect(registro).not.toMatch(/678/);
  });
});

describe('salvarCedente: só o que mudou', () => {
  const datado = { atualizado_por: 'eu', updated_at: expect.any(String), operacao_id: 'op-1' };

  it('um campo mudado manda um campo, e não encosta na operação', async () => {
    expect(await salvar({ rg: ' 123 ' }, FORM)).toEqual({ ok: true });
    expect(gravado('operacao_cedente')).toEqual([{ ...datado, rg: '123' }]);
    expect(gravado('operacoes')).toEqual([]);
  });

  it('nada mudou: não grava nada', async () => {
    expect(await salvar({ cidade: ' Maceió ' }, FORM)).toEqual({ ok: true });
    expect(mundo.banco.gravacoes).toEqual([]);
  });

  it('campo apagado na tela é apagado no banco', async () => {
    await salvar({ rg: '' }, { ...FORM, rg: '123' });
    expect(gravado('operacao_cedente')).toEqual([{ ...datado, rg: null }]);
  });

  it('nascimento e estado civil também vão separados', async () => {
    await salvar({ estado_civil: 'casado' }, FORM);
    expect(gravado('operacoes')).toEqual([{ cedente_estado_civil: 'casado' }]);
    expect(gravado('operacao_cedente')).toEqual([]);
  });

  it('endereço e conta vão em bloco inteiro', async () => {
    const casa = { ...FORM, cep: '57035-000', logradouro: 'Rua A', numero: '1', bairro: 'Centro' };
    await salvar({ ...casa, numero: '2' }, casa);
    await salvar({ conta: '56789-0', banco: 'Banco Exemplo' }, FORM);
    expect(gravado('operacao_cedente')).toEqual([
      {
        ...datado,
        cep: '57035-000',
        logradouro: 'Rua A',
        numero: '2',
        complemento: null,
        bairro: 'Centro',
        cidade: 'Maceió',
        uf: 'AL',
      },
      {
        ...datado,
        banco: 'Banco Exemplo',
        agencia: null,
        conta: '56789-0',
        tipo_conta: null,
        pix_tipo: null,
        pix_chave: null,
      },
    ]);
  });

  it('telefone que veio do CRM conta como mudança', async () => {
    mundo.banco.tabelas.leads = [{ operacao_id: 'op-1', telefone: '(82) 90000-0000' }];
    await salvar({ telefone: '(82) 90000-0000' }, FORM);
    expect(cadastro()).toMatchObject({ telefone: '(82) 90000-0000' });
  });

  it('telefone do CRM não vai por cima do que outra pessoa gravou no meio', async () => {
    const doCrm = { telefone: '(82) 90000-0000', email: 'ana@exemplo.com' };
    montar('comercial', [{ operacao_id: 'op-1', telefone: '(82) 91111-1111' }]);
    mundo.banco.tabelas.leads = [{ operacao_id: 'op-1', ...doCrm }];
    await salvar({ ...doCrm, rg: '123' }, FORM);
    expect(cadastro()).toMatchObject({
      rg: '123',
      telefone: '(82) 91111-1111',
      email: 'ana@exemplo.com',
    });
    // O que foi digitado entra, e trocar o gravado pelo do CRM também.
    await salvar({ telefone: '(82) 92222-2222' }, FORM);
    expect(cadastro()).toMatchObject({ telefone: '(82) 92222-2222' });
    await salvar(doCrm, { ...FORM, telefone: '(82) 92222-2222' });
    expect(cadastro()).toMatchObject(doCrm);
  });

  it('duas pessoas em campos diferentes não se apagam', async () => {
    montar('comercial', [{ operacao_id: 'op-1', cidade: 'Maceió', uf: 'AL' }]);
    await salvar({ rg: '123' }, FORM);
    await salvar({ nome_mae: 'Clara Teste' }, FORM);
    expect(cadastro()).toMatchObject({ rg: '123', nome_mae: 'Clara Teste' });
  });

  it('endereço trocado por um sem UF: a UF antiga não fica com a cidade nova', async () => {
    montar('comercial', [{ operacao_id: 'op-1', cidade: 'Maceió', uf: 'AL' }]);
    await salvar({ logradouro: 'Rua Nova', cidade: 'Recife', uf: '' }, FORM);
    expect(cadastro()).toMatchObject({ cidade: 'Recife', uf: null });
  });

  it('a UF que o "Puxar certidões" gravou no meio não some', async () => {
    montar('comercial', [{ operacao_id: 'op-1', uf: 'PE' }]);
    const semUf = { ...FORM, uf: '', cidade: '' };
    await salvar({ ...semUf, rg: '123' }, semUf);
    await salvar({ ...semUf, cidade: 'Recife' }, semUf);
    expect(cadastro()).toMatchObject({ rg: '123', cidade: 'Recife', uf: 'PE' });
  });
});

/** Tudo pronto para trocar o tipo da certidão e fechar a tarefa. */
const certidao = (tipo: string, cpf = CPF) => ({
  tipo,
  legivel: true,
  lado: 'os_dois',
  ano_emissao: '',
  anotacoes: [],
  pessoas: [
    { id: 'p1', nomes: ['Ana Teste Exemplo'], trecho: `CPF ${cpf}`, cpf, papel: 'conjuge' },
  ],
  itens: [],
  enderecos: [],
  contas: [],
});
const tipos = () => mundo.banco.tabelas.documentos.map((d) => d.tipo);

function comCertidoes(...resultados: unknown[]) {
  vi.stubEnv('CADASTRO_LIMITE_USD_DIA', '5');
  vi.stubEnv('ANTHROPIC_API_KEY', 'de-mentira');
  const doc = (id: string, tipo: string) => ({
    id,
    operacao_id: 'op-1',
    tipo,
    storage_path: `op-1/${tipo}_1.jpg`,
    uploaded_at: '2026-12-29T10:00:00Z',
  });
  mundo.banco.tabelas.documentos = [
    ...resultados.map((_, i) => doc(`c${i}`, 'certidao_nascimento')),
    doc('b', 'comprovante_bancario'),
    doc('r', 'comprovante_residencia'),
    doc('i', 'rg'),
    doc('j', 'documento_conjuge'),
    doc('l', 'laudo_medico'),
  ];
  mundo.banco.tabelas.documento_leituras = resultados.flatMap((resultado, i) =>
    resultado ? [{ documento_id: `c${i}`, status: 'pronto', resultado, tentativas: 1 }] : [],
  );
  mundo.banco.tabelas.tarefas = [
    {
      id: 't',
      operacao_id: 'op-1',
      titulo: 'Pedir os documentos ao credor: Ana Teste Exemplo',
      status: 'pendente',
    },
  ];
}
const RESTO = [
  'comprovante_bancario',
  'comprovante_residencia',
  'rg',
  'documento_conjuge',
  'laudo_medico',
];

describe('parceiro externo e jurídico salvam como sempre', () => {
  // Com ou sem o quarto dado, vai o formulário inteiro: o mesmo de antes da IA.
  it.each([
    ['broker', undefined],
    ['broker', FORM],
    ['juridico', undefined],
    ['juridico', FORM],
  ])('%s', async (perfil, antes) => {
    montar(perfil);
    // Para quem usa a IA, isto trocaria o tipo da certidão e fecharia a tarefa.
    comCertidoes(certidao('certidao_casamento'));
    expect(
      await salvar({ rg: ' 123 ', estado_civil: 'casado', naturalidade_uf: 'al' }, antes),
    ).toEqual({ ok: true });
    expect(mundo.banco.gravacoes).toEqual([
      {
        tabela: 'operacoes',
        acao: 'update',
        campos: { cedente_data_nascimento: '1950-01-31', cedente_estado_civil: 'casado' },
      },
      {
        tabela: 'operacao_cedente',
        acao: 'upsert',
        campos: {
          operacao_id: 'op-1',
          tipo_pessoa: 'fisica',
          rg: '123',
          rg_orgao: null,
          naturalidade: null,
          naturalidade_uf: 'AL',
          profissao: null,
          nome_pai: null,
          nome_mae: null,
          telefone: null,
          email: null,
          e_notariado: false,
          cep: null,
          logradouro: null,
          numero: null,
          complemento: null,
          bairro: null,
          cidade: 'Maceió',
          uf: 'AL',
          banco: null,
          agencia: null,
          conta: null,
          tipo_conta: null,
          pix_tipo: null,
          pix_chave: null,
          atualizado_por: 'eu',
          updated_at: expect.any(String),
        },
      },
    ]);
  });
});

describe('ao salvar "Casado"', () => {
  it('acerta o tipo da certidão de casamento posta como nascimento e fecha a tarefa', async () => {
    comCertidoes(certidao('certidao_casamento'), certidao('certidao_nascimento'), null);
    await salvar({ estado_civil: 'casado' }, FORM);
    expect(tipos()).toEqual([
      'certidao_casamento',
      'certidao_nascimento',
      'certidao_nascimento',
      ...RESTO,
    ]);
    expect(mundo.banco.tabelas.tarefas[0]).toMatchObject({
      status: 'concluida',
      concluida_por_id: 'eu',
    });
  });

  it('com outro estado civil, ou certidão de outra pessoa, não mexe', async () => {
    comCertidoes(certidao('certidao_casamento'));
    await salvar({ estado_civil: 'viuvo' }, FORM);
    expect(tipos()[0]).toBe('certidao_nascimento');
    comCertidoes(certidao('certidao_casamento', '111.444.777-35'));
    await salvar({ estado_civil: 'casado' }, FORM);
    expect(tipos()[0]).toBe('certidao_nascimento');
  });

  it('sem certeza de que é do credor, não troca, e a lista continua pedindo a certidão', async () => {
    const semNome = { ...certidao('certidao_casamento'), pessoas: [] };
    for (const papel of [{ ...certidao('certidao_casamento'), legivel: false }, semNome]) {
      comCertidoes(papel);
      await salvar({ estado_civil: 'casado' }, FORM);
      expect(tipos()[0]).toBe('certidao_nascimento');
      expect(mundo.banco.tabelas.tarefas[0].status).toBe('pendente');
    }
  });

  it('verso sem nome acompanha a frente do credor, mesmo com ela já no tipo certo', async () => {
    const frente = certidao('certidao_casamento');
    comCertidoes(frente, { ...frente, lado: 'verso', pessoas: [] });
    mundo.banco.tabelas.documentos[0].tipo = 'certidao_casamento';
    await salvar({ estado_civil: 'casado' }, FORM);
    expect(tipos().slice(0, 2)).toEqual(['certidao_casamento', 'certidao_casamento']);
  });

  it('se não der para acertar, o cadastro continua salvo', async () => {
    comCertidoes(certidao('certidao_casamento'));
    mundo.banco.noMeio = ({ tabela }) =>
      tabela === 'documento_leituras' ? { code: '57014', message: 'demorou' } : undefined;
    expect(await salvar({ estado_civil: 'casado' }, FORM)).toEqual({ ok: true });
    expect(operacao().cedente_estado_civil).toBe('casado');
  });
});
