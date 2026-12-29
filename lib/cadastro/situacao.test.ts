import { describe, expect, it } from 'vitest';
import { SEM_RESPOSTA } from './ler-documento';
import { ERRO_PDF } from './preparar-arquivo';
import type { LeituraIA } from './schema';
import {
  contar,
  documentosQueALe,
  LENDO_VALE_MS,
  montarProposta,
  VOLTA_AMANHA,
  type Documento,
  type LinhaLeitura,
} from './situacao';

const NOME = 'Ana Teste Exemplo';
const CPF = '529.982.247-25';

const papel = (r: Partial<LeituraIA>): LeituraIA => ({
  tipo: 'rg',
  legivel: true,
  lado: 'frente',
  ano_emissao: '',
  anotacoes: [],
  pessoas: [{ id: 'p1', nomes: [NOME], trecho: `CPF ${CPF}`, cpf: CPF, papel: 'titular' }],
  itens: [],
  enderecos: [],
  contas: [],
  ...r,
});
const RG = papel({
  itens: [
    {
      pessoa: 'p1',
      campo: 'rg',
      valor: '12.345.678-9',
      trecho: 'REGISTRO GERAL 12.345.678-9',
      confianca: 'alta',
    },
  ],
});
const CASAMENTO = papel({ tipo: 'certidao_casamento', lado: 'frente' });

type Caso = { tipo: string; enviado?: string } & Partial<LinhaLeitura>;
/** Um documento por caso, na ordem. Sem `status`, nunca foi lido. */
function montar(casos: Caso[], formulario = {}) {
  const documentos: Documento[] = casos.map((c, i) => ({
    id: `d${i}`,
    tipo: c.tipo,
    storage_path: `op/d${i}.jpg`,
    uploaded_at: c.enviado ?? '2026-12-29T10:00:00Z',
  }));
  const linhas = new Map(
    casos.flatMap((c, i) => {
      const id = `d${i}`;
      const linha = {
        documento_id: id,
        resultado: null,
        escaneado: false,
        erro: null,
        custo_usd: 0,
        tentativas: 1,
        lido_em: '2026-12-29T10:05:00Z',
        ...c,
      };
      return c.status ? [[id, linha as LinhaLeitura] as const] : [];
    }),
  );
  return montarProposta({
    documentos,
    linhas,
    operacao: { nome: NOME, cpf: CPF },
    gravado: {},
    formulario,
    hoje: '2026-12-29',
  });
}
const erro = (tipo: string, texto: string | null, tentativas = 1): Caso => ({
  tipo,
  status: 'erro',
  erro: texto,
  tentativas,
});
const pronto = (tipo: string, resultado: unknown, enviado?: string): Caso => ({
  tipo,
  status: 'pronto',
  resultado,
  enviado,
});

describe('documentosQueALe', () => {
  const d = (tipo: string, storage_path: string) => ({
    id: storage_path,
    tipo,
    storage_path,
    uploaded_at: '',
  });

  it('só as cinco linhas da etapa 2', () => {
    const tipos = [
      'rg',
      'certidao_nascimento',
      'certidao_casamento',
      'comprovante_residencia',
      'comprovante_bancario',
    ];
    const fora = ['documento_conjuge', 'laudo_medico', 'diversos_cedente', 'oficio_requisitorio'];
    expect(
      documentosQueALe(
        'op',
        [...tipos, ...fora].map((t) => d(t, `op/${t}_1.jpg`)),
      ).map((x) => x.tipo),
    ).toEqual(tipos);
  });

  it.each([
    'outra/rg_1.jpg',
    'op/../outra/rg_1.jpg',
    'op/..%2Foutra%2Frg_1.jpg',
    'op/',
    'op2/rg.jpg',
  ])('caminho fora da pasta da operação não é lido: %s', (caminho) =>
    expect(documentosQueALe('op', [d('rg', caminho)])).toEqual([]),
  );
});

it('conta o que é novo, o que está lendo e o que já foi lido', () => {
  const agora = Date.parse('2026-12-29T12:00:00Z');
  const linha = (status: LinhaLeitura['status'], tentativas: number, haMs = 0) => ({
    status,
    tentativas,
    lido_em: new Date(agora - haMs).toISOString(),
  });
  const linhas = new Map(
    Object.entries({
      lendo: linha('lendo', 1),
      parou: linha('lendo', 1, LENDO_VALE_MS + 1),
      parouDuasVezes: linha('lendo', 2, LENDO_VALE_MS + 1),
      falhou: linha('erro', 1),
      falhouDuasVezes: linha('erro', 2),
      pronto: linha('pronto', 2),
    }),
  ) as unknown as Map<string, LinhaLeitura>;
  const documentos = ['nunca', ...linhas.keys()].map((id) => ({ id }) as Documento);
  expect(contar(documentos, linhas, agora)).toEqual({
    temArquivo: true,
    novos: 3, // nunca, parou, falhou
    lendo: 1,
    prontos: 1,
  });
});

describe('montarProposta', () => {
  it('a leitura pronta vira proposta', () => {
    const r = montar([pronto('rg', RG)]);
    expect(r.proposta.campos).toEqual({ rg: '12.345.678-9' });
    expect(r.falhas).toEqual([]);
  });

  it('IA fora do ar: uma frase só, mesmo com vários arquivos', () => {
    expect(
      montar([
        erro('rg', SEM_RESPOSTA),
        erro('comprovante_residencia', SEM_RESPOSTA),
        // O servidor caiu no meio.
        { tipo: 'certidao_nascimento', status: 'lendo' },
      ]).falhas,
    ).toEqual([{ documentoId: null, texto: 'A IA não respondeu. Tente de novo.' }]);
  });

  it('na segunda falha, diz qual documento é e pede outro arquivo', () => {
    expect(montar([erro('rg', SEM_RESPOSTA, 2)]).falhas).toEqual([
      {
        documentoId: 'd0',
        texto:
          'Documento de identificação: não deu para ler este arquivo. Envie outra foto ou um print.',
      },
    ]);
  });

  it('PDF que não abre: diz qual, já na primeira vez', () => {
    expect(montar([erro('comprovante_bancario', ERRO_PDF)]).falhas).toEqual([
      {
        documentoId: 'd0',
        texto: 'Comprovante do banco: não consegui abrir este PDF. Envie uma foto ou um print.',
      },
    ]);
  });

  it('chegou um arquivo bom depois da falha: ela some; se o bom é de antes, fica', () => {
    const ruim = erro('rg', ERRO_PDF);
    expect(montar([ruim, pronto('rg', RG, '2026-12-29T10:30:00Z')]).falhas).toEqual([]);
    expect(montar([pronto('rg', RG, '2026-12-29T09:00:00Z'), ruim]).falhas).toHaveLength(1);
  });

  it('com a parte dele já preenchida, a falha não aparece', () => {
    const conta = { banco: 'Banco Exemplo', agencia: '1', conta: '2' };
    expect(montar([erro('comprovante_bancario', ERRO_PDF)], conta).falhas).toEqual([]);
  });

  it('arquivo que ninguém mandou ler ainda não é falha', () => {
    expect(montar([{ tipo: 'rg' }])).toMatchObject({ falhas: [], proposta: { avisos: [] } });
  });

  it.each([
    ['falhou', erro('certidao_nascimento', SEM_RESPOSTA)],
    ['ficou para amanhã', erro('certidao_nascimento', VOLTA_AMANHA, 0)],
    ['não foi lido', { tipo: 'certidao_nascimento' }],
  ])('certidão com uma folha que %s não vira "casado": pergunta', (_, folha) => {
    const casamento = pronto('certidao_nascimento', CASAMENTO);
    expect(montar([casamento]).proposta.campos.estado_civil).toBe('casado');
    const r = montar([casamento, folha]);
    expect(r.proposta.campos).not.toHaveProperty('estado_civil');
    expect(r.proposta.pergunta).toMatchObject({ sugerido: null });
  });

  it('leitura gravada em outro formato não derruba a tela', () => {
    const r = montar([pronto('rg', { tipo: 'rg' })]);
    expect(r.proposta.campos).toEqual({});
    expect(r.falhas[0].texto).toMatch(/^Documento de identificação: não deu para ler/);
  });
});
