import { describe, expect, it } from 'vitest';
import { juntar, type Campos, type Entrada, type Leitura } from './juntar';
import type { LeituraIA, Linha, TipoAnotacao, TipoVisto } from './schema';

const NOME = 'Ana Teste Exemplo';
const CPF = '529.982.247-25';
const OUTRO_CPF = '111.444.777-35';
const CPF_ERRADO = '111.222.333-44';

type Pessoa = LeituraIA['pessoas'][number];
type Item = LeituraIA['itens'][number];
type Endereco = LeituraIA['enderecos'][number];
type Conta = LeituraIA['contas'][number];

const pessoa = (p: Partial<Pessoa> = {}): Pessoa => {
  const cpf = p.cpf ?? CPF;
  return { id: 'p1', papel: 'titular', nomes: [NOME], trecho: `CPF ${cpf}`, ...p, cpf };
};
const item = (
  campo: Item['campo'],
  valor: string,
  trecho = valor,
  p: Partial<Item> = {},
): Item => ({
  pessoa: 'p1',
  campo,
  valor,
  trecho,
  confianca: 'alta',
  ...p,
});
const endereco = (p: Partial<Endereco> = {}): Endereco => ({
  de: 'imovel',
  titular: NOME,
  titular_cpf: '',
  cep: '57035-000',
  logradouro: 'Rua das Flores',
  numero: '120',
  complemento: 'Apto 301',
  bairro: 'Ponta Verde',
  cidade: 'Maceió',
  uf: 'AL',
  trecho: 'Rua das Flores, 120 Apto 301 Ponta Verde Maceió AL CEP 57035-000',
  confianca: 'alta',
  ...p,
});
const conta = (p: Partial<Conta> = {}): Conta => ({
  titular: NOME,
  titular_cpf: '',
  banco: 'Banco Exemplo',
  agencia: '1234',
  conta: '56789-0',
  tipo_conta: 'corrente',
  pix_tipo: 'nao_consta',
  pix_chave: '',
  trecho: 'Ana Teste Exemplo Banco Exemplo Ag 1234 Conta 56789-0',
  confianca: 'alta',
  ...p,
});

let serie = 0;
function papel(
  linha: Linha,
  tipo: TipoVisto,
  resultado: Partial<LeituraIA> = {},
  p: Partial<Leitura> = {},
): Leitura {
  return {
    documentoId: `doc-${++serie}`,
    linha,
    escaneado: false,
    resultado: {
      tipo,
      legivel: true,
      lado: 'os_dois',
      ano_emissao: '',
      anotacoes: [],
      pessoas: [],
      itens: [],
      enderecos: [],
      contas: [],
      ...resultado,
    },
    ...p,
  };
}
const rodar = (leituras: Leitura[], e: Partial<Entrada> = {}) =>
  juntar({
    leituras,
    operacao: { nome: NOME, cpf: CPF },
    gravado: {},
    formulario: {},
    hoje: '2026-12-29',
    ...e,
  });

const RG = [
  item('rg', '12.345.678-9', 'REGISTRO GERAL 12.345.678-9'),
  item('rg_orgao', 'SSP/AL'),
  item('data_nascimento', '1960-05-10', 'NASCIMENTO 10/05/1960'),
];
const rg = (resultado: Partial<LeituraIA> = {}, p: Partial<Leitura> = {}) =>
  papel('rg', 'rg', { pessoas: [pessoa()], itens: RG, ...resultado }, p);
const casamento = (resultado: Partial<LeituraIA> = {}, p: Partial<Leitura> = {}) =>
  papel(
    'certidao_casamento',
    'certidao_casamento',
    {
      pessoas: [
        pessoa({ papel: 'conjuge', cpf: '' }),
        pessoa({ id: 'p2', papel: 'conjuge', nomes: ['Bruno Teste Modelo'], cpf: '' }),
      ],
      ...resultado,
    },
    p,
  );
const anotada = (tipo: TipoAnotacao, data = '') => casamento({ anotacoes: [{ tipo, data }] });
const luz = (e: Partial<Endereco> = {}, p: Partial<Leitura> = {}) =>
  papel('comprovante_residencia', 'conta_luz', { enderecos: [endereco(e)] }, p);
const banco = (...contas: Conta[]) =>
  papel('comprovante_bancario', 'comprovante_bancario', { contas });
const textos = (r: ReturnType<typeof juntar>) => r.avisos.map((a) => a.texto);

describe('de quem é o papel', () => {
  it('preenche com o papel do credor e diz de onde veio', () => {
    const r = rodar([rg()]);
    expect(r.campos).toEqual({
      rg: '12.345.678-9',
      rg_orgao: 'SSP/AL',
      data_nascimento: '1960-05-10',
    });
    expect(r.confira).toEqual([]);
    expect(r.avisos).toEqual([]);
    expect(r.origens.identificacao?.map((o) => o.texto)).toEqual(['a IA leu no RG']);
  });

  it('CPF de outra pessoa: não entra nada, nem com o nome igual', () => {
    const r = rodar([rg({ pessoas: [pessoa({ cpf: OUTRO_CPF })] })]);
    expect(r.campos).toEqual({});
    expect(textos(r)).toEqual(['O RG tem outro CPF. Não usei nada dele.']);
  });

  it('nome de outra pessoa, sem CPF no papel: não entra nada', () => {
    const r = rodar([rg({ pessoas: [pessoa({ nomes: ['Bruno Teste Modelo'], cpf: '' })] })]);
    expect(r.campos).toEqual({});
    expect(textos(r)).toEqual(['O RG está no nome de Bruno Teste Modelo. Não usei nada dele.']);
  });

  it('sem CPF no papel, vale o nome completo igual, sem ligar para acento', () => {
    const p = [pessoa({ nomes: ['ÂNA TESTE EXEMPLO'], cpf: '' })];
    expect(rodar([rg({ pessoas: p })]).campos.rg).toBe('12.345.678-9');
    const parecido = [pessoa({ nomes: ['Ana Teste'], cpf: '' })];
    expect(rodar([rg({ pessoas: parecido })]).campos).toEqual({});
  });

  it('CPF igual com sobrenome de solteira ainda é o credor', () => {
    const r = rodar([rg({ pessoas: [pessoa({ nomes: ['Ana Modelo Antigo'] })] })]);
    expect(r.campos.rg).toBe('12.345.678-9');
  });

  it('CPF igual com primeiro nome diferente: não usa e avisa', () => {
    const r = rodar([rg({ pessoas: [pessoa({ nomes: ['Carla Teste Exemplo'] })] })]);
    expect(r.campos).toEqual({});
    expect(textos(r)).toEqual([
      'O RG tem o CPF do credor, mas está no nome de Carla Teste Exemplo. Não usei nada dele.',
    ]);
  });

  it('CPF que não fecha a conta é como se não tivesse sido lido: decide o nome', () => {
    expect(rodar([rg({ pessoas: [pessoa({ cpf: CPF_ERRADO })] })]).campos.rg).toBeDefined();
    const outro = [pessoa({ cpf: CPF_ERRADO, nomes: ['Bruno Teste Modelo'] })];
    expect(rodar([rg({ pessoas: outro })]).campos).toEqual({});
  });

  it('CPF que não aparece no trecho citado não prova nada', () => {
    const p = [pessoa({ nomes: ['Ana Modelo Antigo'], trecho: 'CPF ilegível' })];
    expect(rodar([rg({ pessoas: p })]).campos).toEqual({});
  });

  it('homônimo: CPF inteiro de outra pessoa barra, esteja no campo ou só no trecho', () => {
    const casos: Partial<Pessoa>[] = [
      { cpf: OUTRO_CPF, trecho: NOME },
      { cpf: '', trecho: `${NOME} CPF ${OUTRO_CPF}` },
      { cpf: CPF, trecho: `CPF ${OUTRO_CPF}` },
    ];
    for (const p of casos) expect(rodar([rg({ pessoas: [pessoa(p)] })]).campos).toEqual({});
    const casa = luz({ titular_cpf: OUTRO_CPF });
    expect(rodar([casa]).campos).toEqual({});
    expect(rodar([casa]).avisos[0].tipo).toBe('outra_pessoa');
  });

  it('homônimo na carteira nova: o CPF pode estar só na linha do RG', () => {
    const com = (cpf: string) =>
      rodar([
        papel('rg', 'carteira_nova', {
          pessoas: [pessoa({ cpf: '', trecho: '' })],
          itens: [item('rg', cpf, `REGISTRO GERAL - CPF ${cpf}`), RG[2]],
        }),
      ]).campos;
    expect(com(OUTRO_CPF)).toEqual({});
    expect(com(CPF)).toEqual({ rg: CPF, data_nascimento: '1960-05-10' });
  });

  it('duas pessoas com o mesmo número no arquivo: não dá para saber de quem é cada dado', () => {
    const p = [pessoa(), pessoa({ nomes: ['Bruno Teste Modelo'], cpf: OUTRO_CPF })];
    expect(rodar([rg({ pessoas: p })]).campos).toEqual({});
  });

  it('CPF com asteriscos: os números à mostra têm de bater, e o nome também', () => {
    const com = (cpf: string, nomes = [NOME]) =>
      rodar([rg({ pessoas: [pessoa({ cpf, nomes })] })]).campos.rg;
    expect(com('***.982.247-**')).toBe('12.345.678-9');
    expect(com('***982247**')).toBe('12.345.678-9');
    expect(com('***.444.777-**')).toBeUndefined();
    expect(com('***.982.247-**', ['Bruno Teste Modelo'])).toBeUndefined();
    // Com menos asteriscos que algarismos, valem o começo e o fim do CPF.
    expect(com('529***')).toBe('12.345.678-9');
    expect(com('***-25')).toBe('12.345.678-9');
    expect(com('982***')).toBeUndefined();
    expect(com('***-47')).toBeUndefined();
  });

  it('operação sem CPF válido: compara só pelo nome', () => {
    const operacao = { nome: NOME, cpf: null };
    expect(rodar([rg()], { operacao }).campos.rg).toBe('12.345.678-9');
    const outro = rg({ pessoas: [pessoa({ nomes: ['Bruno Teste Modelo'] })] });
    expect(rodar([outro], { operacao }).campos).toEqual({});
  });

  it('dois documentos no mesmo arquivo: só entram os dados do credor', () => {
    const r = rodar([
      rg({
        pessoas: [
          pessoa({ id: 'p1', nomes: ['Bruno Teste Modelo'], cpf: OUTRO_CPF }),
          pessoa({ id: 'p2' }),
        ],
        itens: [
          item('rg', '99.999.999-9', 'RG 99.999.999-9'),
          item('rg', '12.345.678-9', 'RG 12.345.678-9', { pessoa: 'p2' }),
        ],
      }),
    ]);
    expect(r.campos).toEqual({ rg: '12.345.678-9' });
  });

  it('nada de outra pessoa sai no resultado, nem escondido', () => {
    const r = rodar([
      rg({ pessoas: [pessoa({ nomes: ['Bruno Teste Modelo'], cpf: OUTRO_CPF })] }),
      banco(
        conta({
          titular: 'Bruno Teste Modelo',
          titular_cpf: OUTRO_CPF,
          conta: '77777-7',
          trecho: `Bruno Teste Modelo ${OUTRO_CPF} Ag 1234 Conta 77777-7`,
        }),
      ),
    ]);
    const tudo = JSON.stringify(r);
    expect(tudo).not.toContain(OUTRO_CPF);
    expect(tudo).not.toContain('77777');
    expect(tudo).not.toContain('12.345.678-9');
  });
});

describe('verso sem nome', () => {
  const frente = () => rg({ lado: 'frente', itens: [] });
  const verso = () => rg({ lado: 'verso', pessoas: [pessoa({ nomes: [], cpf: '' })] });

  it('vale quando a frente é do credor, com "Confira"', () => {
    const r = rodar([frente(), verso()]);
    expect(r.campos.rg).toBe('12.345.678-9');
    expect(r.confira).toEqual(expect.arrayContaining(['rg', 'rg_orgao', 'data_nascimento']));
  });

  it('sozinho não vale: pede o outro lado', () => {
    const r = rodar([verso()]);
    expect(r.campos).toEqual({});
    expect(textos(r)).toEqual(['O RG não mostra de quem é. Envie junto o lado que tem o nome.']);
  });

  it('com papel de outra pessoa na mesma linha não dá para saber de quem é', () => {
    const outro = rg({ pessoas: [pessoa({ cpf: OUTRO_CPF })], itens: [] });
    expect(rodar([frente(), outro, verso()]).campos).toEqual({});
  });

  it('frente de outra linha não serve', () => {
    expect(rodar([casamento(), verso()]).campos.rg).toBeUndefined();
  });

  it('no verso da certidão de casamento não dá para saber de qual dos dois é o dado', () => {
    const v = casamento({
      pessoas: [pessoa({ nomes: [], cpf: '' })],
      itens: [item('naturalidade', 'Recife')],
    });
    expect(rodar([casamento(), v]).campos).toEqual({ estado_civil: 'casado' });
  });

  it('dado de quem não é o titular não entra pelo verso', () => {
    const v = rg({
      pessoas: [
        pessoa({ nomes: [], cpf: '' }),
        pessoa({ id: 'p2', papel: 'outro', nomes: ['Bruno Teste Modelo'], cpf: '' }),
      ],
      itens: [item('rg', '99.999.999-9', 'RG 99.999.999-9', { pessoa: 'p2' })],
    });
    expect(rodar([frente(), v]).campos).toEqual({});
  });
});

describe('RG, nascimento, naturalidade e pais', () => {
  it('número da OAB não é RG', () => {
    const r = rodar([
      papel('rg', 'carteira_oab', {
        pessoas: [pessoa()],
        itens: [
          item('rg', '12345', 'INSCRIÇÃO 12345'),
          item('rg_orgao', 'OAB/AL'),
          item('data_nascimento', '1960-05-10'),
        ],
      }),
    ]);
    expect(r.campos).toEqual({ data_nascimento: '1960-05-10' });
  });

  it('número da OAB continua fora quando só o trecho diz de onde é', () => {
    const r = rodar([rg({ itens: [item('rg', '12345', 'OAB/AL 12345')] })]);
    expect(r.campos).toEqual({});
  });

  it('número de registro da CNH não é RG', () => {
    const cnh = (trecho: string) =>
      papel('rg', 'cnh', { pessoas: [pessoa()], itens: [item('rg', '01234567891', trecho)] });
    expect(rodar([cnh('Nº REGISTRO 01234567891')]).campos).toEqual({});
    expect(rodar([cnh('DOC. IDENTIDADE 01234567891')]).campos.rg).toBe('01234567891');
  });

  it('na carteira nova o RG é o próprio CPF', () => {
    const r = rodar([
      papel('rg', 'carteira_nova', {
        pessoas: [pessoa()],
        itens: [item('rg', '98.765.432-1', 'Nº 98.765.432-1')],
      }),
    ]);
    expect(r.campos.rg).toBe(CPF);
  });

  it('número que não está inteiro no trecho citado não entra', () => {
    const com = (valor: string, trecho: string) =>
      rodar([rg({ itens: [item('rg', valor, trecho)] })]).campos.rg;
    expect(com('12.345.678-9', 'RG 12.345.67')).toBeUndefined();
    expect(com('12.345.678', 'RG 12.345.678-9')).toBeUndefined();
    expect(com('345678', 'RG 12345678')).toBeUndefined();
    expect(com('12345678-9', 'RG 12.345.678-9')).toBe('12345678-9');
  });

  it('corte no ponto, na barra ou antes do dígito X também é número cortado', () => {
    const com = (valor: string, trecho: string) =>
      rodar([rg({ itens: [item('rg', valor, trecho)] })]).campos.rg;
    expect(com('12.345.678', 'RG 12.345.678-X')).toBeUndefined();
    expect(com('12.345.678', 'RG 12.345.678 - 9')).toBeUndefined();
    expect(com('12.345.678', 'RG 12.345.678/9')).toBeUndefined();
    expect(com('12.345', 'RG 12.345.678-9')).toBeUndefined();
    expect(com('345.678-9', 'RG 12.345.678-9')).toBeUndefined();
    expect(com('12.345.678-X', 'RG 12.345.678-X')).toBe('12.345.678-X');
    expect(com('1.482.937', 'RG 1.482.937 - SSP/AL')).toBe('1.482.937');
    expect(com('1.482.937', 'RG 1.482.937 - 2ª VIA')).toBe('1.482.937');
  });

  it('número com "?", asterisco, bolinha ou X no lugar dos algarismos não entra', () => {
    const com = (valor: string, trecho = valor) =>
      rodar([rg({ itens: [item('rg', valor, trecho)] })]).campos;
    for (const v of [
      '12.3?5.678-9',
      '**.345.678-9',
      '••.345.678-9',
      '##.345.678-9',
      'XX.345.678-9',
    ])
      expect(com(v)).toEqual({});
    expect(com('345.678-9', 'RG ••.345.678-9')).toEqual({});
  });

  it('CPF, PIS ou título de eleitor não é RG', () => {
    const com = (valor: string, trecho: string) =>
      rodar([rg({ itens: [item('rg', valor, trecho)] })]);
    expect(com(CPF, `CPF ${CPF}`).campos).toEqual({});
    expect(com('120.12345.67-8', 'PIS/PASEP 120.12345.67-8').campos).toEqual({});
    // Há estado que usa o CPF como número do RG: entra, mas a pessoa confere.
    expect(com(CPF, `REGISTRO GERAL ${CPF}`)).toMatchObject({
      campos: { rg: CPF },
      confira: ['rg'],
    });
  });

  it('data no futuro ou de menor de 18 anos é erro de leitura', () => {
    const com = (data: string) =>
      rodar([rg({ itens: [item('data_nascimento', data)] })]).campos.data_nascimento;
    expect(com('2027-01-01')).toBeUndefined();
    expect(com('2008-12-30')).toBeUndefined();
    expect(com('2008-12-29')).toBe('2008-12-29');
    expect(com('1960-02-31')).toBeUndefined();
  });

  it('nascimento: a data tem de ser a do trecho, e o trecho não pode falar de outra data', () => {
    const com = (trecho: string) =>
      rodar([rg({ itens: [item('data_nascimento', '1960-05-10', trecho)] })]);
    expect(com('NASCIMENTO 10/05/1960')).toMatchObject({
      campos: { data_nascimento: '1960-05-10' },
      confira: [],
    });
    expect(com('NASCIMENTO 10/06/1960').campos).toEqual({});
    expect(com('DATA DE EXPEDIÇÃO 10/05/1960').campos).toEqual({});
    expect(com('1ª HABILITAÇÃO 10/05/1960').campos).toEqual({});
    // Por extenso, ou com outra data na mesma linha, entra com "Confira".
    for (const t of ['nascida em dez de maio de 1960', 'NASC. 10/05/1960 EXPEDIÇÃO 18/03/1986'])
      expect(com(t)).toMatchObject({
        campos: { data_nascimento: '1960-05-10' },
        confira: ['data_nascimento'],
      });
  });

  it('texto que não está no trecho citado leva "Confira"', () => {
    const r = rodar([
      rg({
        itens: [
          item('nome_pai', 'Carlos Inventado', 'PAI: MARCOS TESTE'),
          item('nome_mae', 'Maria Teste', 'MÃE: MARIA TESTE'),
        ],
      }),
      luz({
        numero: '120',
        trecho: 'Rua das Flores, 210 Apto 301 Ponta Verde Maceió AL CEP 57035-000',
      }),
    ]);
    expect(r.confira).toEqual(['nome_pai', 'numero']);
  });

  it('pai com o rótulo da mãe é como se não tivesse rótulo', () => {
    const r = rodar([
      rg({
        itens: [
          item('nome_pai', 'Maria Teste', 'MÃE: MARIA TESTE'),
          item('nome_mae', 'Carlos Teste', 'PAI: CARLOS TESTE'),
        ],
      }),
    ]);
    expect(r.confira).toEqual(['nome_pai', 'nome_mae']);
    expect(r.paisSemRotulo).toBe(true);
  });

  it('avós nunca viram pais', () => {
    const r = rodar([
      papel('certidao_nascimento', 'certidao_nascimento', {
        pessoas: [pessoa()],
        itens: [
          item('nome_mae', 'Maria Teste Exemplo', 'Mãe: Maria Teste Exemplo'),
          item('nome_pai', 'José Avô Exemplo', 'Avós paternos: José Avô Exemplo'),
          item('nome_mae', 'Rita Avó Exemplo', 'Avó materna: Rita Avó Exemplo'),
        ],
      }),
    ]);
    expect(r.campos).toEqual({ nome_mae: 'Maria Teste Exemplo' });
    expect(r.confira).toEqual([]);
  });

  const filiacao = (...nomes: string[]) =>
    rg({ itens: nomes.map((n) => item('filiacao', n, `FILIAÇÃO ${n}`)) });

  it('dois nomes sem rótulo: pai e mãe na ordem do papel, com "Confira" e o botão de trocar', () => {
    const r = rodar([filiacao('João Teste Exemplo', 'Maria Teste Exemplo')]);
    expect(r.campos).toEqual({ nome_pai: 'João Teste Exemplo', nome_mae: 'Maria Teste Exemplo' });
    expect(r.confira).toEqual(['nome_pai', 'nome_mae']);
    expect(r.paisSemRotulo).toBe(true);
  });

  it('um nome só, sem rótulo, fica de fora', () => {
    expect(rodar([filiacao('Maria Teste Exemplo')]).campos).toEqual({});
    const adivinhou = rg({ itens: [item('nome_mae', 'Maria Teste Exemplo')] });
    expect(rodar([adivinhou]).campos).toEqual({});
  });

  it('a certidão diz quem é a mãe e acerta a ordem do RG', () => {
    const r = rodar([
      filiacao('Maria Teste Exemplo', 'João Teste Exemplo'),
      papel('certidao_nascimento', 'certidao_nascimento', {
        pessoas: [pessoa()],
        itens: [item('nome_mae', 'Maria Teste Exemplo', 'Mãe: Maria Teste Exemplo')],
      }),
    ]);
    expect(r.campos).toEqual({ nome_mae: 'Maria Teste Exemplo', nome_pai: 'João Teste Exemplo' });
    expect(r.paisSemRotulo).toBe(false);
    expect(r.sugestoes).toEqual([]);
  });

  it('pais e naturalidade vêm da certidão; RG e nascimento, da identidade', () => {
    const r = rodar([
      rg({ itens: [...RG, item('naturalidade', 'Recife'), item('naturalidade_uf', 'PE')] }),
      papel('certidao_nascimento', 'certidao_nascimento', {
        pessoas: [pessoa()],
        itens: [
          item('data_nascimento', '1960-05-11'),
          item('naturalidade', 'Maceió'),
          item('naturalidade_uf', 'AL'),
        ],
      }),
    ]);
    expect(r.campos).toMatchObject({
      data_nascimento: '1960-05-10',
      naturalidade: 'Maceió',
      naturalidade_uf: 'AL',
    });
    expect(r.confira).toEqual(expect.arrayContaining(['data_nascimento', 'naturalidade']));
    expect(r.sugestoes.map((s) => s.texto)).toEqual(
      expect.arrayContaining(['No documento: 11/05/1960', 'No documento: Recife/PE']),
    );
  });

  it('dois RGs diferentes: vale o mais novo, com "Confira" e o outro como sugestão', () => {
    const velho = rg({ ano_emissao: '1998', itens: [item('rg', '111.111', 'RG 111.111')] });
    const novo = rg({ ano_emissao: '2019' });
    const r = rodar([novo, velho]);
    expect(r.campos.rg).toBe('12.345.678-9');
    expect(r.confira).toEqual(['rg']);
    expect(r.sugestoes).toMatchObject([{ onde: 'rg', campos: { rg: '111.111' } }]);
  });

  it('o órgão acompanha o número do mesmo papel', () => {
    const r = rodar([
      rg({ ano_emissao: '1998' }),
      rg({ ano_emissao: '2019', itens: [item('rg', '222.222', 'RG 222.222')] }),
    ]);
    expect(r.campos.rg).toBe('222.222');
    expect(r.campos.rg_orgao).toBeUndefined();
    const digitado = rodar([rg()], { formulario: { rg: '333.333' } });
    expect(digitado.campos.rg_orgao).toBeUndefined();
  });

  it('confiança que não é alta leva "Confira"', () => {
    const r = rodar([rg({ itens: [item('rg', '111.111', 'RG 111.111', { confianca: 'media' })] })]);
    expect(r.confira).toEqual(['rg']);
  });

  it('PDF escaneado: RG, nascimento e CEP levam "Confira"', () => {
    const r = rodar([rg({}, { escaneado: true }), luz({}, { escaneado: true })]);
    expect(r.confira).toEqual(['rg', 'data_nascimento', 'cep']);
  });

  it('certidão de casamento só traz os dados do credor, não os do cônjuge', () => {
    const r = rodar([
      casamento({
        itens: [
          item('naturalidade', 'Maceió'),
          item('naturalidade', 'Recife', 'Recife', { pessoa: 'p2' }),
        ],
      }),
    ]);
    expect(r.campos.naturalidade).toBe('Maceió');
  });
});

describe('o que já está preenchido', () => {
  it('não muda; se o papel diz outra coisa, sugere', () => {
    const r = rodar([rg()], { formulario: { rg: '333.333', data_nascimento: '1960-05-10' } });
    expect(r.campos).toEqual({});
    expect(r.sugestoes).toMatchObject([
      {
        onde: 'rg',
        texto: 'No documento: 12.345.678-9 SSP/AL',
        campos: { rg: '12.345.678-9', rg_orgao: 'SSP/AL' },
      },
    ]);
  });

  it('a sugestão leva a dúvida da leitura', () => {
    const formulario = { rg: '333.333', data_nascimento: '1950-01-01', logradouro: 'Rua do Sol' };
    const duvidas = (r: ReturnType<typeof juntar>) => r.sugestoes.map((s) => s.confira);
    expect(duvidas(rodar([rg(), luz()], { formulario }))).toEqual([[], [], []]);
    const escaneado = { escaneado: true };
    expect(duvidas(rodar([rg({}, escaneado), luz({}, escaneado)], { formulario }))).toEqual([
      ['rg'],
      ['data_nascimento'],
      ['cep'],
    ]);
  });

  it('o mesmo valor escrito de outro jeito não vira sugestão', () => {
    const formulario: Campos = { rg: '0123456789', logradouro: 'R. das Flores' };
    const r = rodar([rg({ itens: [RG[0]] }), luz()], { formulario });
    expect(r.sugestoes).toEqual([]);
  });

  it('campo vazio na tela que outra pessoa já gravou: entra o gravado, sem origem da IA', () => {
    const r = rodar([rg()], { gravado: { rg: '333.333', rg_orgao: 'SDS/PE' } });
    expect(r.campos).toMatchObject({ rg: '333.333', rg_orgao: 'SDS/PE' });
    expect(r.confira).toEqual([]);
    expect(r.sugestoes).toHaveLength(1);
  });

  describe('a pessoa apagou o que estava gravado', () => {
    const aoAbrir: Campos = {
      rg: '333.333',
      nome_pai: 'Pai Errado',
      estado_civil: 'solteiro',
      cep: '50000-000',
      logradouro: 'Rua do Sol',
      banco: 'Banco Velho',
      conta: '11111-1',
    };

    it('não volta, e a IA preenche ou oferece o que leu', () => {
      const r = rodar([rg(), banco(conta())], { gravado: aoAbrir, aoAbrir });
      expect(r.campos).toEqual({
        rg: '12.345.678-9',
        rg_orgao: 'SSP/AL',
        data_nascimento: '1960-05-10',
      });
      expect(r.contas.map((c) => c.campos.conta)).toEqual(['56789-0']);
    });

    it('o que outra pessoa gravou depois entra, e endereço e conta entram inteiros', () => {
      const gravado = { ...aoAbrir, nome_pai: 'Bruno Teste', conta: '22222-2' };
      expect(rodar([], { gravado, aoAbrir }).campos).toEqual({
        nome_pai: 'Bruno Teste',
        banco: 'Banco Velho',
        conta: '22222-2',
      });
    });
  });

  it('o órgão gravado não acompanha um RG diferente digitado na tela', () => {
    const r = rodar([], {
      gravado: { rg: '333.333', rg_orgao: 'SDS/PE' },
      formulario: { rg: '444.444' },
    });
    expect(r.campos).toEqual({});
  });

  it('o endereço gravado não completa um endereço diferente digitado na tela', () => {
    const r = rodar([], {
      gravado: { cep: '50000-000', logradouro: 'Rua do Sol', numero: '9' },
      formulario: { logradouro: 'Rua das Flores' },
    });
    expect(r.campos).toEqual({});
  });
});

describe('endereço', () => {
  it('entra inteiro, de um papel só', () => {
    const r = rodar([luz()]);
    expect(r.campos).toEqual({
      cep: '57035-000',
      logradouro: 'Rua das Flores',
      numero: '120',
      complemento: 'Apto 301',
      bairro: 'Ponta Verde',
      cidade: 'Maceió',
      uf: 'AL',
    });
    expect(r.origens.endereco?.map((o) => o.texto)).toEqual(['a IA leu na conta de luz']);
  });

  it('o endereço da companhia de luz nunca entra', () => {
    const r = rodar([luz({ de: 'empresa', titular: '' })]);
    expect(r.campos).toEqual({});
    expect(JSON.stringify(r)).not.toContain('Rua das Flores');
  });

  it('o do imóvel vem antes do de correspondência', () => {
    const correio = endereco({ de: 'correspondencia', logradouro: 'Rua do Sol' });
    const r = rodar([
      papel('comprovante_residencia', 'conta_luz', { enderecos: [correio, endereco()] }),
    ]);
    expect(r.campos.logradouro).toBe('Rua das Flores');
    expect(r.sugestoes).toEqual([]);
  });

  it('meio preenchido e combinando: completa o resto', () => {
    const formulario = { logradouro: 'Rua das Flores', cidade: 'maceio' };
    const r = rodar([luz()], { formulario });
    expect(r.campos).toMatchObject({ cep: '57035-000', numero: '120', bairro: 'Ponta Verde' });
    expect(r.campos.logradouro).toBeUndefined();
    expect(r.sugestoes).toEqual([]);
  });

  it('meio preenchido e não combinando: não mistura, sugere o endereço inteiro', () => {
    const r = rodar([luz({ complemento: '' })], { formulario: { logradouro: 'Rua do Sol' } });
    expect(r.campos).toEqual({});
    expect(r.sugestoes).toMatchObject([{ onde: 'endereco', campos: { complemento: '' } }]);
    expect(Object.keys(r.sugestoes[0].campos)).toHaveLength(7);
  });

  describe('papel que não mostra a UF', () => {
    const doRecife = (p: Partial<Endereco> = {}) =>
      luz({ cidade: 'Recife', uf: '', trecho: 'Rua das Flores, 120 Recife CEP 57035-000', ...p });

    it('a cidade entra ao lado da UF que já estava: "Confira" na UF', () => {
      const r = rodar([doRecife()], { formulario: { uf: 'AL' } });
      expect(r.campos).toMatchObject({ cidade: 'Recife' });
      expect(r.campos).not.toHaveProperty('uf');
      expect(r.confira).toContain('uf');
    });

    it('em nome de outra pessoa, o "Sim" também leva a dúvida', () => {
      const r = rodar([doRecife({ titular: 'Bruno Teste Modelo' })], { formulario: { uf: 'AL' } });
      expect(r.avisos[0].confira).toContain('uf');
    });

    it('trocar o endereço inteiro tira a UF antiga e pede para conferir', () => {
      const r = rodar([doRecife()], { formulario: { logradouro: 'Rua do Sol', uf: 'AL' } });
      expect(r.sugestoes).toMatchObject([{ campos: { cidade: 'Recife', uf: '' } }]);
      expect(r.sugestoes[0].confira).toContain('uf');
    });

    it('sem UF na tela, com a cidade já escrita, ou com a UF no papel: nada a conferir', () => {
      expect(rodar([doRecife()]).confira).not.toContain('uf');
      const daTela = { cidade: 'Recife', uf: 'PE' };
      expect(rodar([doRecife()], { formulario: daTela }).confira).not.toContain('uf');
      expect(rodar([luz()], { formulario: { uf: 'AL' } }).confira).toEqual([]);
    });
  });

  it('dois comprovantes diferentes: vale o mais novo e o outro vira sugestão', () => {
    const antiga = luz({ logradouro: 'Rua do Sol', numero: '9' });
    antiga.resultado.ano_emissao = '2024';
    const nova = luz();
    nova.resultado.ano_emissao = '2026';
    const r = rodar([nova, antiga]);
    expect(r.campos.logradouro).toBe('Rua das Flores');
    expect(r.confira).toEqual(['logradouro', 'numero']);
    expect(r.sugestoes).toHaveLength(1);
  });

  it('conta no nome de outra pessoa: pergunta, com o endereço pronto', () => {
    const r = rodar([luz({ titular: 'Bruno Teste Modelo' })]);
    expect(r.campos).toEqual({});
    expect(r.avisos).toMatchObject([
      {
        tipo: 'endereco_de_outra_pessoa',
        texto:
          'A conta de luz está no nome de Bruno Teste Modelo: Rua das Flores, 120, Apto 301, Ponta Verde, Maceió/AL, 57035-000. O credor mora neste endereço?',
        campos: { logradouro: 'Rua das Flores' },
        confira: [],
        origem: { texto: 'a IA leu na conta de luz' },
      },
    ]);
    const duvidosa = luz({ titular: 'Bruno Teste Modelo' }, { escaneado: true });
    expect(rodar([duvidosa]).avisos[0].confira).toEqual(['cep']);
  });

  it('conta no nome de outra pessoa nunca troca o endereço que já está na tela', () => {
    const deOutro = () => luz({ titular: 'Bruno Teste Modelo' });
    const outro = { logradouro: 'Avenida Exemplo', numero: '9', cidade: 'Arapiraca', uf: 'AL' };
    expect(rodar([deOutro()], { formulario: outro }).avisos).toEqual([]);
    // O endereço do credor acabou de entrar por outro papel.
    const doCredor = luz({ logradouro: 'Rua do Sol', complemento: '' });
    expect(rodar([doCredor, deOutro()]).avisos).toEqual([]);
    // Só falta o complemento: não vale uma pergunta.
    const semComplemento = { ...rodar([luz()]).campos, complemento: '' };
    expect(rodar([deOutro()], { formulario: semComplemento }).avisos).toEqual([]);
    // Combina e falta o resto: pergunta, e o "Sim" só leva o que falta.
    const [aviso] = rodar([deOutro()], { formulario: { uf: 'AL', cidade: 'maceio' } }).avisos;
    expect(Object.keys(aviso.campos ?? {})).toEqual([
      'cep',
      'logradouro',
      'numero',
      'complemento',
      'bairro',
    ]);
  });

  it('conta com outro CPF: não oferece o endereço', () => {
    const r = rodar([
      luz({ titular_cpf: OUTRO_CPF, trecho: `Rua das Flores CPF ${OUTRO_CPF} CEP 57035-000` }),
    ]);
    expect(r.campos).toEqual({});
    expect(r.avisos).toEqual([
      expect.objectContaining({
        tipo: 'outra_pessoa',
        texto: 'A conta de luz tem outro CPF. Não usei nada dela.',
      }),
    ]);
    expect(r.avisos[0].campos).toBeUndefined();
  });

  it('com o endereço já completo não há aviso', () => {
    const formulario = rodar([luz()]).campos;
    expect(rodar([luz({ titular: 'Bruno Teste Modelo' })], { formulario }).avisos).toEqual([]);
  });

  it('CEP que não está no trecho não entra', () => {
    const r = rodar([luz({ trecho: 'Rua das Flores, 120' })]);
    expect(r.campos.cep).toBeUndefined();
    expect(r.campos.logradouro).toBe('Rua das Flores');
  });
});

describe('conta do banco', () => {
  it('nunca entra sozinha: é oferecida inteira', () => {
    const r = rodar([banco(conta())]);
    expect(r.campos).toEqual({});
    expect(r.contas).toMatchObject([
      {
        texto:
          'No comprovante: Banco Exemplo, agência 1234, conta 56789-0 (corrente), em nome de Ana Teste Exemplo',
        campos: { banco: 'Banco Exemplo', agencia: '1234', conta: '56789-0', pix_chave: '' },
        origem: { texto: 'a IA leu no comprovante do banco' },
      },
    ]);
  });

  it('duas contas do mesmo dono: duas opções, sem misturar uma com a outra', () => {
    const outra = conta({
      banco: 'Banco Modelo',
      agencia: '',
      conta: '11111-1',
      tipo_conta: 'poupanca',
      trecho: 'Ana Teste Exemplo Banco Modelo Conta 11111-1',
    });
    const r = rodar([banco(conta(), outra)]);
    expect(r.contas.map((c) => [c.campos.banco, c.campos.agencia, c.campos.conta])).toEqual([
      ['Banco Exemplo', '1234', '56789-0'],
      ['Banco Modelo', '', '11111-1'],
    ]);
  });

  it('transferência: só a conta do credor é oferecida', () => {
    const quemPagou = conta({
      titular: 'Bruno Teste Modelo',
      conta: '77777-7',
      trecho: 'Bruno Teste Modelo Ag 1234 Conta 77777-7',
    });
    const r = rodar([banco(quemPagou, conta())]);
    expect(r.contas.map((c) => c.campos.conta)).toEqual(['56789-0']);
    expect(r.avisos).toEqual([]);
  });

  it('o banco abrevia o nome do meio: primeiro e último bastam', () => {
    const cpf = '***.982.247-**';
    const trecho = `ANA T EXEMPLO ${cpf} Ag 1234 Conta 56789-0`;
    const r = rodar([banco(conta({ titular: 'ANA T EXEMPLO', titular_cpf: cpf, trecho }))]);
    expect(r.contas).toHaveLength(1);
  });

  describe('sem CPF, um nome do meio que o credor não tem é outra pessoa', () => {
    const comTitular = (titular: string, p: Partial<Conta> = {}, nome = NOME) =>
      rodar(
        [
          banco(
            conta({ titular, trecho: `${titular} Conta 56789-0 ${p.titular_cpf ?? ''}`, ...p }),
          ),
        ],
        {
          operacao: { nome, cpf: CPF },
        },
      );

    it.each([
      ['ANA T EXEMPLO', NOME],
      ['ANA EXEMPLO', NOME],
      ['ANA T. EXEMPLO', NOME],
      ['ANA DE TESTE DOS EXEMPLO', NOME],
      ['ANA MODELO EXEMPLO', 'Ana Teste Modelo Exemplo'],
      ['ANA TESTE EXEMPLO', 'Ana T. Exemplo'],
      ['ANA T EXEMPLO FILHO', 'Ana Teste Exemplo Filho'],
      // O nome inteiro é o mesmo: muda só o apóstrofo ou o espaço.
      ['ANA TESTE SANTANA EXEMPLO', "Ana Teste Sant'Ana Exemplo"],
      ['ANA DELUCA EXEMPLO', 'Ana De Luca Exemplo'],
    ])('%s serve para %s', (titular, nome) => {
      expect(comTitular(titular, {}, nome).contas).toHaveLength(1);
    });

    it.each([
      ['ANA MODELO EXEMPLO', NOME],
      ['ANA M EXEMPLO', NOME],
      ['ANA TESTE MODELO EXEMPLO', NOME],
      // O "S" é o do sobrenome, que já está no fim: não explica o nome do meio.
      ['ANA S SILVA', 'Ana Silva'],
      ['ANA SILVA SILVA', 'Ana Teste Silva'],
    ])('%s não serve para %s: não oferece e diz de quem é', (titular, nome) => {
      const r = comTitular(titular, {}, nome);
      expect(r.contas).toEqual([]);
      expect(r.avisos).toEqual([
        expect.objectContaining({
          tipo: 'conta_de_outra_pessoa',
          texto: `Esta conta está no nome de ${titular}. Peça um comprovante no nome do credor.`,
        }),
      ]);
    });

    it('com o CPF do credor à mostra, inteiro ou em parte, nada muda', () => {
      for (const titular_cpf of [CPF, '***.982.247-**'])
        expect(comTitular('ANA MODELO EXEMPLO', { titular_cpf }).contas).toHaveLength(1);
      // CPF todo escondido não confirma ninguém.
      expect(comTitular('ANA MODELO EXEMPLO', { titular_cpf: '***.***.***-**' }).contas).toEqual(
        [],
      );
    });

    it('operação sem CPF válido: o CPF do papel não confirma nada', () => {
      const r = rodar([banco(conta({ titular: 'ANA MODELO EXEMPLO', titular_cpf: CPF }))], {
        operacao: { nome: NOME, cpf: CPF_ERRADO },
      });
      expect(r.contas).toEqual([]);
    });
  });

  it('conta de outra pessoa: não oferece e pede o comprovante certo', () => {
    const r = rodar([banco(conta({ titular: 'Bruno Teste Modelo' }))]);
    expect(r.contas).toEqual([]);
    expect(textos(r)).toEqual([
      'Esta conta está no nome de Bruno Teste Modelo. Peça um comprovante no nome do credor.',
    ]);
  });

  it('homônimo com outro CPF: não oferece', () => {
    const trecho = `Ana Teste Exemplo ${OUTRO_CPF} Ag 1234 Conta 56789-0`;
    const r = rodar([banco(conta({ titular_cpf: OUTRO_CPF, trecho }))]);
    expect(r.contas).toEqual([]);
    expect(textos(r)).toEqual(['Esta conta tem outro CPF. Peça um comprovante no nome do credor.']);
  });

  it('homônimo: o CPF de outra pessoa barra mesmo fora do trecho, ou só nele', () => {
    const trecho = `Ana Teste Exemplo CPF ${OUTRO_CPF} Ag 1234 Conta 56789-0`;
    for (const c of [conta({ titular_cpf: OUTRO_CPF }), conta({ trecho })]) {
      const r = rodar([banco(c)]);
      expect(r.contas).toEqual([]);
      expect(textos(r)).toEqual([
        'Esta conta tem outro CPF. Peça um comprovante no nome do credor.',
      ]);
    }
  });

  const INCERTA = 'Não deu para saber de quem é esta conta. Peça um comprovante no nome do credor.';

  it('o trecho citado não traz o titular: não oferece', () => {
    const trecho = 'Para: Bruno Teste Modelo Banco Exemplo Ag 1234 Conta 56789-0';
    const r = rodar([banco(conta({ trecho }))]);
    expect(r.contas).toEqual([]);
    expect(textos(r)).toEqual([INCERTA]);
    // Com o CPF inteiro do credor no trecho, o nome pode faltar.
    const comCpf = `CPF ${CPF} Banco Exemplo Ag 1234 Conta 56789-0`;
    expect(rodar([banco(conta({ titular_cpf: CPF, trecho: comCpf }))]).contas).toHaveLength(1);
  });

  it('a mesma conta, ou a mesma chave, no bloco de outra pessoa: não oferece', () => {
    const deBruno = (p: Partial<Conta>) =>
      conta({ titular: 'Bruno Teste Modelo', trecho: 'Bruno Teste Modelo', ...p });
    const r = rodar([banco(conta(), deBruno({}))]);
    expect(r.contas).toEqual([]);
    expect(textos(r)).toEqual([INCERTA]);
    const pix: Partial<Conta> = { pix_tipo: 'email', pix_chave: 'ana@exemplo.com' };
    const comPix = conta({ ...pix, trecho: `${conta().trecho} Pix ana@exemplo.com` });
    expect(rodar([banco(comPix)]).contas).toHaveLength(1);
    expect(rodar([banco(comPix, deBruno({ ...pix, conta: '77777-7' }))]).contas).toEqual([]);
  });

  it('conta de empresa, mesmo com o nome do credor: não oferece', () => {
    const cnpj = '00.000.000/0000-00';
    const trecho = `Ana Teste Exemplo CNPJ ${cnpj} Ag 1234 Conta 56789-0`;
    const r = rodar([banco(conta({ titular_cpf: cnpj, trecho }))]);
    expect(r.contas).toEqual([]);
    expect(textos(r)).toEqual(['Esta conta é de empresa. Peça um comprovante no nome do credor.']);
  });

  it('"Júnior" não é sobrenome: não junta famílias nem pai e filho', () => {
    const ofereceu = (nome: string, titular: string) =>
      rodar([banco(conta({ titular, trecho: `${titular} Ag 1234 Conta 56789-0` }))], {
        operacao: { nome, cpf: CPF },
      }).contas.length === 1;
    expect(ofereceu('João Teste Júnior', 'JOAO MODELO JUNIOR')).toBe(false);
    expect(ofereceu('João Teste Júnior', 'JOAO M JUNIOR')).toBe(false);
    expect(ofereceu('João Teste Júnior', 'JOAO TESTE')).toBe(false);
    expect(ofereceu('João Teste Filho', 'JOAO TESTE NETO')).toBe(false);
    expect(ofereceu('João Teste Júnior', 'JOAO TESTE JR')).toBe(true);
    expect(ofereceu('João Teste Júnior', 'JOAO T JUNIOR')).toBe(true);
    expect(ofereceu('Exemplo Neto', 'EXEMPLO NETO')).toBe(true);
  });

  it('a conta oferecida leva a dúvida da leitura', () => {
    const duvidas = (c: Partial<Conta>, escaneado = false) =>
      rodar([{ ...banco(conta(c)), escaneado }]).contas[0].confira;
    expect(duvidas({})).toEqual([]);
    expect(duvidas({ confianca: 'baixa' })).toEqual(['banco', 'agencia', 'conta', 'tipo_conta']);
    expect(duvidas({}, true)).toEqual(['agencia', 'conta']);
    // O nome do banco pode ter vindo só do logotipo.
    expect(duvidas({ banco: 'Banco Modelo' })).toEqual(['banco']);
  });

  it('sem o nome do titular não oferece', () => {
    const r = rodar([banco(conta({ titular: '' }))]);
    expect(r.contas).toEqual([]);
    expect(r.avisos[0].tipo).toBe('sem_nome');
  });

  it('conta sem o dígito que está no papel não é oferecida', () => {
    expect(rodar([banco(conta({ conta: '56789' }))]).contas).toEqual([]);
    for (const papel of ['56789-X', '56789 - 0', '56789/0']) {
      const trecho = `Ana Teste Exemplo Conta ${papel}`;
      expect(rodar([banco(conta({ conta: '56789', trecho }))]).contas).toEqual([]);
    }
    const cortada = conta({ conta: '789-0', trecho: 'Ana Teste Exemplo Conta 56.789-0' });
    expect(rodar([banco(cortada)]).contas).toEqual([]);
    for (const papel of ['1234-5', '1234-X']) {
      const agencia = conta({ trecho: `Ana Teste Exemplo Ag ${papel} Conta 56789-0` });
      expect(rodar([banco(agencia)]).contas[0].campos.agencia).toBe('1234');
    }
  });

  it('agência, operação e conta separadas por ponto, como a Caixa escreve', () => {
    for (const papel of ['0055.013.00056789-0', '0055/013/00056789-0', '0055 013 00056789-0']) {
      const caixa = conta({
        agencia: '0055',
        conta: '00056789-0',
        trecho: `Ana Teste Exemplo Banco Exemplo ${papel}`,
      });
      expect(rodar([banco(caixa)]).contas[0].campos).toMatchObject({
        agencia: '0055',
        conta: '00056789-0',
      });
    }
  });

  it('número escondido com X, bolinha ou # não é oferecido', () => {
    for (const v of ['XXX89-0', '•••89-0', '###89-0', '***89-0'])
      expect(
        rodar([banco(conta({ conta: v, trecho: `Ana Teste Exemplo Conta ${v}` }))]).contas,
      ).toEqual([]);
    const semMascara = conta({ conta: '89-0', trecho: 'Ana Teste Exemplo Conta •••89-0' });
    expect(rodar([banco(semMascara)]).contas).toEqual([]);
  });

  it('a mesma conta em dois papéis aparece uma vez, e a que já está na tela não aparece', () => {
    expect(rodar([banco(conta()), banco(conta())]).contas).toHaveLength(1);
    const formulario = { banco: 'BANCO EXEMPLO S.A.', agencia: '1234', conta: '567890' };
    expect(rodar([banco(conta())], { formulario }).contas).toEqual([]);
    // Os mesmos números em outro banco: a tela pode estar com o banco errado.
    const outroBanco = { ...formulario, banco: 'Banco Modelo' };
    expect(rodar([banco(conta())], { formulario: outroBanco }).contas).toHaveLength(1);
  });

  it('chave Pix: inteira entra; escondida ou com o CPF de outra pessoa, não', () => {
    const pix = (pix_tipo: Conta['pix_tipo'], pix_chave: string) => {
      const trecho = `Ana Teste Exemplo CPF ${CPF} Ag 1234 Conta 56789-0 Pix ${pix_chave}`;
      const c = conta({ titular_cpf: CPF, pix_tipo, pix_chave, trecho });
      return rodar([banco(c)]).contas[0].campos;
    };
    expect(pix('email', 'ana@exemplo.com')).toMatchObject({
      pix_tipo: 'email',
      pix_chave: 'ana@exemplo.com',
    });
    expect(pix('cpf', CPF).pix_chave).toBe(CPF);
    expect(pix('cpf', '***.982.247-**').pix_chave).toBe('');
    expect(pix('telefone', '(82) •••••-1234').pix_chave).toBe('');
    // A IA pode não dizer que a chave é um CPF.
    for (const tipo of ['cpf', 'telefone', 'nao_consta'] as const)
      expect(pix(tipo, OUTRO_CPF).pix_chave).toBe('');
  });
});

describe('estado civil', () => {
  it('certidão de casamento sem anotação: casado, sempre com "Confira"', () => {
    const r = rodar([casamento({ ano_emissao: '2009' })]);
    expect(r.campos).toEqual({ estado_civil: 'casado' });
    expect(r.confira).toEqual(['estado_civil']);
    expect(r.origens.estado_civil?.[0].texto).toBe('a IA leu na certidão de casamento de 2009');
    expect(r.pergunta).toBeNull();
  });

  it('o estado civil impresso é o de antes do casamento: "solteira" não entra', () => {
    const r = rodar([casamento({ itens: [item('naturalidade', 'Maceió', 'Maceió, solteira')] })]);
    expect(r.campos.estado_civil).toBe('casado');
  });

  it.each([
    ['divorcio', 'A certidão mostra divórcio. Qual é o estado civil hoje?', 'divorciado'],
    ['obito_conjuge', 'A certidão mostra a morte do cônjuge. Qual é o estado civil hoje?', 'viuvo'],
    ['separacao', 'A certidão mostra separação. Qual é o estado civil hoje?', null],
    ['outra', 'A certidão mostra uma anotação. Qual é o estado civil hoje?', null],
  ] as const)('anotação de %s: pergunta, não preenche', (tipo, texto, sugerido) => {
    const r = rodar([anotada(tipo)]);
    expect(r.campos.estado_civil).toBeUndefined();
    expect(r.pergunta).toMatchObject({ texto, sugerido });
    expect(r.pergunta?.opcoes.at(-1)).toEqual({ valor: '', rotulo: 'Ainda não sei' });
  });

  it('mais de uma anotação: pergunta sem sugerir', () => {
    const r = rodar([
      casamento({
        anotacoes: [
          { tipo: 'separacao', data: '2010-01-01' },
          { tipo: 'reconciliacao', data: '2012-01-01' },
        ],
      }),
    ]);
    expect(r.pergunta).toMatchObject({ sugerido: null });
    expect(r.pergunta?.texto).toContain('mais de uma anotação');
  });

  it('a mesma anotação em duas fotos conta uma vez', () => {
    const r = rodar([anotada('divorcio', '2015-03-02'), anotada('divorcio')]);
    expect(r.pergunta?.sugerido).toBe('divorciado');
  });

  it('anotação no verso, que não tem nome, também vira pergunta', () => {
    const verso = casamento({
      lado: 'verso',
      pessoas: [],
      anotacoes: [{ tipo: 'divorcio', data: '2015-03-02' }],
    });
    const r = rodar([casamento({ lado: 'frente' }), verso]);
    expect(r.campos.estado_civil).toBeUndefined();
    expect(r.pergunta?.sugerido).toBe('divorciado');
  });

  const DIVORCIO = [{ tipo: 'divorcio', data: '2015-03-02' }] as const;
  const conjuge = (nome: string) => pessoa({ papel: 'conjuge', nomes: [nome], cpf: '' });

  it.each<[string, () => Leitura]>([
    ['quase ilegível', () => casamento({ legivel: false, pessoas: [], anotacoes: [...DIVORCIO] })],
    [
      'com o nome de solteira',
      () => casamento({ pessoas: [conjuge('Ana Teste Antigo')], anotacoes: [...DIVORCIO] }),
    ],
    [
      'só com o nome do cônjuge',
      () => casamento({ pessoas: [conjuge('Bruno Teste Modelo')], anotacoes: [...DIVORCIO] }),
    ],
    [
      'que a IA não reconheceu',
      () => papel('certidao_casamento', 'outro', { anotacoes: [...DIVORCIO] }),
    ],
  ])('divórcio visto numa folha %s não se perde', (_, folha) => {
    const r = rodar([casamento(), folha()]);
    expect(r.campos.estado_civil).toBeUndefined();
    expect(r.pergunta?.texto).toBe('A certidão mostra divórcio. Qual é o estado civil hoje?');
    const jaCasado = rodar([casamento(), folha()], { formulario: { estado_civil: 'casado' } });
    expect(jaCasado.pergunta).not.toBeNull();
  });

  it('folha da certidão que não deu para ler: não conclui "casado", pergunta sem sugerir', () => {
    // A segunda pode ser a certidão de óbito do cônjuge, que não tem tipo próprio.
    const folhas = [
      casamento({ legivel: false, lado: 'verso', pessoas: [] }),
      papel('certidao_casamento', 'outro', { pessoas: [conjuge('Bruno Teste Modelo')] }),
    ];
    for (const folha of folhas) {
      const r = rodar([casamento(), folha]);
      expect(r.campos.estado_civil).toBeUndefined();
      expect(r.pergunta).toMatchObject({
        texto: 'Não li todas as folhas da certidão. Qual é o estado civil hoje?',
        sugerido: null,
        origem: { documentoId: folha.documentoId },
      });
    }
  });

  it('uma certidão limpa e outra anotada: pergunta sem sugerir', () => {
    const r = rodar([casamento(), anotada('divorcio')]);
    expect(r.pergunta).toMatchObject({ sugerido: null });
    expect(r.pergunta?.texto).toContain('não dizem a mesma coisa');
  });

  it('certidão de nascimento nunca preenche; casamento anotado nela vira pergunta', () => {
    const nascimento = (tipo?: TipoAnotacao) =>
      papel('certidao_nascimento', 'certidao_nascimento', {
        pessoas: [pessoa()],
        anotacoes: tipo ? [{ tipo, data: '' }] : [],
      });
    expect(rodar([nascimento()]).campos).toEqual({});
    expect(rodar([nascimento()]).pergunta).toBeNull();
    const r = rodar([nascimento('casamento')]);
    expect(r.campos).toEqual({});
    expect(r.pergunta?.sugerido).toBe('casado');
  });

  it('com o cadastro dizendo outra coisa, pergunta em vez de trocar', () => {
    const r = rodar([casamento()], { formulario: { estado_civil: 'solteiro' } });
    expect(r.campos).toEqual({});
    expect(r.pergunta?.opcoes.map((o) => o.valor)).toEqual(['casado', 'solteiro', '']);
  });

  it('não pergunta o que já está certo, e não mexe em união estável', () => {
    const com = (l: Leitura, estado_civil: string) =>
      rodar([l], { formulario: { estado_civil } }).pergunta;
    expect(com(casamento(), 'casado')).toBeNull();
    expect(com(anotada('divorcio'), 'divorciado')).toBeNull();
    expect(com(anotada('divorcio'), 'casado')).not.toBeNull();
    expect(com(anotada('divorcio'), 'uniao_estavel')).toBeNull();
  });

  it('certidão de casamento de outras pessoas não diz nada do credor', () => {
    const r = rodar([
      casamento({ pessoas: [pessoa({ papel: 'conjuge', nomes: ['Bruno Modelo'], cpf: '' })] }),
    ]);
    expect(r.campos).toEqual({});
    expect(r.pergunta).toBeNull();
    expect(r.avisos.map((a) => a.tipo)).toEqual(['outra_pessoa']);
  });
});

describe('avisos', () => {
  const ruim = () => rg({ legivel: false, pessoas: [], itens: [] });

  it('foto ruim pede outra', () => {
    expect(textos(rodar([ruim()]))).toEqual([
      'Não deu para ler o RG. Envie outra foto, de perto e sem reflexo.',
    ]);
  });

  it('com a foto boa junto, ou com tudo preenchido, a ruim não avisa', () => {
    expect(rodar([ruim(), rg()]).avisos).toEqual([]);
    const formulario: Campos = {
      rg: '1',
      rg_orgao: 'SSP/AL',
      data_nascimento: '1960-05-10',
      naturalidade: 'Maceió',
      naturalidade_uf: 'AL',
      nome_pai: 'João',
      nome_mae: 'Maria',
    };
    expect(rodar([ruim()], { formulario }).avisos).toEqual([]);
  });

  it('arquivo que não é o que a linha pede', () => {
    expect(textos(rodar([papel('rg', 'outro')]))).toEqual([
      'Não reconheci o arquivo enviado como documento de identificação. Confira se é o certo.',
    ]);
  });

  it('papel certo na linha errada é lido pelo que ele é', () => {
    const r = rodar([{ ...luz(), linha: 'rg' }]);
    expect(r.campos.logradouro).toBe('Rua das Flores');
  });

  it('papel de outra pessoa avisa mesmo quando nenhum dado dele foi lido', () => {
    const deOutro = rg({ pessoas: [pessoa({ cpf: OUTRO_CPF })], itens: [] });
    expect(textos(rodar([deOutro, luz()]))).toEqual(['O RG tem outro CPF. Não usei nada dele.']);
  });

  it('papel de outra pessoa vem primeiro', () => {
    const r = rodar([
      papel('certidao_casamento', 'certidao_casamento', { legivel: false }),
      rg({ pessoas: [pessoa({ cpf: OUTRO_CPF })] }),
    ]);
    expect(r.avisos.map((a) => a.tipo)).toEqual(['outra_pessoa', 'nao_leu']);
  });

  it('sem nenhum papel, não propõe nada', () => {
    expect(rodar([])).toEqual({
      campos: {},
      origens: {},
      confira: [],
      paisSemRotulo: false,
      sugestoes: [],
      contas: [],
      pergunta: null,
      avisos: [],
    });
  });
});
