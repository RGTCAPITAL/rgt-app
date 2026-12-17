import { describe, expect, it } from 'vitest';
import type { Publicacao } from '@/lib/djen/types';
import { aplicarFreios, limparTexto, montarPublicacoes, trechoConfere } from './freios';
import { decisaoIASchema, type DecisaoIA } from './schema';

const LIDO =
  'Expeça-se o precatório em favor da parte autora, no valor homologado. Intime-se o Estado.';

const bom = (extra: Partial<DecisaoIA> = {}): DecisaoIA => ({
  decisao: 'BOM',
  confianca: 'alta',
  motivo_em_uma_frase: 'Precatório expedido.',
  fase: 'expedido',
  tipo: 'precatorio',
  credor: 'Pessoa de Teste',
  outros_credores: [],
  devedor: 'Estado de Teste',
  esfera: 'estadual',
  duvidas: [],
  provas: [{ trecho: 'Expeça-se o precatório em favor da parte autora', data: '2026-12-01' }],
  pendencias: [],
  quem_resolve: 'nada',
  gancho_para_ligacao: 'Espera na fila.',
  valor_do_credor: 0,
  ...extra,
});

describe('limparTexto', () => {
  it('tira HTML, traduz acento e esconde CPF', () => {
    expect(limparTexto('<style>a{}</style><p>A&Ccedil;&Atilde;O&nbsp;de 111.222.333-44</p>')).toBe(
      'AÇÃO de [CPF oculto]',
    );
  });
});

describe('trechoConfere', () => {
  it('ignora maiúscula e pontuação e aceita corte com reticências', () => {
    expect(trechoConfere('EXPEÇA-SE o precatório [...] no valor homologado', LIDO)).toBe(true);
  });
  it('recusa trecho inventado ou vazio', () => {
    expect(trechoConfere('crédito cedido ao fundo', LIDO)).toBe(false);
    expect(trechoConfere('...', LIDO)).toBe(false);
  });
});

describe('aplicarFreios', () => {
  it('mantém o BOM com prova que existe', () => {
    const r = aplicarFreios(bom(), LIDO);
    expect(r.decisao).toBe('BOM');
    expect(r.provas[0]!.confere).toBe(true);
  });

  it.each([
    ['sem prova', { provas: [] }],
    ['prova inventada', { provas: [{ trecho: 'isso não está lá', data: '' }] }],
    ['dívida de município', { esfera: 'municipal' as const }],
    ['RPV', { tipo: 'rpv' as const }],
    ['sem devedor', { devedor: ' ' }],
    ['dúvida que mata', { pendencias: ['Se for só do advogado, não serve.'] }],
  ])('BOM vira CONFERIR: %s', (_, extra) => {
    const r = aplicarFreios(bom(extra), LIDO);
    expect(r.decisao).toBe('CONFERIR');
    expect(r.quem_resolve).toBe('juridico');
    expect(r.gancho_para_ligacao).toBe('');
    expect(r.pendencias.length).toBeGreaterThan(0);
  });

  it('não descarta com prova inventada', () => {
    const r = aplicarFreios(
      bom({ decisao: 'DESCARTAR', provas: [{ trecho: 'cedido ao fundo', data: '' }] }),
      LIDO,
    );
    expect(r.decisao).toBe('CONFERIR');
  });

  it('descarta dívida de município quando a prova existe', () => {
    expect(aplicarFreios(bom({ decisao: 'DESCARTAR', esfera: 'municipal' }), LIDO).decisao).toBe(
      'DESCARTAR',
    );
  });
});

describe('montarPublicacoes', () => {
  const pub = (dia: string, texto: string) =>
    ({
      dataDisponibilizacao: dia,
      siglaTribunal: 'TJXX',
      orgao: { id: 1, nome: 'Vara' },
      classe: { codigo: '1', nome: 'Precatório' },
      tipoComunicacao: 'Intimação',
      destinatarios: [],
      advogados: [],
      texto,
    }) as unknown as Publicacao;

  it('põe a mais nova primeiro e junta repetidas', () => {
    const t = montarPublicacoes([
      pub('2026-01-01', 'velha'),
      pub('2026-12-01', 'nova'),
      pub('2026-12-01', 'nova'),
    ]);
    expect(t).toMatch(/^2 publicações distintas/);
    expect(t.indexOf('nova')).toBeLessThan(t.indexOf('velha'));
  });
  it('avisa quando não há nada', () => {
    expect(montarPublicacoes([])).toBe('Nenhuma publicação encontrada para esse número.');
  });
});

it('a decisão recusa campo a mais ou faltando', () => {
  expect(decisaoIASchema.safeParse(bom()).success).toBe(true);
  expect(decisaoIASchema.safeParse({ ...bom(), extra: 1 }).success).toBe(false);
  expect(decisaoIASchema.safeParse({ decisao: 'BOM' }).success).toBe(false);
});
