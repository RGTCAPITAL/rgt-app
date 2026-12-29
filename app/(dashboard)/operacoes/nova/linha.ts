import { fmtDataBR, titleCase } from '@/lib/formatters';
import { parseDinheiroBR } from '@/lib/leads-import';
import { maskCNJ, maskCPF } from '@/lib/masks';
import { valorComCentavos } from '@/lib/operacoes/dados-do-banco';
import {
  ESFERAS,
  ESPECIES,
  INDICES_CORRECAO,
  NATUREZAS,
  selicParaGravar,
  TIPOS_ATIVO,
} from './schemas';

/**
 * Do formulário para a linha de `operacoes`, e de volta. Criar e corrigir usam
 * a mesma conversão: a comparação entre "como estava" e "como fica" só acusa o
 * que alguém mudou, e não a máscara do número ou as maiúsculas do nome.
 *
 * Nascimento e estado civil ficam de fora: depois de criada, a operação os
 * recebe em Documentos, e dois lugares gravando o mesmo campo se desfazem.
 *
 * Puro.
 */

export type Passo1 = {
  cedente_nome: string;
  cedente_cpf: string;
  numero_processo: string;
  tipo: string;
  natureza: string;
  esfera: string;
  tribunal: string;
  ente_devedor_id: string;
  especie: string;
  data_base: string;
  indice_correcao: string;
  data_autuacao?: string;
  data_expedicao_oficio?: string;
  loa?: string;
};

export type Passo2 = {
  valor_principal: string;
  valor_juros: string;
  valor_selic?: string;
  retencao_honorarios_pct: string;
  percentual_aquisicao: string;
  pss_ativo: boolean;
  pss_pct?: string;
  previdencia_orgao?: string;
  rra_ativo: boolean;
  rra_meses?: string;
  observacoes?: string;
};

export type LinhaOperacao = {
  numero_processo: string;
  tipo: string;
  esfera: string;
  natureza: string;
  especie: string;
  tribunal: string;
  ente_devedor_id: string | null;
  valor_total: number;
  valor_principal: number | null;
  valor_juros: number | null;
  valor_selic: number | null;
  retencao_honorarios_pct: number;
  percentual_aquisicao: number;
  pss_ativo: boolean;
  pss_pct: number | null;
  previdencia_orgao: string | null;
  rra_ativo: boolean;
  rra_meses: number | null;
  data_base: string;
  indice_correcao: string | null;
  data_autuacao: string | null;
  data_expedicao_oficio: string | null;
  loa: number | null;
  cedente_nome: string;
  cedente_cpf: string;
  observacoes: string | null;
};

const numero = (v: string | undefined) => Number(String(v ?? '').replace(',', '.'));
const dinheiro = (v: string | undefined) => (v ? parseDinheiroBR(v) : null);

export function montarLinha(s1: Passo1, s2: Passo2): LinhaOperacao {
  const principal = dinheiro(s2.valor_principal);
  const juros = dinheiro(s2.valor_juros);
  const selic = dinheiro(s2.valor_selic) ?? 0;
  return {
    numero_processo: s1.numero_processo.trim(),
    tipo: s1.tipo,
    esfera: s1.esfera,
    natureza: s1.natureza,
    especie: s1.especie,
    tribunal: s1.tribunal,
    ente_devedor_id: s1.ente_devedor_id || null,
    valor_total: (principal ?? 0) + (juros ?? 0) + selic,
    valor_principal: principal,
    valor_juros: juros,
    valor_selic: selicParaGravar(s1.tipo, selic),
    retencao_honorarios_pct: numero(s2.retencao_honorarios_pct),
    percentual_aquisicao: numero(s2.percentual_aquisicao),
    pss_ativo: s2.pss_ativo,
    pss_pct: s2.pss_ativo ? numero(s2.pss_pct) : null,
    previdencia_orgao: s2.pss_ativo ? s2.previdencia_orgao?.trim() || null : null,
    rra_ativo: s2.rra_ativo,
    rra_meses: s2.rra_ativo ? Number(s2.rra_meses) : null,
    data_base: s1.data_base,
    indice_correcao: s1.indice_correcao || null,
    data_autuacao: s1.data_autuacao || null,
    data_expedicao_oficio: s1.data_expedicao_oficio || null,
    loa: s1.loa ? Number(s1.loa) : null,
    cedente_nome: titleCase(s1.cedente_nome),
    cedente_cpf: s1.cedente_cpf.replace(/\D/g, ''),
    observacoes: s2.observacoes || null,
  };
}

/** A operação gravada, do jeito que o formulário mostra. */
export function passosDaOperacao(op: LinhaOperacao): {
  s1: Required<Passo1>;
  s2: Required<Passo2>;
} {
  // `??` e não `||`: zero é resposta, vazio é falta.
  const reais = (n: number | null) => (n === null ? '' : valorComCentavos(Number(n)));
  const texto = (n: number | null) => (n === null ? '' : String(n).replace('.', ','));
  return {
    s1: {
      cedente_nome: op.cedente_nome,
      cedente_cpf: maskCPF(op.cedente_cpf),
      numero_processo: maskCNJ(op.numero_processo),
      tipo: op.tipo,
      natureza: op.natureza,
      esfera: op.esfera,
      tribunal: op.tribunal,
      ente_devedor_id: op.ente_devedor_id ?? '',
      especie: op.especie,
      data_base: op.data_base,
      indice_correcao: op.indice_correcao ?? '',
      data_autuacao: op.data_autuacao ?? '',
      data_expedicao_oficio: op.data_expedicao_oficio ?? '',
      loa: texto(op.loa),
    },
    s2: {
      valor_principal: reais(op.valor_principal),
      valor_juros: reais(op.valor_juros),
      valor_selic: reais(op.valor_selic),
      retencao_honorarios_pct: texto(op.retencao_honorarios_pct),
      percentual_aquisicao: texto(op.percentual_aquisicao),
      pss_ativo: op.pss_ativo,
      pss_pct: texto(op.pss_pct),
      previdencia_orgao: op.previdencia_orgao ?? '',
      rra_ativo: op.rra_ativo,
      rra_meses: texto(op.rra_meses),
      observacoes: op.observacoes ?? '',
    },
  };
}

const VAZIO = '—';
const daLista = (lista: readonly { value: string; label: string }[], v: string | null) =>
  lista.find((x) => x.value === v)?.label ?? (v || VAZIO);
export const brl = (v: number | null) =>
  v === null ? VAZIO : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** Enquanto a pessoa digita, o número pode ainda não ser um número. */
const num = (v: number | null) => (Number.isFinite(v ?? 0) ? (v ?? 0) : null);
const pct = (v: number | null) =>
  num(v) === null ? VAZIO : `${String(num(v)).replace('.', ',')}%`;
const data = (v: string | null) => (v ? fmtDataBR(v) : VAZIO);

/** Cada dado como a pessoa lê, na ordem do formulário. O valor total sai da soma. */
const CAMPOS: readonly [
  rotulo: string,
  ler: (l: LinhaOperacao, ente: (id: string) => string) => string,
][] = [
  ['Nome do cedente', (l) => l.cedente_nome || VAZIO],
  ['CPF do cedente', (l) => maskCPF(l.cedente_cpf) || VAZIO],
  ['Número do processo', (l) => maskCNJ(l.numero_processo) || VAZIO],
  ['Tipo de ativo', (l) => daLista(TIPOS_ATIVO, l.tipo)],
  ['Natureza', (l) => daLista(NATUREZAS, l.natureza)],
  ['Esfera', (l) => daLista(ESFERAS, l.esfera)],
  ['Tribunal', (l) => l.tribunal.split(' - ')[0] || VAZIO],
  ['Ente devedor', (l, ente) => (l.ente_devedor_id ? ente(l.ente_devedor_id) : VAZIO)],
  ['Espécie', (l) => daLista(ESPECIES, l.especie)],
  ['Data-base do cálculo', (l) => data(l.data_base)],
  ['Índice de correção', (l) => daLista(INDICES_CORRECAO, l.indice_correcao)],
  ['Data de autuação', (l) => data(l.data_autuacao)],
  ['Data de expedição do ofício', (l) => data(l.data_expedicao_oficio)],
  ['LOA estimada', (l) => (l.loa === null || num(l.loa) === null ? VAZIO : String(l.loa))],
  ['Valor principal', (l) => brl(l.valor_principal)],
  ['Valor dos juros', (l) => brl(l.valor_juros)],
  // Em branco e zero são a mesma coisa: trocar o tipo muda um pelo outro.
  ['Valor SELIC', (l) => brl(l.valor_selic || null)],
  ['Retenção de honorários', (l) => pct(l.retencao_honorarios_pct)],
  ['Percentual de aquisição', (l) => pct(l.percentual_aquisicao)],
  ['Previdência do servidor', (l) => (l.pss_ativo ? pct(l.pss_pct) : 'não tem')],
  ['Órgão da previdência', (l) => l.previdencia_orgao || VAZIO],
  [
    'IR / RRA',
    (l) =>
      l.rra_ativo
        ? `${num(l.rra_meses) ?? VAZIO} ${l.rra_meses === 1 ? 'mês' : 'meses'}`
        : 'não tem',
  ],
  ['Observações', (l) => l.observacoes || VAZIO],
];

/** "Estava X, fica Y", só do que mudou. */
export function mudancasDaLinha(
  antes: LinhaOperacao,
  depois: LinhaOperacao,
  nomeDoEnte: (id: string) => string,
): { rotulo: string; estava: string; fica: string }[] {
  return CAMPOS.flatMap(([rotulo, ler]) => {
    const estava = ler(antes, nomeDoEnte);
    const fica = ler(depois, nomeDoEnte);
    return estava === fica ? [] : [{ rotulo, estava, fica }];
  });
}

/** As colunas que mudaram: o banco só confere esfera e ente quando eles vão no UPDATE. */
export function colunasMudadas(
  antes: LinhaOperacao,
  depois: LinhaOperacao,
): Partial<LinhaOperacao> {
  return Object.fromEntries(
    Object.entries(depois).filter(([c, v]) => antes[c as keyof LinhaOperacao] !== v),
  );
}
