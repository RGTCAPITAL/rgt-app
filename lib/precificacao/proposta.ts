/**
 * O texto da proposta que vai pro credor.
 *
 * Pedido do Renato em 03/12/2026: "uma aba de gerar proposta (...) ele vai
 * gerar um resumo com o time da RGT, com as informações dele do processo, CPF,
 * número que tá no ofício, os valores que ele tem a receber e a proposta (...)
 * ele gera e já encaminha mensagem".
 *
 * Formatado pro WhatsApp (*negrito*). Os números são os mesmos da conta da
 * operação (calcularOperacao): quem mandar a proposta não digita valor nenhum.
 *
 * Função pura: recebe tudo pronto, inclusive a data de hoje.
 */

import { estadoPeloNome } from '@/lib/djen/devedor-publico';

export type DadosProposta = {
  cedenteNome: string;
  cedenteCpf: string | null;
  numeroProcesso: string;
  enteDevedor: string | null;
  /** 'federal' | 'estadual'. O Estado de Alagoas paga depois do ano do orçamento. */
  esfera: string | null;
  loa: number | null;
  /** Competência até a qual a conta foi atualizada ('2026-10-01'). */
  competencia: string | null;
  brutoAtualizado: number;
  honorarios: number;
  pss: number;
  ir: number;
  liquido: number;
  preco: number;
  /** 0–100. Abaixo de 100, a proposta é por uma parte do crédito. */
  percentualAquisicao: number;
  /** 'YYYY-MM-DD'. A proposta vale até o fim deste mês. */
  hojeIso: string;
  /** Nome do desconto previdenciário: 'PSS', 'AL Previdência'… */
  rotuloPrevidencia?: string;
};

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function fmtCpf(cpf: string): string {
  const d = cpf.replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : cpf;
}

/** Último dia do mês de `hojeIso`, em dd/mm/aaaa. */
export function fimDoMes(hojeIso: string): string {
  const ano = Number(hojeIso.slice(0, 4));
  const mes = Number(hojeIso.slice(5, 7));
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return `${String(ultimo).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${ano}`;
}

/**
 * O Estado de Alagoas começa a pagar no ano seguinte ao do orçamento (Renato,
 * 30/12/2026). Se esse ano já passou, vale o ano de hoje. O cadastro tem devedores de
 * outro estado: a regra não é deles.
 */
function previsaoDePagamento(
  loa: number,
  { esfera, enteDevedor, hojeIso }: Pick<DadosProposta, 'esfera' | 'enteDevedor' | 'hojeIso'>,
): string {
  if (esfera !== 'estadual' || estadoPeloNome(enteDevedor) === 'outro')
    return `Pelo orçamento, o pagamento pelo devedor está previsto para ${loa}.`;
  const ano = Math.max(loa + 1, Number(hojeIso.slice(0, 4)));
  return `O Estado de Alagoas só começa a pagar no ano seguinte ao do orçamento: a previsão é de ${ano} em diante.`;
}

export function montarTextoProposta(d: DadosProposta): string {
  const primeiroNome = d.cedenteNome.trim().split(/\s+/)[0] ?? d.cedenteNome;
  const mesAno = d.competencia ? `${d.competencia.slice(5, 7)}/${d.competencia.slice(0, 4)}` : null;

  const linhas: string[] = [
    '*RGT Capital — Proposta de compra do seu precatório*',
    '',
    `Olá, ${primeiroNome}! Segue a proposta da RGT Capital pelo seu crédito.`,
    '',
    `*Processo:* ${d.numeroProcesso}`,
    `*Credor:* ${d.cedenteNome}${d.cedenteCpf ? ` · CPF ${fmtCpf(d.cedenteCpf)}` : ''}`,
  ];
  if (d.enteDevedor) {
    linhas.push(`*Devedor:* ${d.enteDevedor}${d.loa ? ` · orçamento de ${d.loa}` : ''}`);
  }

  linhas.push('', `*Seu crédito${mesAno ? `, atualizado até ${mesAno}` : ''}*`);
  linhas.push(`Valor bruto: ${brl(d.brutoAtualizado)}`);
  if (d.honorarios > 0) linhas.push(`(−) Honorários contratuais: ${brl(d.honorarios)}`);
  if (d.pss > 0) linhas.push(`(−) ${d.rotuloPrevidencia ?? 'Previdência'}: ${brl(d.pss)}`);
  if (d.ir > 0) linhas.push(`(−) Imposto de renda: ${brl(d.ir)}`);
  linhas.push(`*Valor líquido a receber: ${brl(d.liquido)}*`);
  if (d.loa) {
    linhas.push(previsaoDePagamento(d.loa, d));
  }

  linhas.push('', `*Nossa proposta: ${brl(d.preco)}*`);
  if (d.percentualAquisicao < 100) {
    linhas.push(`Referente a ${d.percentualAquisicao.toLocaleString('pt-BR')}% do crédito.`);
  }
  linhas.push(
    'Pagos a você depois da análise dos documentos e da assinatura da cessão em cartório.',
    `Proposta válida até ${fimDoMes(d.hojeIso)}: o valor do crédito é atualizado todo mês.`,
    '',
    'Qualquer dúvida, é só responder esta mensagem.',
    'RGT Capital · rgtcapital.com.br',
  );

  return linhas.join('\n');
}

/**
 * Link do WhatsApp com o texto pronto. Com telefone, abre a conversa com a
 * pessoa; sem, abre o WhatsApp pra escolher o contato.
 */
export function linkWhatsApp(texto: string, telefone: string | null): string {
  const digitos = telefone?.replace(/\D/g, '') ?? '';
  const numero = digitos.length >= 10 ? (digitos.startsWith('55') ? digitos : `55${digitos}`) : '';
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}
