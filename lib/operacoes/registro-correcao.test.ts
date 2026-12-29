import { describe, expect, it } from 'vitest';
import {
  corrigidoDepoisDoPreco,
  escreverRegistro,
  semRegistros,
  somarRegistro,
} from './registro-correcao';

// 18:40 em UTC = 15:40 em Brasília.
const quando = new Date('2026-12-29T18:40:30Z');
const base = {
  quem: 'Beatriz Teste',
  quando,
  mudancas: [{ rotulo: 'Valor principal', estava: 'R$ 100.000,00', fica: 'R$ 120.000,55' }],
  motivo: 'número trocado\n\nno ofício',
};
const mantido = escreverRegistro({
  ...base,
  preco: { valor: 'R$ 80.000,10', situacao: 'mantido' },
});

describe('escreverRegistro', () => {
  it('diz quem, quando em Brasília, o que mudou, o preço e o motivo', () => {
    expect(
      escreverRegistro({ ...base, preco: { valor: 'R$\u00a080.000,10', situacao: 'apagado' } }),
    ).toBe(
      [
        'Dados corrigidos por Beatriz Teste em 29/12/2026 às 15:40',
        'Valor principal: estava R$ 100.000,00, fica R$ 120.000,55',
        'Preço apagado: R$ 80.000,10',
        'Motivo: número trocado no ofício',
      ].join('\n'),
    );
  });

  it('preço recusado, sem preço e sem nome', () => {
    expect(
      escreverRegistro({ ...base, preco: { valor: 'R$ 1,00', situacao: 'recusado' } }),
    ).toContain('Preço apagado: R$ 1,00, recusado pelo credor');
    expect(escreverRegistro({ ...base, quem: ' ' })).toMatch(/^Dados corrigidos por alguém da/);
    expect(escreverRegistro(base)).not.toContain('Preço');
  });

  it('observação comprida ou com parágrafos continua em uma linha só', () => {
    const r = escreverRegistro({
      ...base,
      mudancas: [{ rotulo: 'Observações', estava: 'a\n\nb', fica: 'x'.repeat(400) }],
    });
    expect(r.split('\n')).toHaveLength(3);
    expect(r.split('\n')[1]).toMatch(/^Observações: estava a b, fica x{158}…$/);
  });

  it('observação comprida que muda só no fim mostra o fim', () => {
    const comeco = 'Procurador do credor atende. '.repeat(8);
    const r = escreverRegistro({
      ...base,
      mudancas: [
        {
          rotulo: 'Observações',
          estava: `${comeco}Não aceita menos de 200 mil.`,
          fica: `${comeco}Tem procuração.`,
        },
      ],
    }).split('\n')[1];
    expect(r).toMatch(/estava ….+Não aceita menos de 200 mil\., fica ….+Tem procuração\.$/);
  });
});

describe('somar e esconder', () => {
  it('não apaga o que já estava escrito, e o parceiro externo só vê isso', () => {
    const obs = somarRegistro(
      somarRegistro('Voltou: falta o ofício.\n\nVer com a Bia.', mantido),
      mantido,
    );
    expect(obs.startsWith('Voltou: falta o ofício.\n\nVer com a Bia.\n\nDados corrigidos')).toBe(
      true,
    );
    expect(semRegistros(obs)).toBe('Voltou: falta o ofício.\n\nVer com a Bia.');
  });

  it('só registro vira nada; sem registro volta igual', () => {
    expect(somarRegistro(null, mantido)).toBe(mantido);
    expect(semRegistros(mantido)).toBeNull();
    expect(semRegistros('  Reaberta: engano \n\n\n ok')).toBe('  Reaberta: engano \n\n\n ok');
    expect(semRegistros(null)).toBeNull();
  });
});

describe('corrigidoDepoisDoPreco', () => {
  const h = (observacao: string | null) => ({ observacao });

  it('traz o que mudou, de qualquer etapa, com o que mais estiver escrito em volta', () => {
    expect(
      corrigidoDepoisDoPreco(
        [h(null), h(somarRegistro('Ok.', mantido)), h('Reaberta: engano')],
        '2026-12-20T12:00:00+00:00',
      ),
    ).toEqual([
      'Corrigido depois do aceite, em 29/12/2026:\nValor principal: estava R$ 100.000,00, fica R$ 120.000,55',
    ]);
  });

  it('preço refeito depois da correção já nasceu certo: não avisa', () => {
    expect(corrigidoDepoisDoPreco([h(mantido)], '2026-12-29T18:41:00+00:00')).toEqual([]);
    // No mesmo minuto não dá para saber: avisa.
    expect(corrigidoDepoisDoPreco([h(mantido)], '2026-12-29T18:40:59+00:00')).toHaveLength(1);
    expect(corrigidoDepoisDoPreco([h(mantido)], null)).toHaveLength(1);
  });

  it('correção que não mexeu na conta, ou que apagou o preço, não avisa', () => {
    const outras = [
      escreverRegistro(base),
      escreverRegistro({ ...base, preco: { valor: 'R$ 1,00', situacao: 'apagado' } }),
    ];
    expect(corrigidoDepoisDoPreco(outras.map(h), null)).toEqual([]);
  });
});
