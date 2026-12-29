import type { DadosCedente } from '@/app/(dashboard)/operacoes/[id]/documentos/actions';
import { ehUf } from '@/lib/certidoes/tipos';

/** O que "Salvar informações" confere e o que ele grava. Puro. */

const ESTADOS_CIVIS = ['solteiro', 'casado', 'divorciado', 'viuvo', 'uniao_estavel'];
const TIPOS_CONTA = ['corrente', 'poupanca', 'pagamento'];
const TIPOS_PIX = ['cpf', 'cnpj', 'email', 'telefone', 'aleatoria'];

/** O CEP de um lugar com a rua de outro, ou a agência de um banco com a conta de outro, não servem. */
export const BLOCOS: readonly (readonly (keyof DadosCedente)[])[] = [
  ['cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf'],
  ['banco', 'agencia', 'conta', 'tipo_conta', 'pix_tipo', 'pix_chave'],
];

const vazioVira = (v: string) => (v.trim() === '' ? null : v.trim());
const maiuscula = (v: string) => vazioVira(v)?.toUpperCase() ?? null;

function dataExiste(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/** Tudo o que o banco recusaria, antes da primeira gravação: nada fica pela metade. */
export function erroNoCadastro(d: DadosCedente): string | null {
  if (!['fisica', 'juridica'].includes(d.tipo_pessoa)) return 'Tipo de cedente inválido.';
  if (d.estado_civil && !ESTADOS_CIVIS.includes(d.estado_civil)) return 'Estado civil inválido.';
  if (d.data_nascimento && !dataExiste(d.data_nascimento)) return 'Data de nascimento inválida.';
  if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim())) return 'E-mail inválido.';
  // O estado decide de qual órgão saem as certidões.
  const uf = maiuscula(d.uf);
  if (uf && !ehUf(uf)) return 'Escolha a UF na lista.';
  if (d.tipo_conta && !TIPOS_CONTA.includes(d.tipo_conta))
    return 'Escolha o tipo de conta na lista.';
  if (d.pix_tipo && !TIPOS_PIX.includes(d.pix_tipo)) return 'Escolha o tipo de chave Pix na lista.';
  return null;
}

type Linha = Record<string, string | boolean | null>;

function linhas(d: DadosCedente): { operacao: Linha; cedente: Linha } {
  const uf = maiuscula(d.uf);
  return {
    operacao: {
      cedente_data_nascimento: vazioVira(d.data_nascimento),
      cedente_estado_civil: vazioVira(d.estado_civil),
    },
    cedente: {
      tipo_pessoa: d.tipo_pessoa,
      rg: vazioVira(d.rg),
      rg_orgao: vazioVira(d.rg_orgao),
      naturalidade: vazioVira(d.naturalidade),
      naturalidade_uf: maiuscula(d.naturalidade_uf),
      profissao: vazioVira(d.profissao),
      nome_pai: vazioVira(d.nome_pai),
      nome_mae: vazioVira(d.nome_mae),
      telefone: vazioVira(d.telefone),
      email: vazioVira(d.email),
      e_notariado: d.e_notariado,
      cep: vazioVira(d.cep),
      logradouro: vazioVira(d.logradouro),
      numero: vazioVira(d.numero),
      complemento: vazioVira(d.complemento),
      bairro: vazioVira(d.bairro),
      cidade: vazioVira(d.cidade),
      // Em branco não apaga: o "Puxar certidões" pode ter preenchido com esta tela aberta.
      ...(uf ? { uf } : {}),
      banco: vazioVira(d.banco),
      agencia: vazioVira(d.agencia),
      conta: vazioVira(d.conta),
      tipo_conta: vazioVira(d.tipo_conta),
      pix_tipo: vazioVira(d.pix_tipo),
      pix_chave: vazioVira(d.pix_chave),
    },
  };
}

/** Os campos de `agora` que diferem de `antes`. Mudou um do bloco, vai o bloco. */
function diferenca(antes: Linha, agora: Linha): Linha {
  const mudou = (k: string) => k in agora && agora[k] !== (antes[k] ?? null);
  return Object.fromEntries(
    Object.entries(agora).filter(([k]) =>
      (BLOCOS.find((bloco) => (bloco as readonly string[]).includes(k)) ?? [k]).some(mudou),
    ),
  );
}

/**
 * O que vai para cada tabela.
 *
 * @param gravado  o que estava no banco quando a tela abriu: só vai o que a
 *                 pessoa mudou, e quem mexeu em outro campo no meio não perde
 *                 nada. Sem isto, vai o formulário inteiro.
 */
export function oQueGravar(d: DadosCedente, gravado?: DadosCedente) {
  const agora = linhas(d);
  if (!gravado) return agora;
  const antes = linhas(gravado);
  // Tinha UF e a pessoa tirou, ou usou um endereço que não diz a UF: a antiga não
  // fica com a cidade nova. Se a tela nunca teve UF, ela continua de fora.
  if (antes.cedente.uf && !agora.cedente.uf) agora.cedente.uf = null;
  return {
    operacao: diferenca(antes.operacao, agora.operacao),
    cedente: diferenca(antes.cedente, agora.cedente),
  };
}
