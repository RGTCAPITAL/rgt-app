/**
 * "Virar operação": o que o Banco (e o credor no CRM) já sabe vira campo
 * preenchido no formulário de nova operação.
 *
 * Achado 9 do teste de 22/12/2026: o formulário abria só com o nome e o CPF,
 * e o estagiário digitava de novo o número, o tribunal, o devedor, a natureza
 * e o valor que já estavam no Banco.
 *
 * Mesma regra da leitura do ofício (lib/ia/resolver.ts): nada entra sem passar
 * por uma conferência. Select só recebe valor que existe na lista; ente
 * devedor só entra se casar com um cadastro, e com um só; campo sem dado não
 * entra. O que o Banco não tem (espécie, data-base, índice de correção, data
 * do ofício, principal, juros, nascimento, estado civil) fica para preencher.
 *
 * O valor do Banco NÃO entra no principal: ele é o total, e o da lista do TJAL
 * já vem corrigido até 01/02/2026 (o do TRT19 não diz até quando). Com a data-base do
 * ofício, a conta corrigiria de novo o que já estava corrigido, e a RGT
 * pagaria a mais. Ele aparece embaixo do campo, para comparar.
 */

import { maskCNJ, maskCPF } from '@/lib/masks';
import { decodificarCnj, digitosCnj } from '@/lib/ia/cnj';
import { resolverEnte, resolverTribunal, type EnteOpcao } from '@/lib/ia/resolver';
import type { Esfera } from '@/lib/tribunais';

/** Colunas de `prospeccao_precatorios` usadas aqui. */
export type ProcessoDoBanco = {
  numero_processo: string | null;
  /** Sigla: 'TRF5', 'TJAL', 'TRT19'… */
  tribunal: string | null;
  /** 'Federal' | 'Estadual' | null */
  esfera: string | null;
  /** Em maiúsculas, como veio da fonte: 'ESTADO DE ALAGOAS'. */
  ente_devedor_nome: string | null;
  /** 'Alimentar' | 'Comum' | null */
  natureza_credito: string | null;
  /** 'Precatório' | 'RPV' | null */
  tipo_requisicao: string | null;
  valor_face: number | string | null;
  autuacao_data: string | null;
  /** Ano de pagamento previsto, que o Banco mostra como LOA. */
  vencimento_ano: number | null;
  cedente_cpf_provavel: string | null;
};

/** Colunas de `leads` usadas aqui. */
export type LeadDoBanco = {
  cpf_cnpj: string | null;
  numero_processo: string | null;
  valor_processo: number | string | null;
  ente_devedor: string | null;
};

export type CampoPasso1 =
  | 'cedente_cpf'
  | 'numero_processo'
  | 'tipo'
  | 'natureza'
  | 'esfera'
  | 'tribunal'
  | 'ente_devedor_id'
  | 'data_autuacao'
  | 'loa';

export type DadosDoBanco = {
  passo1: Partial<Record<CampoPasso1, string>>;
  /** Total que o Banco (ou o CRM) mostra, só para comparar com o ofício. */
  valorParaComparar: string | null;
  /** true quando há processo do Banco ligado ao credor (senão os dados são só do CRM). */
  veioDoBanco: boolean;
};

const digitos = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');

/** O processo do credor: o que tem o mesmo número do CRM; senão o primeiro. */
export function escolherProcesso<T extends { numero_processo: string | null }>(
  processos: readonly T[] | null | undefined,
  numeroLead: string | null | undefined,
): T | null {
  if (!processos?.length) return null;
  const alvo = digitos(numeroLead);
  if (alvo) {
    const igual = processos.find((p) => digitos(p.numero_processo) === alvo);
    if (igual) return igual;
  }
  return processos[0];
}

const LIGACOES = new Set(['de', 'do', 'da', 'dos', 'das', 'e']);

/** "INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS" → "inss instituto nacional seguro social". */
function palavras(nome: string): string {
  const lista = nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((p) => p && !LIGACOES.has(p));
  return [...new Set(lista)].sort().join(' ');
}

/**
 * Casa o nome do devedor no Banco com um cadastro de `entes_devedores`.
 *
 * Primeiro pela regra da leitura do ofício (`resolverEnte`). Ela não casa
 * "INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS" com "INSS - Instituto Nacional
 * do Seguro Social", e o INSS é o devedor mais comum do Banco; por isso há a
 * reserva: as mesmas palavras, em qualquer ordem. Só aceita um resultado.
 */
export function casarEnteDoBanco(
  nome: string | null | undefined,
  entes: readonly EnteOpcao[],
): EnteOpcao | null {
  if (!nome?.trim()) return null;
  const direto = resolverEnte(nome, entes);
  if (direto) return direto;
  const alvo = palavras(nome);
  if (!alvo) return null;
  const iguais = entes.filter((e) => palavras(e.nome) === alvo);
  return iguais.length === 1 ? iguais[0] : null;
}

const TIPO: Record<string, string> = { Precatório: 'precatorio', RPV: 'rpv' };
const NATUREZA: Record<string, string> = { Alimentar: 'alimentar', Comum: 'comum' };

function paraEsfera(v: string | null | undefined): Esfera | null {
  const e = (v ?? '').trim().toLowerCase();
  return e === 'federal' || e === 'estadual' || e === 'municipal' ? e : null;
}

function paraNumero(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Sempre com centavos: 427123.45 → "427.123,45"; 1500000 → "1.500.000,00". */
export function valorComCentavos(n: number): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function dadosDoBanco({
  lead,
  processo,
  entes,
  podeMunicipal,
}: {
  lead: LeadDoBanco;
  processo: ProcessoDoBanco | null;
  entes: readonly EnteOpcao[];
  podeMunicipal: boolean;
}): DadosDoBanco {
  const passo1: DadosDoBanco['passo1'] = {};

  // CPF: o do CRM manda. O "provável" do Banco só entra se o CRM não tem.
  const cpfBanco = digitos(processo?.cedente_cpf_provavel);
  if (digitos(lead.cpf_cnpj).length !== 11 && cpfBanco.length === 11) {
    passo1.cedente_cpf = maskCPF(cpfBanco);
  }

  const numero = digitosCnj(processo?.numero_processo) ?? digitosCnj(lead.numero_processo);
  if (numero) passo1.numero_processo = maskCNJ(numero);

  const tipo = TIPO[processo?.tipo_requisicao ?? ''];
  if (tipo) passo1.tipo = tipo;
  const natureza = NATUREZA[processo?.natureza_credito ?? ''];
  if (natureza) passo1.natureza = natureza;

  // Esfera é do devedor (não do tribunal: trabalhista pode ser devido pelo
  // Estado). Se o cadastro casado diz uma esfera e o Banco outra, o casamento
  // está errado e o devedor fica para escolher.
  const esferaBanco = paraEsfera(processo?.esfera);
  let ente =
    casarEnteDoBanco(processo?.ente_devedor_nome, entes) ??
    casarEnteDoBanco(lead.ente_devedor, entes);
  if (ente && esferaBanco && ente.esfera !== esferaBanco) ente = null;
  const esfera = ente?.esfera ?? esferaBanco;

  // Municipal só para quem tem permissão (a tela nem mostra a opção). Sem
  // esfera, tribunal e devedor ficam de fora: as duas listas dependem dela.
  if (esfera && (esfera !== 'municipal' || podeMunicipal)) {
    passo1.esfera = esfera;
    if (ente) passo1.ente_devedor_id = ente.id;
    const tribunal =
      resolverTribunal(processo?.tribunal ?? null, esfera) ??
      resolverTribunal(decodificarCnj(numero)?.siglaTribunal ?? null, esfera);
    if (tribunal) passo1.tribunal = tribunal;
  }

  const autuacao = (processo?.autuacao_data ?? '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(autuacao)) passo1.data_autuacao = autuacao;

  const ano = processo?.vencimento_ano;
  if (typeof ano === 'number' && Number.isInteger(ano) && ano >= 2020 && ano <= 2050) {
    passo1.loa = String(ano);
  }

  const valor = paraNumero(processo?.valor_face) ?? paraNumero(lead.valor_processo);

  return {
    passo1,
    valorParaComparar: valor === null ? null : valorComCentavos(valor),
    veioDoBanco: processo !== null,
  };
}
