import { describe, expect, it } from 'vitest';
import { fecharConclusao, montarResumoInvestimento, type DadosResumo } from './resumo-investimento';

const BASE: DadosResumo = {
  cedente: 'Fulano de Tal',
  numeroProcesso: '0000000-00.2023.8.02.0001',
  tipo: 'precatorio',
  enteDevedor: 'Estado de Alagoas',
  esfera: 'Estadual',
  loa: 2027,
  dataExpedicaoOficio: '2026-01-26',
  valorOficio: 100000,
  valorAtualizado: 120000,
  liquido: 90000,
  competencia: '2026-12',
  preco: 45000,
  precoAceito: true,
  pareceres: [
    {
      tipo: 'juridico',
      decisao: 'aprovado',
      texto: 'Autos conferidos, sem penhora',
      autor: 'Robson',
      data: '2026-12-01T10:00:00Z',
    },
    {
      tipo: 'fiscal',
      decisao: 'aprovado',
      texto: 'Sem restrição.',
      autor: 'Roberta',
      data: '2026-12-02T10:00:00Z',
    },
  ],
  cedenteCompleto: true,
  certidoesCompletas: true,
};

describe('montarResumoInvestimento', () => {
  it('tudo em ordem: quatro blocos ok', () => {
    const { blocos } = montarResumoInvestimento(BASE);
    expect(blocos.map((b) => [b.titulo, b.situacao])).toEqual([
      ['Orçamento', 'ok'],
      ['Jurídico', 'ok'],
      ['Fiscal', 'ok'],
      ['Valores', 'ok'],
    ]);
  });

  it('orçamento: RPV aparece como RPV', () => {
    expect(montarResumoInvestimento({ ...BASE, tipo: 'rpv' }).blocos[0].linhas[0]).toBe(
      'RPV na LOA 2027',
    );
  });

  it('valores: preço e percentual do líquido', () => {
    const valores = montarResumoInvestimento(BASE).blocos[3];
    expect(valores.linhas[3]).toContain('Preço aceito pelo credor');
    expect(valores.linhas[3]).toContain('(50% do líquido)');
    expect(valores.linhas[1]).toContain('até 12/2026');
  });

  it('jurídico: usa o parecer mais recente e diz quem deu', () => {
    const r = montarResumoInvestimento({
      ...BASE,
      pareceres: [
        ...BASE.pareceres,
        {
          tipo: 'juridico',
          decisao: 'reprovado',
          texto: 'Penhora',
          autor: 'Robson',
          data: '2026-12-03T10:00:00Z',
        },
      ],
    }).blocos[1];
    expect(r.situacao).toBe('atencao');
    expect(r.linhas[0]).toBe('Não aprovado por Robson em 03/12/2026');
  });

  it('sem pareceres nem LOA: marca o que falta', () => {
    const { blocos } = montarResumoInvestimento({
      ...BASE,
      loa: null,
      pareceres: [],
      certidoesCompletas: false,
    });
    expect(blocos.map((b) => b.situacao)).toEqual(['falta', 'falta', 'falta', 'ok']);
    expect(blocos[2].linhas[1]).toContain('faltam certidões ou Serasa');
  });

  it('texto-base: um parágrafo por bloco e a conclusão em aberto', () => {
    const { texto } = montarResumoInvestimento(BASE);
    expect(texto).toContain('Parecer de investimento — Fulano de Tal');
    expect(texto).toContain(
      'Jurídico: Aprovado por Robson em 01/12/2026. Autos conferidos, sem penhora.',
    );
    expect(texto).not.toContain('..');
    expect(texto.trim().endsWith('Conclusão:')).toBe(true);
  });
});

describe('fecharConclusao', () => {
  const { texto } = montarResumoInvestimento(BASE);

  it('rascunho sem conclusão: entra a decisão do botão', () => {
    expect(fecharConclusao(texto, 'aprovado').endsWith('\nConclusão: compra aprovada.')).toBe(true);
    expect(fecharConclusao(texto.trim(), 'aprovado')).toBe(fecharConclusao(texto, 'aprovado'));
    expect(fecharConclusao(texto, 'reprovado').endsWith('\nConclusão: compra não aprovada.')).toBe(
      true,
    );
  });

  it('o resto do parecer não muda', () => {
    expect(fecharConclusao(texto, 'aprovado').startsWith(texto.trimEnd())).toBe(true);
  });

  it('conclusão escrita fica como está, na mesma linha ou na de baixo', () => {
    for (const t of [`${texto}comprar até R$ 45.000,00.`, `${texto}\nComprar.`]) {
      expect(fecharConclusao(t, 'aprovado')).toBe(t);
    }
  });

  it('texto sem a linha de conclusão no fim não ganha uma', () => {
    for (const t of ['', 'Preço bom.', 'Ver a Conclusão:']) {
      expect(fecharConclusao(t, 'aprovado')).toBe(t);
    }
  });
});
