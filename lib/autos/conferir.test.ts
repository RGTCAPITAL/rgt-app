import { expect, it } from 'vitest';
import { conferirParecer } from './conferir';
import type { Pagina } from './paginas';
import { TEMAS, type ParecerIA } from './schema';

const NUMERO = '08001234520164058000';
const dentro: Pagina[] = [
  {
    arquivo: 1,
    pagina: 1,
    imagem: false,
    texto: 'Processo 0800123-45.2016.4.05.8000. HOMOLOGO os',
  },
  {
    arquivo: 1,
    pagina: 2,
    imagem: false,
    texto: 'cálculos da contadoria no valor de R$ 368.450,27.',
  },
  { arquivo: 1, pagina: 3, imagem: true, texto: '' },
];
const ia = (extra: Partial<ParecerIA> = {}): ParecerIA => ({
  recomendacao: 'comprar',
  confianca: 'alta',
  resumo: 'r',
  credor: 'c',
  devedor: 'INSS',
  valor_do_credor: 1,
  valor_data: '',
  pontos: TEMAS.map((t) => ({ tema: t.key, situacao: 'ok', texto: 't', provas: [] })),
  falta: [],
  parecer: 'p',
  ...extra,
});
const ctx = { numero: NUMERO, dentro, fora: [] as Pagina[], arquivos: 1 };
const com = (tema: string, x: object) =>
  ia({ pontos: ia().pontos.map((p) => (p.tema === tema ? { ...p, ...x } : p)) });

it('tudo certo: passa sem aviso', () => {
  expect(conferirParecer(ia(), ctx)).toMatchObject({ recomendacao: 'comprar', avisos: [] });
});

it('confere cada trecho na página: certo, entre duas páginas, inventado e digitalizado', () => {
  const prova = (pagina: number, trecho: string) => ({ arquivo: 1, pagina, trecho });
  const r = conferirParecer(
    com('calculo', {
      provas: [
        prova(2, 'no valor de R$ 368.450,27'),
        prova(1, 'HOMOLOGO os cálculos da contadoria'),
        prova(1, 'HOMOLOGO o valor de R$ 999.999,99'),
        prova(3, 'cessão de 50%'),
        prova(77, 'HOMOLOGO os'),
      ],
    }),
    ctx,
  );
  const calculo = r.pontos.find((p) => p.tema === 'calculo')!;
  expect(calculo.provas.map((p) => p.confere)).toEqual([true, true, false, null, false]);
  expect(r.avisos).toEqual([expect.stringContaining('2 trechos citados')]);
});

it('recomenda comprar com ponto que impede, ou sem saber de quem é: vira conferir', () => {
  const r = conferirParecer(com('cessao', { situacao: 'problema' }), ctx);
  expect(r.recomendacao).toBe('conferir');
  expect(r.avisos[0]).toContain('venda anterior do crédito');
  expect(conferirParecer(com('titularidade', { situacao: 'nao_consta' }), ctx).recomendacao).toBe(
    'conferir',
  );
  // Falta de peça num ponto menor não derruba.
  expect(conferirParecer(com('representacao', { situacao: 'nao_consta' }), ctx).recomendacao).toBe(
    'comprar',
  );
});

it('ponto que a IA pulou aparece como não tratado', () => {
  const r = conferirParecer(ia({ pontos: [] }), ctx);
  expect(r.pontos).toHaveLength(TEMAS.length);
  expect(r.pontos.every((p) => p.situacao === 'nao_consta')).toBe(true);
  expect(r.recomendacao).toBe('conferir');
});

it('avisa de autos trocados e das páginas sem leitura', () => {
  const r = conferirParecer(ia(), { ...ctx, numero: '1'.repeat(20), fora: [dentro[1]] });
  expect(r.avisos.join(' ')).toMatch(/não aparece no texto dos autos.*digitalizadas/);
  expect(r.avisos.join(' ')).toMatch(/ficaram sem leitura: páginas 2/);
});
