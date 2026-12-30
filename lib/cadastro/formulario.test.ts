import { describe, expect, it } from 'vitest';
import type { DadosCedente } from '@/app/(dashboard)/operacoes/[id]/documentos/actions';
import {
  acompanhar,
  aplicar,
  avisosNaTela,
  contaEmUso,
  contasNaTela,
  digitar,
  enderecoEmUso,
  haMudanca,
  responder,
  salvo,
  semArquivos,
  sugestoesDe,
  telaInicial,
  textoConfira,
  trocarPais,
  usarConta,
  usarEndereco,
  usarEnderecoDoBanco,
  usarSugestao,
  type Tela,
} from './formulario';
import type { Aviso, Campo, Campos, ContaOferecida, Pergunta, Proposta, Sugestao } from './juntar';

const VAZIO: DadosCedente = {
  tipo_pessoa: 'fisica',
  rg: '',
  rg_orgao: '',
  data_nascimento: '',
  naturalidade: '',
  naturalidade_uf: '',
  profissao: '',
  nome_pai: '',
  nome_mae: '',
  telefone: '',
  email: '',
  estado_civil: '',
  e_notariado: false,
  cep: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade: '',
  uf: '',
  banco: '',
  agencia: '',
  conta: '',
  tipo_conta: '',
  pix_tipo: '',
  pix_chave: '',
};
const dados = (d: Partial<DadosCedente> = {}): DadosCedente => ({ ...VAZIO, ...d });
const origem = (documentoId: string, texto = 'a IA leu no RG') => ({ documentoId, texto });
const proposta = (p: Partial<Proposta> = {}): Proposta => ({
  campos: {},
  origens: {},
  confira: [],
  paisSemRotulo: false,
  sugestoes: [],
  contas: [],
  pergunta: null,
  avisos: [],
  ...p,
});
/** A proposta chega. Sem `base`, ninguém mexeu em nada desde a pergunta. */
const chega = (t: Tela, p: Partial<Proposta>, base = t.d, foco: Campo | null = null) =>
  aplicar(t, { proposta: proposta(p), falhas: [] }, base, foco);
/** A segunda pergunta, feita só pelo que esperou a pessoa sair do campo. */
const chegaResto = (t: Tela, p: Partial<Proposta>) =>
  aplicar(t, { proposta: proposta(p), falhas: [] }, t.d, null, true);

const RG = {
  campos: { rg: '12.345.678-9', rg_orgao: 'SSP/AL' },
  origens: { identificacao: [origem('rg')] },
};
const CASA = {
  cep: '57000-000',
  logradouro: 'Rua das Flores',
  numero: '10',
  bairro: 'Centro',
  cidade: 'Maceió',
  uf: 'AL',
};
const conta = (numero: string, c: Partial<ContaOferecida> = {}): ContaOferecida => ({
  texto: `Banco Teste, conta ${numero}`,
  campos: {
    banco: 'Banco Teste',
    agencia: '0001',
    conta: numero,
    tipo_conta: 'corrente',
    pix_tipo: '',
    pix_chave: '',
  },
  confira: [],
  origem: origem(`conta-${numero}`, 'a IA leu no comprovante do banco'),
  ...c,
});
const PERGUNTA: Pergunta = {
  texto: 'A certidão diz que o credor se divorciou. O credor é divorciado?',
  opcoes: [
    { valor: 'divorciado', rotulo: 'Sim, divorciado' },
    { valor: '', rotulo: 'Ainda não sei' },
  ],
  sugerido: 'divorciado',
  origem: origem('certidao'),
};

describe('a proposta chega', () => {
  it('preenche o que está vazio, diz de onde veio e marca só o que tem dúvida', () => {
    const t = chega(telaInicial(dados()), { ...RG, confira: ['rg_orgao'] });
    expect(t.d).toEqual(dados(RG.campos));
    expect(t.confira).toEqual(['rg_orgao']);
    expect(t.origens.identificacao).toEqual([origem('rg')]);
    expect(t.trouxe).toBe(true);
    expect(t.resultado).toBeNull();
  });

  it('nunca troca o que já estava escrito, nem se o servidor mandar', () => {
    const t = chega(telaInicial(dados({ rg: '999' })), { ...RG, confira: ['rg'] });
    expect(t.d.rg).toBe('999');
    expect(t.confira).toEqual([]);
  });

  it('digitou enquanto a resposta vinha: fica o da pessoa e o par do campo espera', () => {
    const antes = telaInicial(dados());
    const t = chega(digitar(antes, 'rg', '1'), RG, antes.d, 'rg');
    expect(t.d).toEqual(dados({ rg: '1' }));
    expect(t.resto).toEqual(['rg', 'rg_orgao']);
    expect(t.origens.identificacao).toBeUndefined();
  });

  it('cursor no campo vazio também segura: a pessoa pode estar começando', () => {
    const t = chega(telaInicial(dados()), { campos: { ...CASA, ...RG.campos } }, dados(), 'numero');
    expect(t.d).toEqual(dados(RG.campos));
    expect(t.resto).toContain('cep');
    // Saiu do campo sem escrever: a segunda pergunta completa.
    const depois = chegaResto(t, { campos: CASA });
    expect(depois.d).toEqual(dados({ ...CASA, ...RG.campos }));
    expect(depois.resto).toEqual([]);
  });

  it('a segunda pergunta não devolve o que a pessoa limpou', () => {
    const t = chega(telaInicial(dados()), { campos: { ...CASA, ...RG.campos } }, dados(), 'numero');
    const limpou = digitar(t, 'rg_orgao', '');
    const depois = chegaResto(limpou, { campos: { ...CASA, rg_orgao: 'SSP/AL' } });
    expect(depois.d.rg_orgao).toBe('');
    expect(depois.d.cep).toBe(CASA.cep);
  });

  it('leitura nova com o cursor ainda parado: o resto dela entra, e o campo segue esperando', () => {
    const t = chega(telaInicial(dados()), RG, dados(), 'rg');
    const depois = chega(t, { campos: { ...RG.campos, ...CASA } }, t.d, 'rg');
    expect(depois.d).toEqual(dados(CASA));
    expect(depois.resto).toEqual(['rg', 'rg_orgao']);
  });

  it('dúvida na UF que já estava na tela, por causa da cidade que entrou', () => {
    const semUf: Campos = { ...CASA };
    delete semUf.uf;
    const t = chega(telaInicial(dados({ uf: 'AL' })), { campos: semUf, confira: ['uf'] });
    expect(t.d).toEqual(dados(CASA));
    expect(t.confira).toEqual(['uf']);
    // Com o endereço esperando a pessoa, a dúvida espera junto.
    const espera = chega(
      telaInicial(dados({ uf: 'AL' })),
      { campos: semUf, confira: ['uf'] },
      dados({ uf: 'AL' }),
      'numero',
    );
    expect(espera.confira).toEqual([]);
  });

  it('conta nunca entra sozinha', () => {
    const t = chega(telaInicial(dados()), { contas: [conta('123')] });
    expect(t.d).toEqual(dados());
    expect(contasNaTela(t)).toHaveLength(1);
    expect(t.resultado).toBe('achados');
    expect(t.trouxe).toBe(false);
  });

  it('sem nada para preencher nem mostrar, diz isso', () => {
    expect(chega(telaInicial(dados()), {}).resultado).toBe('nada');
    // Sugestão igual ao que está escrito não é novidade.
    const igual: Sugestao = {
      onde: 'rg',
      texto: 'Na CNH: 999',
      campos: { rg: '999' },
      confira: [],
      origem: origem('cnh'),
    };
    expect(chega(telaInicial(dados({ rg: '999' })), { sugestoes: [igual] }).resultado).toBe('nada');
  });

  it('só aviso ou falha não é achado: não há o que usar', () => {
    const outraPessoa: Aviso = {
      tipo: 'outra_pessoa',
      documentoId: 'rg',
      texto: 'O RG tem outro CPF. Não usei nada dele.',
    };
    const t = telaInicial(dados());
    expect(chega(t, { avisos: [outraPessoa] }).resultado).toBe('avisos');
    expect(chega(t, { avisos: [{ ...outraPessoa, campos: CASA }] }).resultado).toBe('achados');
    const falhou = { proposta: proposta(), falhas: [{ documentoId: 'rg', texto: 'Não leu.' }] };
    expect(aplicar(t, falhou, t.d, null).resultado).toBe('avisos');
  });
});

describe('a nota "a IA leu…"', () => {
  const t = chega(telaInicial(dados()), {
    campos: { ...CASA, nome_pai: 'Bruno Teste', nome_mae: 'Carla Teste' },
    origens: { endereco: [origem('luz')], filiacao: [origem('rg')] },
    paisSemRotulo: true,
  });

  it('fica enquanto a parte tiver um dado da IA, e sai quando a pessoa reescreve todos', () => {
    let e = t;
    for (const campo of ['cep', 'logradouro', 'numero', 'bairro', 'cidade'] as const) {
      e = digitar(e, campo, 'x');
      expect(e.origens.endereco).toEqual([origem('luz')]);
    }
    e = digitar(e, 'uf', 'PE');
    expect(e.origens.endereco).toBeUndefined();
    expect(e.origens.filiacao).toEqual([origem('rg')]);
  });

  it('trocar pai e mãe não tira a nota: os nomes ainda são do papel', () => {
    const e = digitar(trocarPais(t), 'nome_pai', 'Outro Nome');
    expect(e.origens.filiacao).toEqual([origem('rg')]);
    expect(digitar(e, 'nome_mae', 'Outra').origens.filiacao).toBeUndefined();
  });
});

describe('Confira', () => {
  const t = chega(telaInicial(dados()), {
    campos: { ...RG.campos, nome_pai: 'Bruno Teste', nome_mae: 'Carla Teste' },
    confira: ['rg', 'rg_orgao', 'nome_pai', 'nome_mae'],
    paisSemRotulo: true,
  });

  it('some só do campo em que a pessoa mexeu', () => {
    expect(digitar(t, 'rg', '1').confira).toEqual(['rg_orgao', 'nome_pai', 'nome_mae']);
  });

  it('some de tudo quando salva', () => {
    const s = salvo(t);
    expect(s.confira).toEqual([]);
    expect(s.paisSemRotulo).toBe(false);
    expect(s.trouxe).toBe(false);
    expect(s.d).toEqual(t.d);
  });

  it('trocar pai e mãe troca, conta como conferido e dá para desfazer', () => {
    const trocado = trocarPais(t);
    expect(trocado.d).toMatchObject({ nome_pai: 'Carla Teste', nome_mae: 'Bruno Teste' });
    expect(trocado.confira).toEqual(['rg', 'rg_orgao']);
    expect(trocado.paisSemRotulo).toBe(true);
    expect(trocarPais(trocado).d).toEqual(t.d);
    expect(digitar(t, 'nome_pai', 'X').paisSemRotulo).toBe(false);
  });

  it('na oferta, diz o nome do que conferir', () => {
    expect(textoConfira({ rg: '1' }, ['rg'])).toBe('Confira');
    expect(textoConfira({ rg: '1' }, [])).toBeNull();
    expect(textoConfira(CASA, ['cep', 'numero'])).toBe('Confira: CEP, número');
    expect(textoConfira({ cep: '1', uf: 'AL', numero: '' }, ['cep', 'uf'])).toBe('Confira tudo');
  });
});

describe('os botões', () => {
  const outroRg: Sugestao = {
    onde: 'rg',
    texto: 'Na CNH: 98.765.432-1',
    campos: { rg: '98.765.432-1' },
    confira: ['rg'],
    origem: origem('cnh', 'a IA leu na CNH'),
  };

  it('"Usar este" troca, mantém o Confira e desconfia do órgão do outro papel', () => {
    const t = usarSugestao(chega(telaInicial(dados()), { ...RG, sugestoes: [outroRg] }), outroRg);
    expect(t.d.rg).toBe('98.765.432-1');
    expect(t.confira).toEqual(['rg', 'rg_orgao']);
    expect(t.origens.identificacao?.map((o) => o.documentoId)).toEqual(['rg', 'cnh']);
    expect(t.sugestoes).toEqual([]);
  });

  it('a sugestão some quando a pessoa escreve o mesmo valor', () => {
    const t = chega(telaInicial(dados({ rg: '1' })), { sugestoes: [outroRg] });
    expect(sugestoesDe(t, 'rg')).toEqual([outroRg]);
    expect(sugestoesDe(digitar(t, 'rg', '98.765.432-1'), 'rg')).toEqual([]);
  });

  it('endereço é trocado inteiro, com a origem', () => {
    const novo: Sugestao = {
      onde: 'endereco',
      texto: 'Avenida Nova, 20',
      campos: { ...CASA, logradouro: 'Avenida Nova', numero: '20', complemento: '' },
      confira: ['numero'],
      origem: origem('agua', 'a IA leu na conta de água'),
    };
    const antes = chega(telaInicial(dados()), {
      campos: { ...CASA, complemento: 'Apto 1' },
      origens: { endereco: [origem('luz')] },
    });
    const t = usarSugestao(antes, novo);
    expect(t.d).toMatchObject({ logradouro: 'Avenida Nova', numero: '20', complemento: '' });
    expect(t.origens.endereco).toEqual([novo.origem]);
    expect(t.confira).toEqual(['numero']);
  });

  it('endereço do Banco: troca o que havia, sem sobrar pedaço nem a nota da IA', () => {
    const daBusca = {
      texto: 'AV BRASIL, 200 - PINA, RECIFE/PE',
      campos: {
        cep: '',
        logradouro: 'AV BRASIL',
        numero: '200',
        complemento: '',
        bairro: 'PINA',
        cidade: 'RECIFE',
        uf: 'PE',
      },
    };
    const t = chega(telaInicial(dados({ telefone: '82' })), {
      campos: CASA,
      origens: { endereco: [origem('luz')] },
      confira: ['cep'],
    });
    expect(enderecoEmUso(t.d, daBusca)).toBe(false);
    const n = usarEnderecoDoBanco(t, daBusca);
    expect(n.d).toEqual(dados({ telefone: '82', ...daBusca.campos }));
    expect(enderecoEmUso(n.d, daBusca)).toBe(true);
    expect(n.origens.endereco).toBeUndefined();
    expect(n.confira).toEqual([]);
    expect(n.pelaIa).toEqual({});
    // Mexeu num campo: já não é o endereço que veio do Banco.
    expect(enderecoEmUso(digitar(n, 'numero', '201').d, daBusca)).toBe(false);
  });
  it('uma conta: usou, o quadro some. Duas: a escolhida fica marcada até salvar', () => {
    const [a, b] = [conta('111', { confira: ['conta'] }), conta('222')];
    const uma = usarConta(chega(telaInicial(dados()), { contas: [a] }), a);
    expect(uma.d.conta).toBe('111');
    expect(uma.confira).toEqual(['conta']);
    expect(contasNaTela(uma)).toEqual([]);

    const duas = usarConta(chega(telaInicial(dados()), { contas: [a, b] }), a);
    expect(contasNaTela(duas).map((c) => contaEmUso(duas.d, c))).toEqual([true, false]);
    const trocou = usarConta(duas, b);
    expect(trocou.d.conta).toBe('222');
    expect(trocou.origens.conta).toEqual([b.origem]);
    expect(trocou.confira).toEqual([]);
    expect(salvo(trocou).contas).toEqual([]);
  });

  it('salvar sem escolher a conta: ela continua oferecida', () => {
    expect(contasNaTela(salvo(chega(telaInicial(dados()), { contas: [conta('1')] })))).toHaveLength(
      1,
    );
  });

  describe('"Sim, usar o endereço"', () => {
    const aviso: Aviso = {
      tipo: 'endereco_de_outra_pessoa',
      documentoId: 'luz',
      texto: 'A conta de luz está no nome de Bruno Teste. O credor mora neste endereço?',
      campos: CASA,
      confira: ['cep'],
      origem: origem('luz', 'a IA leu na conta de luz'),
    };

    it('preenche, com o Confira e a origem, e o aviso sai', () => {
      const t = usarEndereco(chega(telaInicial(dados()), { avisos: [aviso] }), aviso);
      expect(t.d).toEqual(dados(CASA));
      expect(t.confira).toEqual(['cep']);
      expect(t.origens.endereco).toEqual([aviso.origem]);
      expect(avisosNaTela(t)).toEqual([]);
    });

    it('papel sem UF: a que já estava na tela fica, com "Confira"', () => {
      const campos: Campos = { ...CASA };
      delete campos.uf;
      const semUf: Aviso = { ...aviso, campos, confira: ['uf'] };
      const t = chega(telaInicial(dados({ uf: 'AL' })), { avisos: [semUf] });
      expect(usarEndereco(t, semUf)).toMatchObject({ d: { uf: 'AL' }, confira: ['uf'] });
    });

    it('a pessoa começou outro endereço: a oferta some e nada se mistura', () => {
      const t = chega(telaInicial(dados()), { avisos: [aviso] });
      for (const outro of [digitar(t, 'numero', '99'), digitar(t, 'complemento', 'Casa 2')]) {
        expect(avisosNaTela(outro)).toEqual([]);
        expect(usarEndereco(outro, aviso)).toBe(outro);
      }
      expect(avisosNaTela(digitar(t, 'numero', '10'))).toEqual([aviso]);
    });
  });
});

describe('a pergunta do estado civil', () => {
  const t = chega(telaInicial(dados({ estado_civil: 'casado' })), { pergunta: PERGUNTA });

  it('responder preenche; "Ainda não sei" deixa como estava', () => {
    expect(responder(t, 'divorciado')).toMatchObject({
      d: { estado_civil: 'divorciado' },
      pergunta: null,
      trouxe: true,
    });
    expect(responder(t, '')).toMatchObject({
      d: { estado_civil: 'casado' },
      pergunta: null,
      trouxe: false,
    });
  });

  it('respondida, não volta na próxima proposta; outro papel pergunta de novo', () => {
    const r = responder(t, '');
    expect(chega(r, { pergunta: PERGUNTA }).pergunta).toBeNull();
    const outra = { ...PERGUNTA, origem: origem('outra-certidao') };
    expect(chega(r, { pergunta: outra }).pergunta).toEqual(outra);
  });

  it('escolher na lista também responde', () => {
    const e = digitar(t, 'estado_civil', 'viuvo');
    expect(e.pergunta).toBeNull();
    expect(chega(e, { pergunta: PERGUNTA }).pergunta).toBeNull();
  });

  it('com a lista aberta, a pergunta espera', () => {
    const e = chega(telaInicial(dados()), { pergunta: PERGUNTA }, dados(), 'estado_civil');
    expect(e.pergunta).toBeNull();
    expect(e.resto).toEqual(['estado_civil']);
  });
});

describe('a página nova do servidor', () => {
  it('traz o que outra pessoa gravou e guarda o que esta digitou', () => {
    const antes = dados({ rg: '1', profissao: 'Médica' });
    const tela = { ...antes, rg: '2' };
    const agora = dados({ rg: '3', profissao: 'Professora' });
    expect(acompanhar(tela, antes, agora, agora)).toEqual(
      dados({ rg: '2', profissao: 'Professora' }),
    );
  });

  it('telefone do CRM que a pessoa apagou não volta; o que outra pessoa gravou entra', () => {
    const doCrm = dados({ telefone: '82911112222' });
    // Apagou e salvou outra coisa: o telefone vazio já é o ponto de partida.
    expect(acompanhar(dados(), dados(), doCrm, dados()).telefone).toBe('');
    // Não mexeu: continua o do CRM, ou o que gravaram.
    expect(acompanhar(doCrm, doCrm, doCrm, dados()).telefone).toBe('82911112222');
    const certo = dados({ telefone: '82933334444' });
    expect(acompanhar(dados(), dados(), certo, certo).telefone).toBe('82933334444');
  });

  it('endereço não se mistura: mexeu num dado, os outros ficam', () => {
    const antes = dados(CASA);
    const tela = { ...antes, numero: '11' };
    const agora = dados({ ...CASA, logradouro: 'Avenida Nova', numero: '20' });
    expect(acompanhar(tela, antes, agora, agora)).toEqual(tela);
  });

  it('arquivo apagado leva junto o que ainda não foi usado', () => {
    const t = chega(telaInicial(dados()), { contas: [conta('1'), conta('2')], pergunta: PERGUNTA });
    const s = semArquivos(t, ['conta-1', 'certidao']);
    expect(s.contas).toEqual([conta('2')]);
    expect(s.pergunta).toBeNull();
    expect(semArquivos(t, [])).toBe(t);
  });
});

it('há o que salvar só quando o valor muda', () => {
  expect(haMudanca(dados(), dados())).toBe(false);
  expect(haMudanca(dados({ rg: '1' }), dados())).toBe(true);
  expect(haMudanca(dados({ estado_civil: 'casado' }), dados())).toBe(true);
  // Só tirou a UF: também é mudança.
  expect(haMudanca(dados(), dados({ uf: 'AL' }))).toBe(true);
});
