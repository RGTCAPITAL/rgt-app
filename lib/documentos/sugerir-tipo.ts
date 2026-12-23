/**
 * "Enviar vários" (achado 18 do teste de 22/12): sugere o tipo do documento
 * pelo nome do arquivo.
 *
 * Só sugere quando o nome aponta para UM tipo. "certidao civel.pdf" pode ser a
 * estadual ou uma das federais: volta null e a tela pergunta. Certidão no lugar
 * errado engana quem analisa a compra; perguntar custa um clique.
 *
 * Puro: recebe o nome, devolve o tipo (enum `tipo_documento`) ou null.
 */

/** "CertidãoCívelTRF5_1ºGrau.pdf" → " certidao civel trf5 1o grau " */
function palavrasDoNome(nome: string): string {
  const texto = nome
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .normalize('NFKD') // separa os acentos e troca "º" por "o"
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/(\d)([A-Z])/g, '$1 $2')
    .replace(/([A-Z]{2,})([A-Z][a-z])/g, '$1 $2') // "CNDFederal"
    .toLowerCase()
    .replace(/([a-z]{4,})(\d)/g, '$1 $2') // "civel1" separa; "trf5" fica junto
    .replace(/(^|[^a-z])(rg|cpf|cnh|cnd)(\d)/g, '$1$2 $3')
    .replace(/(\d[oa]?)(grau|instancia)/g, '$1 $2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return ` ${texto} `;
}

/** Tira o que confunde: o CPF ou RG que só diz de quem é, e nomes de órgãos. */
function semRuido(texto: string): string {
  const limpo = texto
    .replace(/ (?:cpf|rg)(?= \d)(?: \d+)+(?= )/g, (t) =>
      t.replace(/\D/g, '').length >= 5 ? '' : t,
    )
    .replace(
      / (?:policia federal|caixa economica federal|distrito federal|uniao dos palmares|servidora? (?:public[oa] )?federal)(?= )/g,
      ' orgao',
    );
  // Nome que é só "CPF 123.456.789-00": o próprio documento.
  return limpo.trim() ? limpo : texto;
}

/** Documentos que não têm linha na tela, mas usam as mesmas palavras. */
const OUTRO_DOCUMENTO =
  'procuracao|proposta|cessao|escritura|matricula|imovel|imoveis|boleto|emprestimo|acordo|quitacao|' +
  'ficha|declaracao|divorcio|inventario|transito|municipal|municipais|prefeitura|municipio|iptu|iss|' +
  'fgts|crf|itr|rural|cadastral|eleitoral|orgao';

/** Peça do processo: "apelação cível TRF5" não é certidão. */
const PECA =
  'processo|autos|acao|acoes|apelacao|agravo|recurso|embargos|peticao|inicial|reclamacao|vara|' +
  'impugnacao|contestacao|requerimento|extrato|sentenca|acordao|decisao|\\d{7} \\d{2} \\d{4} \\d \\d{2} \\d{4}';

export function sugerirTipo(nome: string): string | null {
  const texto = semRuido(palavrasDoNome(nome));
  /** Alguma destas palavras inteiras aparece? */
  const tem = (padrao: string) => new RegExp(` (?:${padrao}) `).test(texto);

  if (tem(OUTRO_DOCUMENTO)) return null;

  const certidao = tem('certidao|certidoes|cert|cnd|cndt|cpen|negativa|positiva|nada consta');
  const justicaEstadual = tem('tj|tj[a-z]{2,3}|tribunal de justica|justica estadual');
  const justicaFederal = tem('trf|trf[1-6]|cjf|jf|jf[a-z]{2}|justica federal');
  const estadual = justicaEstadual || tem('estadual|estaduais');
  const federal = justicaFederal || tem('federal|federais');
  const conjuge = tem('conjuge|esposa|esposo|marido|companheira|companheiro');
  const terceiro = tem(
    'advogad[ao]s?|procurador|procuradora|testemunhas?|filh[ao]s?|herdeir[ao]s?|viuv[ao]',
  );
  const notaFiscal = tem('nota fiscal|notas fiscais|nf|nfe|nfse|nfs');

  // "1º e 2º grau", "1 grau e 2 grau", "grau 1": junta todos os números citados.
  const graus = [
    ...texto.matchAll(
      / ((?:(?:[12][oa]?|primeir[oa]|segund[oa]|e|ou) )+)(?:graus?|instancias?)(?= )/g,
    ),
    ...texto.matchAll(/ graus? ([12] )/g),
  ]
    .map((m) => ` ${m[1]}`)
    .join('');
  const grau1 = / (?:1[oa]?|primeir[oa]) /.test(graus);
  const grau2 = / (?:2[oa]?|segund[oa]) /.test(graus);

  const achados = new Set<string>();

  // Certidões. Peça do processo só passa se o nome também disser "certidão".
  if (tem('serasa')) achados.add('serasa');
  if (certidao || !tem(PECA)) {
    if (tem('cndt|trabalhistas?|tst')) achados.add('certidao_trabalhista');

    const criminal = tem('criminal|criminais|antecedentes');
    // "Civil" no lugar de "cível" só junto do tribunal: há a certidão civil do cartório.
    const civel =
      tem('civel|civeis') ||
      (certidao && (justicaEstadual || justicaFederal) && tem('civil|civis'));
    const execucaoFiscal =
      tem('execucao fiscal|execucoes fiscais') ||
      (certidao && justicaEstadual && !notaFiscal && tem('fiscal|fiscais'));

    if ((criminal || civel) && !estadual && !federal) return null;
    if (criminal && estadual) achados.add('certidao_criminal_tj');
    if (criminal && federal) achados.add('certidao_criminal_federal');
    if (civel && estadual) achados.add('certidao_civel_tj_estadual');
    if (civel && federal) {
      // Sem o grau, ou com os dois na mesma certidão: a pessoa escolhe.
      if (grau1 === grau2) return null;
      achados.add(grau1 ? 'certidao_civel_federal_1_grau' : 'certidao_civel_federal_2_grau');
    }
    if (execucaoFiscal) {
      // A lista só tem a do TJ; a federal não tem linha própria.
      if (federal) return null;
      achados.add('certidao_fiscal_tj');
    }

    // Tributos: Receita e SEFAZ. "CND TJAL" é do tribunal, não daqui.
    const doTribunal =
      criminal || civel || execucaoFiscal || justicaEstadual || justicaFederal || graus !== '';
    const tributos = tem('cnd|cpen|tributos?|tributari[ao]s?|debitos?|divida ativa');
    if (!doTribunal && !tem('cpf|inss') && (tributos || certidao)) {
      if (tem('receita|pgfn|rfb') || (tributos && (federal || tem('uniao'))))
        achados.add('cnd_tributos_federais');
      if (tem('sefaz') || (tributos && estadual)) achados.add('cnd_tributos_estaduais');
    }
  }

  // Cedente
  // "Nascimento" é sobrenome comum: só vale junto de "certidão" ou sozinho.
  if (
    !estadual &&
    !federal &&
    (tem('(?:certidao|cert|registro) (?:de )?nascimento') || texto === ' nascimento ')
  )
    achados.add('certidao_nascimento');
  if (tem('casamento')) achados.add('certidao_casamento');
  if (tem('antenupcial') || texto === ' pacto ') achados.add('pacto_antenupcial');
  if (tem('residencia|endereco|(?:conta|fatura) (?:de )?(?:luz|energia|agua|telefone)'))
    achados.add('comprovante_residencia');
  if (
    !tem('pagamento|contrato|transferencia') &&
    tem(
      'bancari[ao]s?|conta corrente|conta poupanca|(?:extrato|conta|dados|cartao|comprovante) (?:d[eoa] )?banco',
    )
  )
    achados.add('comprovante_bancario');
  if (tem('laudo|atestado|relatorio') && tem('medic[ao]')) achados.add('laudo_medico');
  if (tem('contrato') && tem('honorarios')) achados.add('contrato_honorarios');
  if (notaFiscal) achados.add('nota_fiscal_comissao');

  // Processo
  if (
    tem('requisitorio|requisitoria|oficio (?:d[eo] )?(?:precatorio|rpv|requisicao)') ||
    /^ oficio(?: \d+)* $/.test(texto)
  )
    achados.add('oficio_requisitorio');
  if (tem('calculos?')) achados.add('calculos');
  if (tem('cumprimento') && tem('sentenca')) {
    if (tem('decisao|acordao|impugnacao')) return null;
    achados.add('cumprimento_sentenca');
  } else if (!certidao && tem('decisao|sentenca|acordao')) achados.add('decisao_judicial');

  // Identidade por último: "RG" e "CPF" aparecem no nome de tudo.
  if (achados.size === 0 && !certidao && !tem('comprovante|contrato|extrato')) {
    const identidade = tem(
      'rg|cpf|cnh|identidade|passaporte|carteira (?:nacional )?de habilitacao|documentos? de identificacao',
    );
    if (conjuge && (identidade || tem('documentos?'))) return 'documento_conjuge';
    if (identidade && !terceiro) return 'rg';
  }

  if (achados.size !== 1) return null;
  const unico = [...achados][0]!;
  // Documento de outra pessoa não entra na linha do cedente.
  if (conjuge && unico !== 'certidao_casamento' && unico !== 'pacto_antenupcial') return null;
  if (terceiro && unico !== 'contrato_honorarios') return null;
  return unico;
}
