import type { DadosCedente } from '@/app/(dashboard)/operacoes/[id]/documentos/actions';
import { ufValida } from '@/lib/certidoes/carregar';

/** Nascimento e estado civil moram na operação: vêm do ofício e decidem os documentos. */
export type OperacaoDoCedente = {
  cedente_data_nascimento: string | null;
  cedente_estado_civil: string | null;
};
type NoCadastro = Omit<DadosCedente, 'data_nascimento' | 'estado_civil'>;
/** A linha de `operacao_cedente`. */
export type LinhaCedente = { [K in keyof NoCadastro]: NoCadastro[K] | null };

/** O cadastro como está no banco, no formato do formulário. O que falta vem vazio. */
export function cadastroGravado(op: OperacaoDoCedente, c: LinhaCedente | null): DadosCedente {
  return {
    tipo_pessoa: c?.tipo_pessoa ?? 'fisica',
    rg: c?.rg ?? '',
    rg_orgao: c?.rg_orgao ?? '',
    data_nascimento: op.cedente_data_nascimento ?? '',
    naturalidade: c?.naturalidade ?? '',
    naturalidade_uf: c?.naturalidade_uf ?? '',
    profissao: c?.profissao ?? '',
    nome_pai: c?.nome_pai ?? '',
    nome_mae: c?.nome_mae ?? '',
    telefone: c?.telefone ?? '',
    email: c?.email ?? '',
    estado_civil: op.cedente_estado_civil ?? '',
    e_notariado: c?.e_notariado ?? false,
    cep: c?.cep ?? '',
    logradouro: c?.logradouro ?? '',
    numero: c?.numero ?? '',
    complemento: c?.complemento ?? '',
    bairro: c?.bairro ?? '',
    cidade: c?.cidade ?? '',
    uf: ufValida(c?.uf) ?? '',
    banco: c?.banco ?? '',
    agencia: c?.agencia ?? '',
    conta: c?.conta ?? '',
    tipo_conta: c?.tipo_conta ?? '',
    pix_tipo: c?.pix_tipo ?? '',
    pix_chave: c?.pix_chave ?? '',
  };
}
