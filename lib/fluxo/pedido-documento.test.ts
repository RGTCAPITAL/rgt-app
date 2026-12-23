import { describe, expect, it } from 'vitest';
import {
  juntarPedido,
  labelDocumentoPedido,
  opcoesDocumentoPedido,
  rotuloSubir,
  separarPedido,
} from './pedido-documento';

const tipos = () => opcoesDocumentoPedido().flatMap((g) => g.itens.map((i) => i.tipo));

describe('opcoesDocumentoPedido', () => {
  it('um grupo por bloco da tela de documentos e "Outros" no fim', () => {
    expect(opcoesDocumentoPedido().map((g) => g.titulo)).toEqual([
      'Documentos do processo',
      'Documentos do cedente',
      'Certidões do cedente',
      'Outros',
    ]);
  });

  it('tem a certidão de nascimento e a de casamento, lado a lado', () => {
    const cedente = opcoesDocumentoPedido()[1]!.itens.map((i) => i.tipo);
    expect(cedente.slice(0, 2)).toEqual(['certidao_nascimento', 'certidao_casamento']);
  });

  it('não repete tipo e termina com "Outro"', () => {
    const t = tipos();
    expect(new Set(t).size).toBe(t.length);
    const todos = opcoesDocumentoPedido().flatMap((g) => g.itens);
    expect(todos.at(-1)).toEqual({ tipo: 'outro', label: 'Outro' });
  });

  it('traz a decisão judicial e o documento do cônjuge (só de casado)', () => {
    expect(tipos()).toContain('decisao_judicial');
    expect(tipos()).toContain('documento_conjuge');
  });
});

describe('juntarPedido / separarPedido', () => {
  it('ida e volta: o tipo escolhido volta igual e o texto sai limpo', () => {
    const junto = juntarPedido('  Falta a decisão da folha 183.  ', 'decisao_judicial');
    expect(junto).toBe('Falta a decisão da folha 183.\n\nDocumento pedido: Decisão judicial');
    expect(separarPedido(junto)).toEqual({
      texto: 'Falta a decisão da folha 183.',
      tipo: 'decisao_judicial',
      label: 'Decisão judicial',
    });
  });

  it('sem tipo, só o texto', () => {
    expect(juntarPedido('  falta o RG  ', null)).toBe('falta o RG');
    expect(juntarPedido('falta o RG', 'tipo_que_nao_existe')).toBe('falta o RG');
  });

  it('dois-pontos no meio do texto não confundem', () => {
    const junto = juntarPedido('Atenção: falta a folha 12.\nObs: urgente', 'certidao_trabalhista');
    expect(separarPedido(junto)).toEqual({
      texto: 'Atenção: falta a folha 12.\nObs: urgente',
      tipo: 'certidao_trabalhista',
      label: 'CND trabalhista',
    });
  });

  it('com o nome de quem pediu na frente (texto como vem da tarefa)', () => {
    const r = separarPedido(
      `Fulano Advogado: ${juntarPedido('falta a decisão', 'decisao_judicial')}`,
    );
    expect(r.texto).toBe('Fulano Advogado: falta a decisão');
    expect(r.tipo).toBe('decisao_judicial');
  });

  it('"Outro"', () => {
    const junto = juntarPedido('um laudo do perito', 'outro');
    expect(junto.endsWith('Documento pedido: Outro')).toBe(true);
    expect(separarPedido(junto)).toEqual({
      texto: 'um laudo do perito',
      tipo: 'outro',
      label: 'Outro',
    });
  });

  it('nome que não existe: tipo null, texto limpo', () => {
    expect(separarPedido('falta isso\n\nDocumento pedido: Papel inventado')).toEqual({
      texto: 'falta isso',
      tipo: null,
      label: 'Papel inventado',
    });
  });

  it('sem maiúscula e com espaço sobrando também acha', () => {
    expect(separarPedido('x\n\n  documento PEDIDO:   decisão JUDICIAL  ').tipo).toBe(
      'decisao_judicial',
    );
  });

  it('nome da lista antiga de tipos (reserva)', () => {
    expect(separarPedido('x\n\nDocumento pedido: Procuração')).toEqual({
      texto: 'x',
      tipo: 'procuracao',
      label: 'Procuração',
    });
    expect(separarPedido('x\n\nDocumento pedido: Dados Bancários').label).toBe('Dados bancários');
  });

  it('sem a linha: o texto inteiro e nenhum tipo', () => {
    expect(separarPedido('  falta a decisão da folha 183  ')).toEqual({
      texto: 'falta a decisão da folha 183',
      tipo: null,
      label: null,
    });
    expect(separarPedido(null)).toEqual({ texto: '', tipo: null, label: null });
  });

  it('pega a última linha quando há mais de uma', () => {
    const r = separarPedido(
      'Documento pedido: Serasa\nfalta mais\n\nDocumento pedido: Decisão judicial',
    );
    expect(r.tipo).toBe('decisao_judicial');
    expect(r.texto).toBe('Documento pedido: Serasa\nfalta mais');
  });
});

describe('labelDocumentoPedido', () => {
  it('lista da tela, reserva da lista antiga e tipo que não existe', () => {
    expect(labelDocumentoPedido('decisao_judicial')).toBe('Decisão judicial');
    expect(labelDocumentoPedido('outro')).toBe('Outro');
    expect(labelDocumentoPedido('rg')).toBe('Documento de identificação');
    expect(labelDocumentoPedido('cpf')).toBe('CPF');
    expect(labelDocumentoPedido('nao_existe')).toBeNull();
  });
});

describe('rotuloSubir', () => {
  it('frase comum começa com minúscula', () => {
    expect(rotuloSubir('Decisão judicial')).toBe('Subir decisão judicial');
    expect(rotuloSubir('Ofício requisitório')).toBe('Subir ofício requisitório');
  });

  it('sigla e nome próprio ficam como estão', () => {
    expect(rotuloSubir('CND trabalhista')).toBe('Subir CND trabalhista');
    expect(rotuloSubir('RG')).toBe('Subir RG');
    expect(rotuloSubir('Serasa')).toBe('Subir Serasa');
  });

  it('sem documento ou "Outro": genérico', () => {
    expect(rotuloSubir(null)).toBe('Subir documento');
    expect(rotuloSubir('Outro')).toBe('Subir documento');
    expect(rotuloSubir('  ')).toBe('Subir documento');
  });
});
