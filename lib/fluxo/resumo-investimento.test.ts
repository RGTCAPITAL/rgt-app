import { describe, expect, it } from 'vitest';
import type { SituacaoCertidao } from '@/lib/certidoes/situacao';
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

  describe('os arquivos que só uma pessoa lê', () => {
    const conferir = [
      {
        chave: 'serasa',
        nome: 'Serasa',
        arquivos: ['s1'],
        chegou: '2026-12-01T10:00:00Z',
        avisos: [],
      },
    ];
    const comTexto = (texto: string, chegou = conferir[0].chegou) =>
      montarResumoInvestimento({
        ...BASE,
        conferir: [{ ...conferir[0], chegou }],
        pareceres: [BASE.pareceres[0], { ...BASE.pareceres[1], texto }],
      });
    const NADA = 'Sem restrição.\nConferência dos arquivos: nada consta em Serasa.';

    it('conferidos: em ordem, com a resposta em uma linha só dela', () => {
      const { blocos, texto } = comTexto(NADA);
      expect(blocos[2]).toMatchObject({ situacao: 'ok' });
      expect(blocos[2].linhas.slice(0, 2)).toEqual([
        'Sem restrição.',
        'Conferência dos arquivos: nada consta em Serasa',
      ]);
      expect(texto).toContain(
        'Fiscal: Sem restrição. Conferência dos arquivos: nada consta em Serasa. Documentos',
      );
    });

    it('ninguém conferiu (parceiro externo): atenção, e diz qual', () => {
      const { blocos } = comTexto('Sem restrição.');
      expect(blocos[2].situacao).toBe('atencao');
      expect(blocos[2].linhas[1]).toMatch(/ninguém disse se tem dívida ou processo em Serasa$/);
    });

    it('trocaram o Serasa depois do parecer: atenção', () => {
      const { blocos } = comTexto(NADA, '2026-12-03T10:00:00Z');
      expect(blocos[2].situacao).toBe('atencao');
      expect(blocos[2].linhas[2]).toMatch(/ninguém conferiu: Serasa$/);
    });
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

describe('bloco Fiscal com as certidões puxadas', () => {
  const certidao = (c: Partial<SituacaoCertidao>): SituacaoCertidao => ({
    consulta: 'trabalhista',
    nome: 'Trabalhista',
    uf: 'AL',
    estado: 'limpa',
    motivo: 'Nada consta.',
    detalhes: [],
    validaAte: '2027-06-22',
    falha: null,
    soNoSite: null,
    site: null,
    falta: null,
    tinhaPendencia: false,
    noLugar: true,
    esperar: false,
    puxarDesde: null,
    problema: false,
    pedidaPor: null,
    desde: '2026-12-02T09:00:00Z',
    ...c,
  });
  const PENDENTE = certidao({ estado: 'pendencia', motivo: 'Consta 1 processo contra o credor.' });
  const fiscal = (d: Partial<DadosResumo>) => montarResumoInvestimento({ ...BASE, ...d }).blocos[2];

  it('todas limpas: em ordem, com o que respondeu e até quando vale', () => {
    const b = fiscal({ certidoes: [certidao({})] });
    expect(b.situacao).toBe('ok');
    expect(b.linhas.slice(2)).toEqual([
      'Nada consta em Trabalhista',
      'A primeira a vencer vale até 22/06/2027',
    ]);
  });

  it.each(['pendencia', 'conferir', 'vencida', 'outro_estado'] as const)(
    '%s nunca aparece em ordem, mesmo com o parecer aprovado',
    (estado) => {
      const b = fiscal({ certidoes: [certidao({}), certidao({ estado })] });
      expect(b.situacao).toBe('atencao');
    },
  );

  it('vencida que era para conferir: mostra a data e o motivo', () => {
    const motivo = 'A certidão saiu com outro nome.';
    const b = fiscal({
      certidoes: [certidao({ estado: 'vencida', validaAte: '2026-12-01', motivo })],
    });
    expect(b.linhas).toContain('Trabalhista: Venceu em 01/12/2026. A certidão saiu com outro nome');
  });

  it('só anexadas à mão: nada muda', () => {
    expect(fiscal({ certidoes: [certidao({ estado: 'anexada' })] })).toEqual(fiscal({}));
  });

  it('a pendência que o parecer já conta não se repete', () => {
    const [juridico, parecer] = BASE.pareceres;
    const texto = 'Com restrição: Trabalhista: Consta 1 processo contra o credor.';
    const jaConta = [juridico, { ...parecer, texto }];
    expect(fiscal({ certidoes: [PENDENTE], pareceres: jaConta }).linhas).toHaveLength(2);
    expect(fiscal({ certidoes: [PENDENTE] }).linhas).toContain(
      'Trabalhista: Consta 1 processo contra o credor',
    );
  });

  it('sem parecer fiscal, a resposta do órgão aparece do mesmo jeito', () => {
    const b = fiscal({ certidoes: [PENDENTE], pareceres: [] });
    expect(b.situacao).toBe('falta');
    expect(b.linhas).toContain('Trabalhista: Consta 1 processo contra o credor');
  });

  it('não deu para ler as respostas: atenção, e diz isso no texto-base', () => {
    const d = { ...BASE, certidoesSemLer: true };
    expect(fiscal(d).situacao).toBe('atencao');
    expect(montarResumoInvestimento(d).texto).toContain(
      'Não deu para ler as respostas das certidões. Atualize a página.',
    );
  });
});

describe('dados corrigidos depois do aceite', () => {
  const bloco = (d: Partial<DadosResumo>, titulo: string) => {
    const r = montarResumoInvestimento({ ...BASE, ...d });
    return { ...r.blocos.find((b) => b.titulo === titulo)!, texto: r.texto };
  };

  it('o valor corrigido chama atenção em Valores e não entra no texto do parecer', () => {
    const correcoes = ['Corrigido em 29/12/2026. Valor principal: estava R$ 1,00, fica R$ 2,00'];
    expect(bloco({}, 'Valores')).toMatchObject({ situacao: 'ok', avisos: [] });
    const v = bloco({ correcoes }, 'Valores');
    expect(v).toMatchObject({ situacao: 'atencao', avisos: correcoes });
    expect(v.texto).toBe(montarResumoInvestimento(BASE).texto);
  });

  it('parecer jurídico de antes de a operação voltar ao jurídico chama atenção', () => {
    const parecer = BASE.pareceres.find((p) => p.tipo === 'juridico')!;
    const em = (ms: number) => new Date(Date.parse(parecer.data) + ms).toISOString();
    expect(bloco({ foiAoJuridicoEm: em(-60_000) }, 'Jurídico').situacao).toBe('ok');
    expect(bloco({ foiAoJuridicoEm: em(60_000) }, 'Jurídico')).toMatchObject({
      situacao: 'atencao',
      avisos: ['A operação voltou ao jurídico depois deste parecer.'],
      texto: montarResumoInvestimento(BASE).texto,
    });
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
