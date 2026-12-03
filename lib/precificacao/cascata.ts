/**
 * A cascata: do valor do ofício até o líquido disponível.
 *
 * Esta é a conta que o Renato faz no Excel hoje. Ela existe como função pura
 * pra rodar igual no servidor (ao gravar) e no cliente (ao digitar), sem
 * chance de a tela divergir do que foi salvo.
 *
 * REGRA QUE ORIENTA O MÓDULO: nenhuma linha exibe número que não foi lido do
 * ofício ou digitado por uma pessoa. "Falta" é um estado nomeado, não um zero
 * silencioso. Assumir 11% de PSS porque é o padrão da lei produz um total que
 * parece exato e está errado — e é exatamente o tipo de erro que só aparece
 * depois da proposta enviada.
 *
 * O deságio NÃO mora aqui. A cascata vai até o líquido disponível, que é
 * norma (Res. CJF 983/2026 art. 22). O deságio é decisão comercial da RGT e
 * depende de parâmetros que o Renato define.
 */

import { calcularIr } from './ir';
import type { Regime } from './regimes';
import type { Bloqueio, EntradaCascata, LinhaCascata, ResultadoCascata } from './tipos';

/** Como cada regime aparece na conta, com a norma que o manda existir. */
const ROTULO_REGIME: Record<Regime, { rotulo: string; norma: string }> = {
  ipca_e_juros: {
    rotulo: 'Correção IPCA-E e juros de mora (poupança)',
    norma: 'Res. CNJ 303/2019, art. 21-A; Lei 9.494/97, art. 1º-F',
  },
  tr_juros: { rotulo: 'Correção TR e juros de mora', norma: 'Res. CNJ 303/2019, art. 21-A §3º' },
  tr_graca: {
    rotulo: 'Correção TR, período de graça (sem juros)',
    norma: 'Res. CNJ 303/2019, art. 21-A §5º',
  },
  ipca_e_graca: {
    rotulo: 'Correção IPCA-E, período de graça (sem juros)',
    norma: 'Res. CNJ 303/2019, art. 21-A §5º',
  },
  selic: { rotulo: 'Correção pela Selic', norma: 'EC 113/2021; Res. CNJ 303/2019, art. 21' },
  ipca_juros: {
    rotulo: 'Correção IPCA e juros de 2% a.a.',
    norma: 'EC 136/2025; Prov. CNJ 207/2025',
  },
  ipca_graca: {
    rotulo: 'Correção IPCA, período de graça (sem juros)',
    norma: 'Prov. CNJ 207/2025, art. 3º §3º',
  },
  selic_teto: { rotulo: 'Correção pela Selic (teto do mês)', norma: 'Prov. CNJ 207/2025' },
  selic_tributario: {
    rotulo: 'Correção pela Selic (tributário)',
    norma: 'Prov. CNJ 207/2025, art. 4º',
  },
};

/** Centavos. Dinheiro não carrega fração de centavo entre linhas. */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const NORMA_CESSAO = 'Res. CJF 983/2026, art. 22';
const NORMA_PSS = 'Lei 10.887/2004, art. 16-A';
const NORMA_RRA = 'Lei 7.713/88, art. 12-A';

function rotuloIndice(indice: string): string {
  const mapa: Record<string, string> = {
    selic: 'Selic',
    ipca: 'IPCA',
    ipca_15: 'IPCA-15',
    inpc: 'INPC',
    poupanca: 'Poupança',
    tr: 'TR',
  };
  return mapa[indice] ?? indice.toUpperCase();
}

/** '2024-02-16' → '02/2024' */
function mesAno(dataIso: string): string {
  const [ano, mes] = dataIso.split('-');
  return `${mes}/${ano}`;
}

export function montarCascata(entrada: EntradaCascata): ResultadoCascata {
  const { composicao, deducoes, tributacao, dataFinal, fatorCorrecao } = entrada;
  const linhas: LinhaCascata[] = [];
  const bloqueios: Bloqueio[] = [];

  // ---- Composição na data-base, exatamente como o ofício traz ----

  linhas.push({
    id: 'principal',
    grupo: 'data_base',
    rotulo: 'Principal',
    valor: composicao.principal,
    sinal: '+',
    origem: 'oficio',
    detalhe: `posição em ${mesAno(composicao.dataBase)}`,
  });

  linhas.push({
    id: 'juros',
    grupo: 'data_base',
    rotulo: 'Juros moratórios',
    valor: composicao.juros,
    sinal: '+',
    origem: 'oficio',
  });

  linhas.push({
    id: 'correcao-oficio',
    grupo: 'data_base',
    rotulo: `Correção até a data-base (${rotuloIndice(composicao.indice)})`,
    valor: composicao.correcao,
    sinal: '+',
    origem: 'oficio',
    detalhe: 'aplicada pelo tribunal no cálculo homologado',
  });

  const brutoDataBase = round2(composicao.principal + composicao.juros + composicao.correcao);

  linhas.push({
    id: 'bruto-data-base',
    grupo: 'data_base',
    rotulo: `Bruto em ${mesAno(composicao.dataBase)}`,
    valor: brutoDataBase,
    sinal: '=',
    origem: 'calculado',
    destaque: true,
  });

  // ---- Correção da data-base até hoje ----
  //
  // O ofício para na data do cálculo homologado. Entre aquela data e hoje o
  // crédito continuou corrigindo, e é esse pedaço que o motor de índices
  // calcula. Sem ele, a proposta sai sobre valor velho — no caso que serviu
  // de modelo, 20 meses de Selic a menos.

  let brutoAtualizado: number | null = null;
  const porRegime = entrada.correcaoPorRegime ?? null;

  if (porRegime) {
    porRegime.trechos.forEach((t, i) => {
      const r = ROTULO_REGIME[t.regime];
      linhas.push({
        id: `correcao-${i}`,
        grupo: 'atualizacao',
        rotulo: r.rotulo,
        valor: t.valor,
        sinal: '+',
        origem: 'calculado',
        detalhe:
          (t.meses === 1
            ? `${mesAno(t.de)} · 1 mês`
            : `${mesAno(t.de)} a ${mesAno(t.ate)} · ${t.meses} meses`) +
          (i === porRegime.trechos.length - 1 && porRegime.aviso ? ` · ${porRegime.aviso}` : ''),
        norma: r.norma,
      });
    });
    brutoAtualizado = round2(porRegime.total);
    linhas.push({
      id: 'bruto-atualizado',
      grupo: 'atualizacao',
      rotulo: `Bruto atualizado em ${mesAno(dataFinal)}`,
      valor: brutoAtualizado,
      sinal: '=',
      origem: 'calculado',
      destaque: true,
    });
  } else if (fatorCorrecao === null) {
    linhas.push({
      id: 'correcao-periodo',
      grupo: 'atualizacao',
      rotulo: `Correção de ${mesAno(composicao.dataBase)} até ${mesAno(dataFinal)}`,
      valor: null,
      sinal: '+',
      origem: 'falta',
      detalhe: `série ${rotuloIndice(composicao.indice)} indisponível para o período`,
    });
    bloqueios.push({
      campo: 'fatorCorrecao',
      mensagem: `Não foi possível corrigir de ${mesAno(composicao.dataBase)} até ${mesAno(dataFinal)}: a série ${rotuloIndice(composicao.indice)} não cobre todo o intervalo. Sincronize os índices antes de precificar.`,
      impedeTotal: true,
    });
  } else {
    const valorCorrecao = round2(brutoDataBase * fatorCorrecao - brutoDataBase);
    brutoAtualizado = round2(brutoDataBase * fatorCorrecao);

    linhas.push({
      id: 'correcao-periodo',
      grupo: 'atualizacao',
      rotulo: `Correção de ${mesAno(composicao.dataBase)} até ${mesAno(dataFinal)}`,
      valor: valorCorrecao,
      sinal: '+',
      origem: 'calculado',
      detalhe: `${rotuloIndice(composicao.indice)}, fator ${fatorCorrecao.toFixed(6)}`,
    });

    linhas.push({
      id: 'bruto-atualizado',
      grupo: 'atualizacao',
      rotulo: `Bruto atualizado em ${mesAno(dataFinal)}`,
      valor: brutoAtualizado,
      sinal: '=',
      origem: 'calculado',
      destaque: true,
    });
  }

  // ---- Deduções ----
  //
  // Cada uma sai do valor do credor. Honorários sucumbenciais NÃO entram
  // aqui: no ofício eles são beneficiário próprio e recebem direto do ente.

  let acumulado = brutoAtualizado;
  const descontar = (valor: number | null) => {
    if (acumulado !== null && valor !== null) acumulado = round2(acumulado - valor);
  };

  // Nome do desconto: PSS no federal, AL Previdência no Estado de Alagoas…
  // A lei citada (10.887/2004) é a da PSS; para outro órgão, sem norma.
  const nomePrev = entrada.rotuloPrevidencia ?? 'PSS';
  const rotuloPrev = nomePrev === 'PSS' ? 'Previdência (PSS)' : nomePrev;
  const normaPrev = nomePrev === 'PSS' ? NORMA_PSS : undefined;

  // PSS: o ofício entrega o valor pronto, apurado sobre o principal.
  if (!deducoes.pssIncide) {
    linhas.push({
      id: 'pss',
      grupo: 'deducoes',
      rotulo: rotuloPrev,
      valor: 0,
      sinal: '−',
      origem: 'oficio',
      detalhe: 'ofício informa que não incide',
      norma: normaPrev,
    });
  } else if (deducoes.pssValor === null) {
    linhas.push({
      id: 'pss',
      grupo: 'deducoes',
      rotulo: rotuloPrev,
      valor: null,
      sinal: '−',
      origem: 'falta',
      detalhe: 'ofício indica incidência mas o valor não foi informado',
      norma: normaPrev,
    });
    bloqueios.push({
      campo: 'pssValor',
      mensagem:
        'O ofício diz que incide Previdência Social mas o valor não foi preenchido. Ele aparece no bloco do beneficiário, como "Valor da Previdência Social".',
      impedeTotal: true,
    });
  } else {
    const pct =
      composicao.principal > 0
        ? ((deducoes.pssValor / composicao.principal) * 100).toFixed(1)
        : null;
    linhas.push({
      id: 'pss',
      grupo: 'deducoes',
      rotulo: rotuloPrev,
      valor: deducoes.pssValor,
      sinal: '−',
      origem: 'oficio',
      detalhe: pct ? `${pct}% sobre o principal` : undefined,
      norma: normaPrev,
    });
    descontar(deducoes.pssValor);
  }

  // Honorários contratuais: saem do credor, por contrato com o advogado.
  const honorariosValor =
    deducoes.honorariosContratuaisValor ??
    (deducoes.honorariosContratuaisPct !== null && brutoAtualizado !== null
      ? round2((brutoAtualizado * deducoes.honorariosContratuaisPct) / 100)
      : null);

  // Zero não vira linha, pela mesma razão dos gravames: linha zerada é
  // ruído que o olho precisa descartar ao conferir a conta.
  if (honorariosValor !== null && honorariosValor > 0) {
    linhas.push({
      id: 'honorarios-contratuais',
      grupo: 'deducoes',
      rotulo: 'Honorários contratuais',
      valor: honorariosValor,
      sinal: '−',
      origem: deducoes.honorariosContratuaisValor !== null ? 'digitado' : 'calculado',
      detalhe:
        deducoes.honorariosContratuaisValor === null && deducoes.honorariosContratuaisPct !== null
          ? `${deducoes.honorariosContratuaisPct}% sobre o bruto atualizado`
          : undefined,
    });
    descontar(honorariosValor);
  }

  // Gravames: reduzem o que está disponível pra cessão.
  const gravames: { id: string; rotulo: string; valor: number | null; campo: string }[] = [
    {
      id: 'cessao-anterior',
      rotulo: 'Cessão anterior averbada',
      valor: deducoes.cessaoAnterior,
      campo: 'cessaoAnterior',
    },
    { id: 'penhora', rotulo: 'Penhora / bloqueio', valor: deducoes.penhora, campo: 'penhora' },
    {
      id: 'compensacao',
      rotulo: 'Compensação tributária',
      valor: deducoes.compensacaoTributaria,
      campo: 'compensacaoTributaria',
    },
  ];

  for (const g of gravames) {
    if (g.valor === null || g.valor === 0) continue;
    linhas.push({
      id: g.id,
      grupo: 'deducoes',
      rotulo: g.rotulo,
      valor: g.valor,
      sinal: '−',
      origem: 'digitado',
      norma: g.id === 'cessao-anterior' ? NORMA_CESSAO : undefined,
    });
    descontar(g.valor);
  }

  // ---- Imposto de renda ----
  //
  // A base é o principal ATUALIZADO, não o total: juros de mora em verba
  // alimentar não são renda tributável (STF, Tema 808) e correção monetária
  // repõe poder de compra. Isso foi conferido contra um caso real da Lajedo,
  // onde só o principal reproduz o imposto que eles apuraram. Ver ir.ts.

  if (!tributacao.irIncide) {
    linhas.push({
      id: 'ir',
      grupo: 'deducoes',
      rotulo: 'Imposto de renda',
      valor: 0,
      sinal: '−',
      origem: 'oficio',
      detalhe: 'ofício não indica retenção de IR',
      norma: NORMA_RRA,
    });
  } else if (brutoAtualizado === null) {
    // Sem correção não há principal atualizado, e o IR dependeria de um
    // número que não existe. O bloqueio do fator já impede o total.
    linhas.push({
      id: 'ir',
      grupo: 'deducoes',
      rotulo: 'Imposto de renda',
      valor: null,
      sinal: '−',
      origem: 'falta',
      detalhe: 'depende do principal atualizado',
      norma: NORMA_RRA,
    });
  } else {
    const principalAtualizado = porRegime
      ? round2(porRegime.principalAtualizado)
      : round2(composicao.principal * (fatorCorrecao ?? 1));
    const ir = calcularIr({
      base: principalAtualizado,
      rraMeses: tributacao.rraMeses,
      modo: tributacao.modoAliquota,
      dataIso: dataFinal,
    });
    linhas.push({
      id: 'ir',
      grupo: 'deducoes',
      rotulo: 'Imposto de renda',
      valor: ir.valor,
      sinal: '−',
      origem: 'calculado',
      detalhe: ir.detalhe,
      norma: NORMA_RRA,
    });
    descontar(ir.valor);
  }
  const provisorio = bloqueios.some((b) => !b.impedeTotal);
  const impedido = bloqueios.some((b) => b.impedeTotal);
  const liquidoDisponivel = impedido ? null : acumulado;

  linhas.push({
    id: 'liquido',
    grupo: 'resultado',
    rotulo: provisorio ? 'Líquido disponível (antes do IR)' : 'Líquido disponível',
    valor: liquidoDisponivel,
    sinal: '=',
    origem: liquidoDisponivel === null ? 'falta' : 'calculado',
    detalhe: 'base sobre a qual incide o deságio',
    norma: NORMA_CESSAO,
    destaque: true,
  });

  // Peso de cada linha sobre o crédito atualizado. A Lajedo mostra isso em
  // toda linha e é o que deixa a conta legível sem calculadora: dá pra ver
  // que honorário levou 20% e imposto 6% batendo o olho.
  if (brutoAtualizado !== null && brutoAtualizado > 0) {
    for (const l of linhas) {
      if (l.valor === null) continue;
      l.percentualDoTotal = Math.round((l.valor / brutoAtualizado) * 10000) / 100;
    }
  }

  return { linhas, brutoAtualizado, liquidoDisponivel, provisorio, bloqueios };
}
