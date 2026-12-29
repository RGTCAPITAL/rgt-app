import { cpfValido } from '@/lib/contato/normalizar';
import { contaMudou, type OperacaoDaConta } from '@/lib/precificacao/entra-na-conta';
import type { Etapa } from '@/lib/workflow';
import {
  montarLinha,
  passosDaOperacao,
  type LinhaOperacao,
  type Passo1,
  type Passo2,
} from '../../nova/linha';
import { erroNoCpf, semOficio, step1Schema, step2Schema } from '../../nova/schemas';

/**
 * Corrigir dados de uma operação já criada: o que pode, quando, e o que a
 * correção puxa junto. Puro: a tela avisa antes de salvar com as mesmas regras
 * que o servidor aplica.
 */

/**
 * Da Análise em diante, só voltando a etapa: ninguém muda um dado enquanto o
 * Renato decide, nem depois de a compra aprovada.
 */
export const ETAPAS_QUE_CORRIGEM: readonly string[] = [
  'precificacao',
  'aceite',
  'due_diligence_juridica',
  'due_diligence_fiscal',
];

export type OperacaoParaCorrigir = LinhaOperacao &
  Omit<OperacaoDaConta, keyof LinhaOperacao> & {
    etapa_atual: string;
    preco_proposto: number | null;
    preco_aceito: boolean | null;
  };

export type Formulario = { s1: Required<Passo1>; s2: Required<Passo2> };

/** O CPF digitado errado é recusado na ordem da página, junto com os outros. */
const passo1 = step1Schema.extend({
  cedente_cpf: step1Schema.shape.cedente_cpf.superRefine((v, ctx) => {
    const erro = erroNoCpf(v);
    if (erro) ctx.addIssue({ code: 'custom', message: erro });
  }),
});

/** Se um dos três valores muda, os três têm que estar certos: o total é a soma. */
const VALORES = ['valor_principal', 'valor_juros', 'valor_selic'];

/**
 * Os erros só dos campos que a pessoa mudou. Operação antiga pode não ter o
 * índice, ou ter um CPF errado, e isso não pode travar o conserto do resto.
 */
export function errosDaCorrecao(antes: Formulario, depois: Formulario): Record<string, string> {
  const mudou = (k: string) =>
    ({ ...antes.s1, ...antes.s2 })[k as keyof (Passo1 & Passo2)] !==
    { ...depois.s1, ...depois.s2 }[k as keyof (Passo1 & Passo2)];
  // Sem ofício, o banco exige os três preenchidos: trocar para lá também cobra.
  const mexeuNosValores = VALORES.some(mudou) || (mudou('tipo') && semOficio(depois.s1.tipo));
  const cobra = (k: string) => mudou(k) || (mexeuNosValores && VALORES.includes(k));
  // O percentual e os meses são cobrados quando a pessoa liga a caixa.
  const dependeDe: Record<string, string> = { pss_pct: 'pss_ativo', rra_meses: 'rra_ativo' };

  // Na ordem da página: o aviso fala do mesmo campo em que o cursor para.
  const erros: Record<string, string> = {};
  for (const r of [passo1.safeParse(depois.s1), step2Schema.safeParse(depois.s2)]) {
    for (const i of r.error?.issues ?? []) {
      const k = String(i.path[0] ?? '');
      if (!cobra(k) && !(dependeDe[k] && cobra(dependeDe[k]))) continue;
      // Lista que voltou para "Selecione…": o texto pronto do zod é em inglês.
      erros[k] ??= i.message.startsWith('Invalid') ? 'Escolha uma opção da lista.' : i.message;
    }
  }
  // Em branco viraria zero: um percentual certo sumiria sem ninguém notar.
  const { s2 } = depois;
  const faltou = (k: 'retencao_honorarios_pct' | 'pss_pct' | 'rra_meses') =>
    !s2[k].trim() && (mudou(k) || (!!dependeDe[k] && mudou(dependeDe[k])));
  if (faltou('retencao_honorarios_pct'))
    erros.retencao_honorarios_pct ??= 'Informe o percentual (0 se não tem).';
  if (s2.pss_ativo && faltou('pss_pct')) erros.pss_pct ??= 'Informe o percentual da previdência.';
  if (s2.rra_ativo && faltou('rra_meses'))
    erros.rra_meses ??= 'Informe os meses (0 = IR fixo de 3%).';
  return erros;
}

export type Efeitos = {
  /** O preço ainda não aceito cai: foi feito com o dado errado. */
  apagaPreco: boolean;
  /** O preço combinado com o credor fica, e quem decide a compra é avisado. */
  mantemPreco: boolean;
  /** Para onde a operação vai; null = fica onde está. */
  vaiPara: Etapa | null;
  numeroMudou: boolean;
  cpfMudou: boolean;
  /**
   * O CPF antigo podia ser de outra pessoa: o que foi puxado nele não vale. Com
   * os números errados não foi puxado nada nele, e os arquivos ficam.
   */
  certidoesSaem: boolean;
};

export function efeitosDaCorrecao(
  op: OperacaoParaCorrigir,
  antes: LinhaOperacao,
  depois: LinhaOperacao,
): Efeitos {
  const temPreco = op.preco_proposto !== null;
  const mexeNaConta = contaMudou({ ...op, ...antes }, { ...op, ...depois });
  const apagaPreco = mexeNaConta && temPreco && op.preco_aceito !== true;
  const cpfMudou = antes.cedente_cpf !== depois.cedente_cpf;
  const numeroMudou = antes.numero_processo !== depois.numero_processo;
  return {
    apagaPreco,
    mantemPreco: mexeNaConta && temPreco && op.preco_aceito === true,
    vaiPara: apagaPreco
      ? op.etapa_atual === 'precificacao'
        ? null
        : 'precificacao'
      : // O parecer já dado pode ter sido sobre outro processo.
        numeroMudou && op.etapa_atual === 'due_diligence_fiscal'
        ? 'due_diligence_juridica'
        : null,
    numeroMudou,
    cpfMudou,
    certidoesSaem: cpfMudou && cpfValido(antes.cedente_cpf),
  };
}

/** A chave Pix é o CPF que está sendo trocado: muda junto. */
export function chavePixMuda(
  pix: { pix_tipo: string | null; pix_chave: string | null } | null,
  cpfAntigo: string,
): boolean {
  return pix?.pix_tipo === 'cpf' && (pix.pix_chave ?? '').replace(/\D/g, '') === cpfAntigo;
}

/** A operação do jeito que o formulário mostra: é o ponto de partida da tela. */
export const formularioDaOperacao = (op: LinhaOperacao): Formulario => passosDaOperacao(op);

/** Como estava e como fica, a partir do que o formulário tem agora. */
export function linhasDaCorrecao(op: LinhaOperacao, form: Formulario) {
  const linha = (f: Formulario) => montarLinha(f.s1, f.s2);
  return { antes: linha(formularioDaOperacao(op)), depois: linha(form) };
}
