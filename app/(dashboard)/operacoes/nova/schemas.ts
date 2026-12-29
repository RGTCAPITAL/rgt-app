import { z } from 'zod';
import { cpfValido } from '@/lib/contato/normalizar';
import { parseDinheiroBR } from '@/lib/leads-import';

export const TIPOS_ATIVO = [
  { value: 'precatorio', label: 'Precatório' },
  { value: 'rpv', label: 'RPV' },
  { value: 'pre_precatorio', label: 'Pré-Precatório' },
  { value: 'pre_rpv', label: 'Pré-RPV' },
  { value: 'direito_creditorio', label: 'Direito Creditório' },
] as const;

export const ESFERAS = [
  { value: 'federal', label: 'Federal' },
  { value: 'estadual', label: 'Estadual' },
  { value: 'municipal', label: 'Municipal' },
] as const;

export const NATUREZAS = [
  { value: 'alimentar', label: 'Alimentar' },
  { value: 'comum', label: 'Comum' },
  { value: 'tributaria', label: 'Tributária' },
] as const;

/**
 * Índice que corrige o crédito a partir da data-base, como o ofício manda.
 * Sem ele a precificação não calcula — e nenhuma tela gravava isso até a
 * revisão de 22/10: toda operação nova travava em "falta índice de correção".
 */
export const INDICES_CORRECAO = [
  { value: 'selic', label: 'Selic' },
  { value: 'ipca', label: 'IPCA' },
  { value: 'ipca_15', label: 'IPCA-E (IPCA-15)' },
  { value: 'inpc', label: 'INPC' },
  { value: 'poupanca', label: 'Poupança' },
  { value: 'tr', label: 'TR' },
] as const;

export const ESPECIES = [
  { value: 'credito_total', label: 'Crédito total (servidor + advogado)' },
  { value: 'apenas_principal', label: 'Apenas principal' },
  { value: 'honorarios', label: 'Honorários' },
] as const;

export const ESTADOS_CIVIS = [
  { value: 'solteiro', label: 'Solteiro(a)' },
  { value: 'casado', label: 'Casado(a)' },
  { value: 'divorciado', label: 'Divorciado(a)' },
  { value: 'viuvo', label: 'Viúvo(a)' },
  { value: 'uniao_estavel', label: 'União estável' },
] as const;

const somenteDigitos = (s: string) => s.replace(/\D/g, '');

/**
 * CPF com 11 números, mas digitado errado (os dois últimos conferem os outros).
 * Fora do schema porque o parceiro externo usa o mesmo formulário e segue como
 * estava: só a equipe interna passa por aqui.
 */
export function erroNoCpf(cpf: string): string | null {
  const d = somenteDigitos(cpf);
  return d.length === 11 && !cpfValido(d) ? 'Confira o CPF: os números não batem.' : null;
}

/** Tipos ainda sem ofício: o banco exige principal, juros e Selic preenchidos. */
const SEM_OFICIO = new Set(['pre_precatorio', 'pre_rpv', 'direito_creditorio']);
export const semOficio = (tipo: string) => SEM_OFICIO.has(tipo);

/** Selic em branco é "não tem": vira zero onde o banco exige um número. */
export function selicParaGravar(tipo: string, selic: number): number | null {
  return selic > 0 ? selic : semOficio(tipo) ? 0 : null;
}

export const step1Schema = z.object({
  cedente_nome: z.string().trim().min(3, 'Nome do cedente é obrigatório'),
  cedente_cpf: z
    .string()
    .transform(somenteDigitos)
    .refine((v) => v.length === 11, 'CPF deve ter 11 dígitos'),
  cedente_data_nascimento: z
    .string()
    .optional()
    .or(z.literal(''))
    .refine(
      (v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v),
      'Data de nascimento deve estar em formato yyyy-mm-dd',
    ),
  cedente_estado_civil: z
    .string()
    .optional()
    .or(z.literal(''))
    .refine(
      (v) => !v || ['solteiro', 'casado', 'divorciado', 'viuvo', 'uniao_estavel'].includes(v),
      'Estado civil inválido',
    ),
  // O banco agora exige 20 dígitos (constraint operacoes_cnj_20_digitos) e
  // recusa duplicata comparando só os dígitos. Validar aqui evita que o usuário
  // receba o erro cru do Postgres. `min(20)` sozinho deixava passar 20
  // caracteres quaisquer — inclusive um CPF ou texto solto.
  numero_processo: z
    .string()
    .trim()
    .refine(
      (v) => v.replace(/\D/g, '').length === 20,
      'Número do processo deve ter 20 dígitos (padrão CNJ)',
    ),
  tipo: z.enum(['precatorio', 'rpv', 'pre_precatorio', 'pre_rpv', 'direito_creditorio']),
  natureza: z.enum(['alimentar', 'comum', 'tributaria']),
  esfera: z.enum(['federal', 'estadual', 'municipal']),
  tribunal: z.string().trim().min(1, 'Selecione o tribunal'),
  ente_devedor_id: z.string().uuid('Selecione o ente devedor'),
  especie: z.enum(['credito_total', 'apenas_principal', 'honorarios']),
  data_base: z.string().min(1, 'Data-base é obrigatória'),
  indice_correcao: z.enum(['selic', 'ipca', 'ipca_15', 'inpc', 'poupanca', 'tr'], {
    message: 'Escolha o índice de correção que o ofício indica',
  }),
  data_autuacao: z.string().optional().or(z.literal('')),
  data_expedicao_oficio: z.string().optional().or(z.literal('')),
  loa: z
    .string()
    .optional()
    .or(z.literal(''))
    .refine(
      (v) => !v || (/^\d{4}$/.test(v) && Number(v) >= 2020 && Number(v) <= 2050),
      'LOA deve ser ano entre 2020 e 2050',
    ),
});

export const step2Schema = z
  .object({
    valor_principal: z
      .string()
      .min(1, 'Informe o valor principal')
      .refine((v) => parseDinheiroBR(v) !== null, 'Valor inválido'),
    valor_juros: z
      .string()
      .min(1, 'Informe o valor dos juros')
      .refine((v) => parseDinheiroBR(v) !== null, 'Valor inválido'),
    valor_selic: z
      .string()
      .optional()
      .or(z.literal(''))
      .refine((v) => !v || parseDinheiroBR(v) !== null, 'Valor inválido'),
    retencao_honorarios_pct: z.string().refine((v) => {
      const n = Number(v.replace(',', '.'));
      return n >= 0 && n <= 100;
    }, 'Percentual entre 0 e 100'),
    percentual_aquisicao: z.string().refine((v) => {
      const n = Number(v.replace(',', '.'));
      return n > 0 && n <= 100;
    }, 'Percentual entre 0 (exclusive) e 100'),
    pss_ativo: z.boolean(),
    pss_pct: z.string().optional().or(z.literal('')),
    previdencia_orgao: z.string().optional().or(z.literal('')),
    rra_ativo: z.boolean(),
    rra_meses: z.string().optional().or(z.literal('')),
    observacoes: z.string().optional().or(z.literal('')),
  })
  .refine(
    (data) => {
      if (!data.pss_ativo) return true;
      const n = Number((data.pss_pct ?? '').replace(',', '.'));
      return n >= 0 && n <= 100;
    },
    { message: 'Informe percentual PSS válido (0-100)', path: ['pss_pct'] },
  )
  .refine(
    (data) => {
      if (!data.rra_ativo) return true;
      const n = Number(data.rra_meses ?? '');
      return Number.isInteger(n) && n >= 0;
    },
    { message: 'Informe meses RRA (inteiro ≥ 0)', path: ['rra_meses'] },
  );

export const step3Schema = z.object({
  aceite_termos: z.boolean().refine((v) => v === true, 'Confirme o envio da solicitação'),
});

export type Step1Data = z.infer<typeof step1Schema>;
export type Step2Data = z.infer<typeof step2Schema>;
export type Step3Data = z.infer<typeof step3Schema>;
