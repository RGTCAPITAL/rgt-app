import { describe, expect, it } from 'vitest';
import {
  colunasMudadas,
  montarLinha,
  mudancasDaLinha,
  passosDaOperacao,
  type LinhaOperacao,
} from './linha';

const op: LinhaOperacao = {
  numero_processo: '00012345620208020001',
  tipo: 'precatorio',
  esfera: 'estadual',
  natureza: 'alimentar',
  especie: 'credito_total',
  tribunal: 'TJAL - Tribunal de Justiça de Alagoas',
  ente_devedor_id: 'ente-al',
  valor_total: 120_000.55,
  valor_principal: 100_000.5,
  valor_juros: 20_000.05,
  valor_selic: null,
  retencao_honorarios_pct: 12.5,
  percentual_aquisicao: 100,
  pss_ativo: true,
  pss_pct: 11,
  previdencia_orgao: 'AL Previdência',
  rra_ativo: true,
  rra_meses: 0,
  data_base: '2024-03-15',
  indice_correcao: null,
  data_autuacao: null,
  data_expedicao_oficio: '2025-06-10',
  loa: 2027,
  cedente_nome: 'CREDORA TESTE',
  cedente_cpf: '52998224725',
  observacoes: null,
};
const ida = (mudar: Partial<LinhaOperacao> = {}) => {
  const f = passosDaOperacao({ ...op, ...mudar });
  return montarLinha(f.s1, f.s2);
};
const entes: Record<string, string> = { 'ente-al': 'Estado de Alagoas', 'ente-uniao': 'União' };
const lista = (depois: LinhaOperacao, antes = ida()) =>
  mudancasDaLinha(antes, depois, (id) => entes[id]);

describe('passosDaOperacao e montarLinha', () => {
  it('ida e volta guarda os centavos, a vírgula do percentual e o zero', () => {
    const f = passosDaOperacao(op);
    expect(f.s2).toMatchObject({
      valor_principal: '100.000,50',
      valor_juros: '20.000,05',
      valor_selic: '',
      retencao_honorarios_pct: '12,5',
      rra_meses: '0',
    });
    expect(ida()).toMatchObject({
      valor_principal: 100_000.5,
      valor_juros: 20_000.05,
      valor_selic: null,
      retencao_honorarios_pct: 12.5,
      pss_pct: 11,
      rra_meses: 0,
      loa: 2027,
      indice_correcao: null,
      cedente_cpf: '52998224725',
    });
  });

  it('operação antiga sem valores e sem ente não vira zero', () => {
    expect(
      ida({ valor_principal: null, valor_juros: null, ente_devedor_id: null, loa: null }),
    ).toMatchObject({ valor_principal: null, valor_juros: null, ente_devedor_id: null, loa: null });
  });

  it('sem ofício, a Selic em branco é gravada como zero', () => {
    expect(ida({ tipo: 'pre_precatorio' }).valor_selic).toBe(0);
  });
});

describe('o que mudou', () => {
  it('nada mudou: a máscara do número e as maiúsculas do nome não contam', () => {
    expect(colunasMudadas(ida(), ida())).toEqual({});
    expect(lista(ida())).toEqual([]);
  });

  it('mostra como a pessoa lê, e grava também o total', () => {
    const depois = ida({ valor_principal: 90_000, ente_devedor_id: 'ente-uniao', loa: null });
    expect(
      lista(depois).map((m) => `${m.rotulo}: ${m.estava} > ${m.fica}`.replace(/\u00a0/g, ' ')),
    ).toEqual([
      'Ente devedor: Estado de Alagoas > União',
      'LOA estimada: 2027 > —',
      'Valor principal: R$ 100.000,50 > R$ 90.000,00',
    ]);
    expect(colunasMudadas(ida(), depois)).toEqual({
      ente_devedor_id: 'ente-uniao',
      loa: null,
      valor_principal: 90_000,
      valor_total: 110_000.05,
    });
  });

  it('trocar o tipo troca a Selic vazia por zero no banco, sem aparecer na lista', () => {
    const depois = ida({ tipo: 'pre_precatorio' });
    expect(lista(depois).map((m) => m.rotulo)).toEqual(['Tipo de ativo']);
    expect(colunasMudadas(ida(), depois)).toEqual({ tipo: 'pre_precatorio', valor_selic: 0 });
  });

  it('desligar a previdência apaga o percentual e o órgão', () => {
    const f = passosDaOperacao(op);
    const depois = montarLinha(f.s1, { ...f.s2, pss_ativo: false });
    expect(lista(depois)).toEqual([
      { rotulo: 'Previdência do servidor', estava: '11%', fica: 'não tem' },
      { rotulo: 'Órgão da previdência', estava: 'AL Previdência', fica: '—' },
    ]);
  });

  it('número pela metade, enquanto a pessoa digita, não aparece como NaN', () => {
    const f = passosDaOperacao(op);
    const depois = montarLinha(
      { ...f.s1, loa: '20x' },
      { ...f.s2, retencao_honorarios_pct: 'x', rra_meses: 'x', valor_juros: 'x', pss_pct: 'x' },
    );
    expect(JSON.stringify(lista(depois))).not.toContain('NaN');
  });
});
