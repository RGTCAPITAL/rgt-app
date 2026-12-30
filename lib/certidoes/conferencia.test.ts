import { describe, expect, it } from 'vitest';
import { itensDoBloco } from '@/lib/documentos/blocos';
import {
  certidoesParaConferir,
  conferenciaNoResumo,
  conferenciaRecebida,
  linhaDaConferencia,
  pedirExplicacao,
  respostaValeAinda,
  semConferencia,
  travaDaConferencia,
  type Conferencia,
  type ParaConferir,
} from './conferencia';
import { situacaoDasCertidoes } from './situacao';
import { CONSULTAS, DOCUMENTOS_DA_CONSULTA, type ConsultaFeita, type Uf } from './tipos';

/** Os arquivos que só uma pessoa lê. Dados inventados. */

const HOJE = '2026-12-28';
const DE_MANHA = '2026-12-28T10:00:00Z';
const arq = (tipo: string, id = `doc-${tipo}`, uploaded_at = DE_MANHA) => ({
  id,
  tipo,
  uploaded_at,
});
const TJ = ['certidao_civel_tj_estadual', 'certidao_fiscal_tj', 'certidao_criminal_tj'];
const DAS_CONSULTAS = CONSULTAS.flatMap((c) => [...DOCUMENTOS_DA_CONSULTA[c]]);

const trabalhista = (campos: Partial<ConsultaFeita> = {}): ConsultaFeita => ({
  id: 'c-1',
  consulta: 'trabalhista',
  uf: 'AL',
  status: 'pronta',
  resultado: 'limpa',
  resumo: 'Nada consta.',
  detalhes: [],
  emitida_em: HOJE,
  valida_ate: '2027-06-20',
  erro: null,
  documento_ids: ['pdf-do-orgao'],
  created_at: DE_MANHA,
  concluida_em: DE_MANHA,
  criado_por: 'eu',
  ...campos,
});

const lista = (
  arquivos: ReturnType<typeof arq>[],
  consultas: ConsultaFeita[] = [],
  uf: Uf | null = 'AL',
) => certidoesParaConferir(arquivos, consultas, uf);

describe('certidoesParaConferir', () => {
  it('tudo anexado à mão: pergunta de todas, a cível federal uma vez só', () => {
    const l = lista([...TJ, 'serasa', ...DAS_CONSULTAS].map((t) => arq(t)));
    expect(l.map((c) => c.nome)).toEqual([
      'Cível federal',
      'Criminal federal',
      'Trabalhista',
      'Impostos federais',
      'Impostos do estado',
      'Cível do TJ',
      'Execução fiscal do TJ',
      'Criminal do TJ',
      'Serasa',
    ]);
    expect(l[0].arquivos).toEqual([
      'doc-certidao_civel_federal_1_grau',
      'doc-certidao_civel_federal_2_grau',
    ]);
  });

  it('a que o órgão respondeu para a plataforma não entra', () => {
    const l = lista([arq('certidao_trabalhista', 'pdf-do-orgao'), arq('serasa')], [trabalhista()]);
    expect(l.map((c) => c.nome)).toEqual(['Serasa']);
  });

  it('venceu e anexaram outra à mão: pergunta só do arquivo novo', () => {
    const l = lista(
      [
        arq('certidao_trabalhista', 'pdf-do-orgao'),
        arq('certidao_trabalhista', 'a-mao', '2026-12-28T11:00:00Z'),
      ],
      [trabalhista({ valida_ate: '2026-12-27' })],
    );
    expect(l).toMatchObject([{ nome: 'Trabalhista', arquivos: ['a-mao'] }]);
  });

  it('o órgão disse "nada consta" e depois anexaram outra: pergunta dela', () => {
    const doOrgao = arq('certidao_trabalhista', 'pdf-do-orgao');
    const outra = (hora: string) => arq('certidao_trabalhista', 'a-mao', `2026-12-28T${hora}:00Z`);
    expect(lista([doOrgao, outra('11:00')], [trabalhista()])).toMatchObject([
      { nome: 'Trabalhista', arquivos: ['a-mao'] },
    ]);
    // A que já estava lá quando o órgão respondeu: vale a resposta, que é mais nova.
    expect(lista([doOrgao, outra('09:00')], [trabalhista()])).toEqual([]);
  });

  it('a resposta de outro estado não vale pelo arquivo do estado certo', () => {
    const impostos = (uf: Uf, hora: string) =>
      trabalhista({
        consulta: 'tributos_estaduais',
        uf,
        documento_ids: [],
        concluida_em: `2026-12-28T${hora}:00Z`,
      });
    const deAL = [arq('cnd_tributos_estaduais')]; // às 10h
    const respostas = [impostos('AL', '08:00'), impostos('SP', '11:00')];
    expect(lista(deAL, respostas, 'AL')).toMatchObject([{ nome: 'Impostos do estado' }]);
    expect(lista(deAL, respostas, 'SP')).toEqual([]);
  });

  it('toda linha de certidão de Documentos tem quem confira', () => {
    const itens = itensDoBloco('certidoes', { tipoAtivo: 'precatorio', hojeIso: HOJE });
    expect(itens.filter(({ tipo }) => lista([arq(tipo)]).length !== 1)).toEqual([]);
  });

  it('o "diversos" só entra quando tem arquivo; sem arquivo nenhum, não pergunta', () => {
    expect(lista([arq('diversos_certidoes')]).map((c) => c.nome)).toEqual(['Documentos diversos']);
    expect(lista([arq('rg'), arq('oficio_requisitorio')])).toEqual([]);
  });

  it('dois arquivos na mesma linha: os dois, e a hora do mais novo', () => {
    const [serasa] = lista([
      arq('serasa', 's2', '2026-12-28T12:00:00+00:00'),
      arq('serasa', 's1', '2026-12-28T09:00:00.123Z'),
    ]);
    expect(serasa).toMatchObject({
      arquivos: ['s2', 's1'],
      chegou: '2026-12-28T12:00:00+00:00',
    });
  });
});

const item = (chave: string, nome: string, chegou = DE_MANHA): ParaConferir => ({
  chave,
  nome,
  arquivos: [`doc-${chave}`],
  chegou,
  avisos: [],
});
const LISTA = [item('certidao_civel_tj_estadual', 'Cível do TJ'), item('serasa', 'Serasa')];
const TODOS = LISTA.flatMap((c) => c.arquivos);
const NADA: Conferencia = { arquivos: TODOS, comProblema: [] };
const NO_SERASA: Conferencia = { arquivos: TODOS, comProblema: ['serasa'] };

describe('o que a plataforma estranhou no papel', () => {
  const VENCEU = ['Venceu em 01/12/2026.'];
  const avisos = (papeis: Record<string, { avisos: string[] }>, ...ids: string[]) =>
    certidoesParaConferir(
      ids.map((id) => ({ id, tipo: 'serasa', uploaded_at: DE_MANHA })),
      [],
      null,
      papeis,
    )[0].avisos;

  it('vai junto com a certidão; sem conferência, não diz nada', () => {
    expect(avisos({ a: { avisos: VENCEU } }, 'a')).toEqual(VENCEU);
    expect(avisos({}, 'a')).toEqual([]);
  });
  it('o papel certo ao lado do errado resolve', () => {
    expect(avisos({ a: { avisos: VENCEU }, b: { avisos: [] } }, 'a', 'b')).toEqual([]);
    expect(avisos({ a: { avisos: VENCEU }, b: { avisos: VENCEU } }, 'a', 'b')).toEqual(VENCEU);
  });

  const estranha = [LISTA[0], { ...LISTA[1], avisos: VENCEU }];
  it('só segue com uma explicação escrita, mesmo com "nada consta"', () => {
    const trava = (texto: string) => travaDaConferencia(estranha, NADA, false, texto, []);
    expect(trava('')).toBe('Escreva o que você conferiu em Serasa.');
    expect(trava('Pedi outro, chega amanhã.')).toBeNull();
  });
  it('quem decide a compra vê o aviso, e o bloco não fica "em ordem"', () => {
    const parecer = { texto: linhaDaConferencia(estranha, NADA), data: '2026-12-31T10:00:00Z' };
    expect(conferenciaNoResumo(estranha, parecer)).toEqual({
      linhas: [
        'Conferência dos arquivos: nada consta em Cível do TJ e Serasa',
        'Serasa: Venceu em 01/12/2026',
      ],
      falta: true,
    });
  });
});

describe('travaDaConferencia', () => {
  const trava = (r: Conferencia | null, comRestricao = false, texto = '') =>
    travaDaConferencia(LISTA, r, comRestricao, texto, []);

  it('sem resposta não vai, nem "Com restrição"', () => {
    expect(trava(null)).toMatch(/^Abra os arquivos e responda/);
    expect(trava(null, true, 'Tem dívida')).toMatch(/^Abra os arquivos e responda/);
  });

  it('nada consta: vai, com ou sem restrição', () => {
    expect(trava(NADA)).toBeNull();
    expect(trava(NADA, true, 'O nome diverge do RG')).toBeNull();
  });

  it('apareceu no Serasa: só "Com restrição", e contando o que é', () => {
    expect(trava(NO_SERASA, false, 'É pouca coisa')).toMatch(
      /processo em Serasa\. Marque "Com restrição"/,
    );
    expect(trava(NO_SERASA, true)).toBe('Conte o que apareceu em Serasa.');
    expect(trava(NO_SERASA, true, 'Dívida no banco')).toBeNull();
  });

  it('a pendência que a plataforma escreveu não explica o Serasa', () => {
    const situacao = situacaoDasCertidoes({
      consultas: [trabalhista({ resultado: 'pendencia', resumo: 'Consta 1 processo.' })],
      arquivos: [arq('certidao_trabalhista', 'pdf-do-orgao')],
      hojeIso: HOJE,
      diaIso: HOJE,
      uf: 'AL',
    });
    const comTexto = (t: string) => travaDaConferencia(LISTA, NO_SERASA, true, t, situacao);
    expect(comTexto('Trabalhista: Consta 1 processo.')).toBe('Conte o que apareceu em Serasa.');
    expect(comTexto('Trabalhista: Consta 1 processo.\nE dívida no banco')).toBeNull();
  });

  it('texto sobre outra coisa não serve: falta contar o que há no Serasa', () => {
    const conferi = 'Conferi a cível: é outra pessoa com o mesmo nome';
    const aberto = pedirExplicacao(conferi, LISTA, NO_SERASA, []);
    expect(aberto).toBe(`${conferi}\nSerasa: `);
    expect(trava(NO_SERASA, true, aberto)).toBe('Conte o que apareceu em Serasa.');
    expect(trava(NO_SERASA, true, `${aberto}deve no banco`)).toBeNull();
    expect(trava(NO_SERASA, true, `${aberto}\nDeve no banco`)).toBeNull();
  });

  it.each([
    'Serasa com dívida no Banco X',
    'serasa: dívida de R$ 4.300 no Banco X',
    '- Serasa: deve R$ 4.300',
    'SERASA - R$ 4.300,00 no Banco X S.A.',
  ])('já tinha contado antes de marcar: "%s" vale', (texto) => {
    expect(pedirExplicacao(texto, LISTA, NO_SERASA, [])).toBe(texto);
    expect(trava(NO_SERASA, true, `${texto}\nSerasa: `)).toBeNull();
  });

  it('"Serasa ok" não conta que dívida é', () => {
    const aberto = pedirExplicacao('Serasa ok', LISTA, NO_SERASA, []);
    expect(aberto).toBe('Serasa ok\nSerasa: ');
    expect(trava(NO_SERASA, true, aberto)).toBe('Conte o que apareceu em Serasa.');
  });

  it('a pendência do órgão que chega depois não explica o Serasa', () => {
    const situacao = situacaoDasCertidoes({
      consultas: [trabalhista({ resultado: 'pendencia', resumo: 'Consta 1 processo.' })],
      arquivos: [arq('certidao_trabalhista', 'pdf-do-orgao')],
      hojeIso: HOJE,
      diaIso: HOJE,
      uf: 'AL',
    });
    const texto = 'Serasa:\nTrabalhista: Consta 1 processo.';
    const comTexto = (t: string) => travaDaConferencia(LISTA, NO_SERASA, true, t, situacao);
    expect(comTexto(texto)).toBe('Conte o que apareceu em Serasa.');
    expect(comTexto(texto.replace('Serasa:', 'Serasa: deve no banco'))).toBeNull();
    // Nem conta como a explicação da própria, se anexaram outra à mão.
    const comTrabalhista = [...LISTA, item('trabalhista', 'Trabalhista')];
    const marcou = { arquivos: [], comProblema: ['trabalhista'] };
    expect(
      pedirExplicacao('Trabalhista: Consta 1 processo.', comTrabalhista, marcou, situacao),
    ).toBe('Trabalhista: Consta 1 processo.\nTrabalhista: ');
  });

  it('a marcada saiu da lista: não vira "nada consta" na que sobrou', () => {
    const marcou = { arquivos: [...TODOS, 'x'], comProblema: ['trabalhista'] };
    expect(respostaValeAinda(LISTA, marcou)).toBe(false);
    expect(trava(marcou, true, 'Trabalhista: 1 processo')).toMatch(/^Os arquivos mudaram/);
    // E a linha dela, em branco, sai da caixa quando a pessoa responde.
    expect(pedirExplicacao('Trabalhista: ', LISTA, NADA, [])).toBe('');
  });

  it('duas marcadas: uma explicada não vale pela outra', () => {
    const duas = { arquivos: TODOS, comProblema: LISTA.map((c) => c.chave) };
    const aberto = pedirExplicacao('', LISTA, duas, []);
    expect(aberto).toBe('Cível do TJ: \nSerasa: ');
    expect(trava(duas, true, aberto)).toBe('Conte o que apareceu em Cível do TJ e Serasa.');
    expect(trava(duas, true, `${aberto}deve no banco`)).toBe(
      'Conte o que apareceu em Cível do TJ.',
    );
  });

  it('chegou arquivo depois da resposta: responde de novo', () => {
    const antes = { arquivos: ['doc-serasa'], comProblema: [] };
    expect(respostaValeAinda(LISTA, antes)).toBe(false);
    expect(trava(antes)).toMatch(/^Os arquivos mudaram/);
    // Apagar um arquivo não desfaz a resposta.
    expect(respostaValeAinda(LISTA.slice(1), NADA)).toBe(true);
  });

  it('nada para conferir: não trava', () => {
    expect(travaDaConferencia([], null, false, '', [])).toBeNull();
  });
});

describe('pedirExplicacao', () => {
  it('desmarcou: tira a linha em branco, mas não o que a pessoa escreveu', () => {
    expect(pedirExplicacao('Serasa: ', LISTA, NADA, [])).toBe('');
    expect(pedirExplicacao('O nome diverge\nSerasa: ', LISTA, null, [])).toBe('O nome diverge');
    expect(pedirExplicacao('Serasa: deve no banco', LISTA, null, [])).toBe('Serasa: deve no banco');
  });
  it('já tem a linha: não põe outra', () => {
    const texto = 'Serasa: deve no banco';
    expect(pedirExplicacao(texto, LISTA, NO_SERASA, [])).toBe(texto);
    const [civel] = LISTA;
    const duas = { arquivos: TODOS, comProblema: [civel.chave, 'serasa'] };
    expect(pedirExplicacao('Serasa: ', LISTA, duas, [])).toBe('Serasa: \nCível do TJ: ');
  });
});

describe('conferenciaRecebida', () => {
  it.each([undefined, null, 'x', {}, { arquivos: 'a', comProblema: [] }, { arquivos: [] }])(
    '%j não é resposta',
    (v) => expect(conferenciaRecebida(v)).toBeNull(),
  );
  it('no formato certo, passa', () => expect(conferenciaRecebida(NO_SERASA)).toEqual(NO_SERASA));
});

describe('a linha no parecer', () => {
  it('conta onde apareceu e onde nada consta', () => {
    expect(linhaDaConferencia(LISTA, NADA)).toBe(
      'Conferência dos arquivos: nada consta em Cível do TJ e Serasa.',
    );
    expect(linhaDaConferencia(LISTA, NO_SERASA)).toBe(
      'Conferência dos arquivos: apareceu dívida ou processo em Serasa; nada consta em Cível do TJ.',
    );
    expect(linhaDaConferencia([], NADA)).toBe('');
  });

  it('sai inteira do texto, no parecer fiscal e no meio do parecer de investimento', () => {
    const linha = linhaDaConferencia(LISTA, NO_SERASA);
    expect(semConferencia(`Com restrição: dívida no banco\n${linha}`)).toBe(
      'Com restrição: dívida no banco',
    );
    expect(semConferencia(`Fiscal: Sem restrição. ${linha} Documentos completos.\n\nFim`)).toBe(
      'Fiscal: Sem restrição. Documentos completos.\n\nFim',
    );
    // O Renato completou a linha com um valor.
    expect(
      semConferencia(
        'Fiscal: Com restrição. Conferência dos arquivos: apareceu dívida em Serasa (R$ 3.200,00 no Banco X S.A. em 2024); nada consta em Cível do TJ. Documentos completos.',
      ),
    ).toBe('Fiscal: Com restrição. Documentos completos.');
    expect(
      semConferencia(
        'Conferência dos arquivos: apareceu dívida em Serasa (Banco X S.A. Valor R$ 4.300); nada consta em Cível do TJ. Documentos completos.',
      ),
    ).toBe('Documentos completos.');
    expect(semConferencia('Sem restrição.')).toBe('Sem restrição.');
    expect(semConferencia('Conferência dos arquivos: tudo certo')).toBe('');
  });
});

describe('conferenciaNoResumo', () => {
  const as = (hora: string) => `2026-12-28T${hora}:00Z`;
  const parecer = (texto: string) => ({ texto, data: as('11:00') });

  it('respondida: mostra a resposta e não falta nada', () => {
    expect(conferenciaNoResumo(LISTA, parecer(`Ok\n${linhaDaConferencia(LISTA, NADA)}`))).toEqual({
      linhas: ['Conferência dos arquivos: nada consta em Cível do TJ e Serasa'],
      falta: false,
    });
  });

  it('ninguém respondeu: falta, dizendo quais', () => {
    expect(conferenciaNoResumo(LISTA, parecer('Sem restrição.'))).toEqual({
      linhas: [
        'Conferência dos arquivos: ninguém disse se tem dívida ou processo em Cível do TJ e Serasa',
      ],
      falta: true,
    });
  });

  it('trocaram o arquivo depois do parecer: falta conferir esse', () => {
    const trocado = [LISTA[0], item('serasa', 'Serasa', as('15:00'))];
    const r = conferenciaNoResumo(trocado, parecer(linhaDaConferencia(LISTA, NADA)));
    expect(r.falta).toBe(true);
    expect(r.linhas[1]).toMatch(/chegou depois da análise fiscal e ninguém conferiu: Serasa$/);
  });

  it('nada para conferir: nenhuma linha', () => {
    expect(conferenciaNoResumo([], parecer('Sem restrição.'))).toEqual({
      linhas: [],
      falta: false,
    });
  });
});
