import { describe, expect, it } from 'vitest';
import { TIPOS_DOCUMENTO } from '@/lib/documentos-checklist';
import { BLOCOS, itensDoBloco } from './blocos';
import { sugerirTipo } from './sugerir-tipo';

describe('sugerirTipo', () => {
  it.each([
    // Certidões
    ['Serasa.pdf', 'serasa'],
    ['relatorio-serasa-experian_2026.pdf', 'serasa'],
    ['Serasa CPF 000.000.000-00.pdf', 'serasa'],
    ['CNDT_12345.pdf', 'certidao_trabalhista'],
    ['cndt2026.pdf', 'certidao_trabalhista'],
    ['CND trabalhista.pdf', 'certidao_trabalhista'],
    ['CNDTrabalhista.pdf', 'certidao_trabalhista'],
    ['CNDT CPF 00000000000.pdf', 'certidao_trabalhista'],
    ['Certidão Negativa de Débitos Trabalhistas.pdf', 'certidao_trabalhista'],
    ['certidao civel TJAL.pdf', 'certidao_civel_tj_estadual'],
    ['certidao civil TJAL.pdf', 'certidao_civel_tj_estadual'],
    ['CertidãoCívelEstadual.pdf', 'certidao_civel_tj_estadual'],
    ['CND civel estadual.pdf', 'certidao_civel_tj_estadual'],
    ['certidao criminal tj.pdf', 'certidao_criminal_tj'],
    ['CND criminal TJAL.pdf', 'certidao_criminal_tj'],
    ['certidao_criminal_trf5.pdf', 'certidao_criminal_federal'],
    ['Execução fiscal TJ.pdf', 'certidao_fiscal_tj'],
    ['certidao execucao fiscal.pdf', 'certidao_fiscal_tj'],
    ['certidao fiscal TJAL.pdf', 'certidao_fiscal_tj'],
    ['civel federal 1 grau.pdf', 'certidao_civel_federal_1_grau'],
    ['civel federal 1grau.pdf', 'certidao_civel_federal_1_grau'],
    ['civel federal grau 1.pdf', 'certidao_civel_federal_1_grau'],
    ['Cível Federal 1º grau.pdf', 'certidao_civel_federal_1_grau'],
    ['CND cível federal 1º grau.pdf', 'certidao_civel_federal_1_grau'],
    ['CivelTRF5_2ºGrau.pdf', 'certidao_civel_federal_2_grau'],
    ['civel trf5 2ºgrau.pdf', 'certidao_civel_federal_2_grau'],
    ['civel trf5 segunda instancia.pdf', 'certidao_civel_federal_2_grau'],
    ['cnd federal.pdf', 'cnd_tributos_federais'],
    ['CNDFederal.pdf', 'cnd_tributos_federais'],
    ['CND União.pdf', 'cnd_tributos_federais'],
    ['cnd federal Ana Nascimento.pdf', 'cnd_tributos_federais'],
    ['certidao receita federal.pdf', 'cnd_tributos_federais'],
    ['Certidão tributos federais e dívida ativa da União.pdf', 'cnd_tributos_federais'],
    ['cnd-estadual.pdf', 'cnd_tributos_estaduais'],
    ['certidao sefaz al.pdf', 'cnd_tributos_estaduais'],
    // Cedente
    ['RG frente.jpg', 'rg'],
    ['RG1.jpg', 'rg'],
    ['CPF 000.000.000-00.pdf', 'rg'],
    ['RG Ana do Nascimento.jpg', 'rg'],
    ['cnh-digital.pdf', 'rg'],
    ['documento de identificação.pdf', 'rg'],
    ['RG esposa.jpg', 'documento_conjuge'],
    ['documento do conjuge.pdf', 'documento_conjuge'],
    ['certidao de casamento.pdf', 'certidao_casamento'],
    ['Certidão Nascimento.pdf', 'certidao_nascimento'],
    ['registro de nascimento.pdf', 'certidao_nascimento'],
    ['nascimento.pdf', 'certidao_nascimento'],
    ['comprovante de residência.pdf', 'comprovante_residencia'],
    ['conta de luz novembro.pdf', 'comprovante_residencia'],
    ['comprovante bancario.png', 'comprovante_bancario'],
    ['extrato do banco.pdf', 'comprovante_bancario'],
    ['laudo médico.pdf', 'laudo_medico'],
    ['contrato honorarios advogado.pdf', 'contrato_honorarios'],
    ['nota fiscal comissao.pdf', 'nota_fiscal_comissao'],
    ['pacto antenupcial.pdf', 'pacto_antenupcial'],
    // Processo
    ['Ofício requisitório.pdf', 'oficio_requisitorio'],
    ['oficio.pdf', 'oficio_requisitorio'],
    ['oficio de precatorio.pdf', 'oficio_requisitorio'],
    ['calculos homologados.pdf', 'calculos'],
    ['calculos INSS.pdf', 'calculos'],
    ['cumprimento de sentenca.pdf', 'cumprimento_sentenca'],
    ['decisao.pdf', 'decisao_judicial'],
  ])('%s → %s', (nome, tipo) => {
    expect(sugerirTipo(nome)).toBe(tipo);
  });

  it.each([
    // Nome que não diz nada
    'scan0003.pdf',
    'WhatsApp Image 2026-12-22 at 18.04.11.jpeg',
    'IMG_2034.jpg',
    'documento.pdf',
    '.pdf',
    '',
    // Sobrenome que parece documento
    'Ana do Nascimento.pdf',
    'certidao Nascimento TJAL.pdf',
    'Ana Pacto.pdf',
    'Ana Banco.pdf',
    // Mais de uma resposta possível: a pessoa escolhe
    'certidao.pdf',
    'certidao negativa.pdf',
    'certidao negativa federal.pdf',
    'certidao civel.pdf',
    'certidao civel 1 grau.pdf',
    'certidao civel federal.pdf',
    'certidao civel federal 1 grau e 2 grau.pdf',
    'Certidão Cível Federal 1º e 2º grau.pdf',
    'CJF civel 2 e 1 grau.pdf',
    'civel federal primeiro e segundo grau.pdf',
    'certidao criminal.pdf',
    'certidao civel e criminal tjal.pdf',
    'certidao criminal tj e trf5.pdf',
    'execucao fiscal federal.pdf',
    'comprovante.pdf',
    'comprovante residencia e bancario.pdf',
    'decisao e calculos.pdf',
    'uniao estavel.pdf',
    'laudo pericial.pdf',
    // "CND" do tribunal não é a da Receita nem a da SEFAZ
    'cnd.pdf',
    'CND TJAL.pdf',
    'CND TRF5.pdf',
    'CND Justiça Federal.pdf',
    'CND federal 1 grau.pdf',
    'certidao de debitos TJAL.pdf',
    // Município, FGTS e cadastro não têm linha
    'cnd municipal.pdf',
    'CND União dos Palmares.pdf',
    'CND municipal SEFAZ Maceió.pdf',
    'CND FGTS Caixa Econômica Federal.pdf',
    'CND INSS federal.pdf',
    'certidão situação cadastral CPF Receita Federal.pdf',
    'certidao CPF Receita Federal.pdf',
    'antecedentes criminais Polícia Federal.pdf',
    // Peça do processo não é certidão
    'Apelação Cível TRF5 2º Grau.pdf',
    'Agravo cível TJAL.pdf',
    'processo civel tjal.pdf',
    'Execução Fiscal 0000000-00.2020.8.02.0001.pdf',
    'inicial execucao fiscal.pdf',
    'Reclamação Trabalhista 0000000-00.2019.5.19.0001.pdf',
    'habilitação de herdeiros.pdf',
    'decisao no cumprimento de sentenca.pdf',
    'certidao de transito em julgado da sentenca.pdf',
    // Documento de outra pessoa
    'serasa esposa.pdf',
    'CNDT esposa.pdf',
    'comprovante bancario marido.pdf',
    'RG advogado.pdf',
    'certidao de nascimento filho.pdf',
    // Outros documentos com as mesmas palavras
    'procuracao CPF 000.000.000-00.pdf',
    'proposta CPF 00000000000.pdf',
    'escritura 2º ofício de notas.pdf',
    'oficio ao cartorio.pdf',
    'contrato emprestimo Banco do Brasil.pdf',
    'comprovante de pagamento Banco do Brasil.pdf',
    'contrato de cessao de honorarios.pdf',
  ])('não chuta: %s', (nome) => {
    expect(sugerirTipo(nome)).toBeNull();
  });

  it('acento separado (nome de arquivo do Mac) dá no mesmo', () => {
    expect(sugerirTipo('Certidão cível estadual.pdf'.normalize('NFD'))).toBe(
      'certidao_civel_tj_estadual',
    );
  });

  it('o nome do item na tela, usado como nome do arquivo, nunca leva a outro item', () => {
    const doBanco = new Set<string>(TIPOS_DOCUMENTO.map((t) => t.value));
    for (const b of BLOCOS)
      for (const estadoCivil of ['solteiro', 'casado'])
        for (const i of itensDoBloco(b.key, {
          tipoAtivo: 'precatorio',
          estadoCivil,
          hojeIso: '2026-12-23',
        })) {
          expect(doBanco.has(i.tipo), i.tipo).toBe(true);
          expect([i.tipo, null], i.label).toContain(sugerirTipo(`${i.label}.pdf`));
        }
  });
});
