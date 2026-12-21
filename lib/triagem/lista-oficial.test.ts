import { describe, expect, it } from 'vitest';
import { type LinhaDaLista, textoDaLista } from './lista-oficial';

const linha: LinhaDaLista = {
  fonte_lote: 'trt19_venc_2027',
  ente_devedor_nome: 'ESTADO DE ALAGOAS',
  natureza_credito: 'Alimentar',
  vencimento_ano: 2027,
  valor_face: 153671.43,
  numero_precatorio: '0000001-01.2025.5.19.0000',
  qtd_rps: 1,
  observacao: null,
};

describe('textoDaLista', () => {
  it('leva o valor com centavos, quem deve e o ano', () => {
    const t = textoDaLista(linha)!;
    expect(t).toContain('R$ 153.671,43');
    expect(t).toContain('ESTADO DE ALAGOAS');
    expect(t).toContain('Orçamento de 2027');
    expect(t).toContain('leia as desse número também');
  });
  it('processo que veio do Diário não tem lista', () => {
    expect(textoDaLista({ ...linha, fonte_lote: 'diario:2026-12-02' })).toBeUndefined();
  });
  it('vários precatórios: não dá valor de um credor e avisa para não somar', () => {
    const t = textoDaLista({
      ...linha,
      qtd_rps: 3,
      valor_face: null,
      observacao: 'Lista oficial: 3 precatórios neste processo.',
    })!;
    expect(t).not.toContain('Valor do precatório na lista');
    expect(t).toContain('Não some');
    expect(t).toContain('Lista oficial: 3');
  });
  it('observação escrita por uma pessoa não vai para a IA', () => {
    const t = textoDaLista({ ...linha, qtd_rps: 2, observacao: 'ligar para o fulano' })!;
    expect(t).not.toContain('fulano');
  });
});
