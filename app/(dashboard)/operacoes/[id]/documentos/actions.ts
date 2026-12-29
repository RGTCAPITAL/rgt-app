'use server';

import { revalidatePath } from 'next/cache';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { usaIaCadastro } from '@/lib/auth/perfis';
import { exigirPerfil } from '@/lib/auth/roles';
import { acertarTipoDaCertidao } from '@/lib/cadastro/acertar-certidao';
import { erroNoCadastro, oQueGravar } from '@/lib/cadastro/mudancas';
import { fecharTarefasDeDocumentos } from '@/lib/documentos/completos';

type Result = { ok: true } | { ok: false; error: string };

export type DadosCedente = {
  tipo_pessoa: 'fisica' | 'juridica';
  rg: string;
  rg_orgao: string;
  data_nascimento: string;
  naturalidade: string;
  naturalidade_uf: string;
  profissao: string;
  nome_pai: string;
  nome_mae: string;
  telefone: string;
  email: string;
  estado_civil: string;
  e_notariado: boolean;
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  banco: string;
  agencia: string;
  conta: string;
  tipo_conta: string;
  pix_tipo: string;
  pix_chave: string;
};

/**
 * O telefone e o e-mail do CRM entram na tela sem ninguém digitar. Se outra pessoa
 * gravou o certo depois que esta tela abriu, o do CRM não vai por cima.
 */
async function tirarDoCrm(
  sb: SupabaseClient,
  operacaoId: string,
  cedente: Record<string, unknown>,
  gravado: DadosCedente,
) {
  const novos = (['telefone', 'email'] as const).filter((k) => cedente[k] && !gravado[k].trim());
  if (novos.length === 0) return;
  type Contato = { telefone: string | null; email: string | null };
  const [{ data: lead }, { data: atual }] = await Promise.all([
    sb
      .from('leads')
      .select('telefone, email')
      .eq('operacao_id', operacaoId)
      .limit(1)
      .maybeSingle<Contato>(),
    sb
      .from('operacao_cedente')
      .select('telefone, email')
      .eq('operacao_id', operacaoId)
      .maybeSingle<Contato>(),
  ]);
  for (const k of novos) if (atual?.[k] && cedente[k] === lead?.[k]?.trim()) delete cedente[k];
}

const CPF_MUDOU = 'O CPF do credor mudou agora há pouco. Atualize a página.';
const soNumeros = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');

/**
 * Salva o formulário "Informações do cedente".
 *
 * Nascimento e estado civil moram na operação (vêm do ofício e decidem quais
 * documentos são obrigatórios); o resto vai pra `operacao_cedente`.
 *
 * @param cpfLido  o CPF que a tela mostrava ao abrir. Se "Corrigir dados" trocou
 *                 o CPF de lá para cá, a chave Pix da tela é a antiga: não grava.
 * @param gravado  o que estava no banco quando a tela abriu: só vai o que mudou.
 *                 O parceiro externo e o jurídico gravam o formulário inteiro,
 *                 como sempre.
 */
export async function salvarCedente(
  operacaoId: string,
  d: DadosCedente,
  cpfLido: string | null,
  gravado?: DadosCedente,
): Promise<Result> {
  const gate = await exigirPerfil(['admin', 'gestao', 'juridico', 'broker', 'comercial']);
  if (!gate.ok) return { ok: false, error: gate.error };
  const usaIa = usaIaCadastro(gate.role);

  const erro = erroNoCadastro(d);
  if (erro) return { ok: false, error: erro };

  const supabase = await createClient();

  const { data: op } = await supabase
    .from('operacoes')
    .select('cedente_nome, cedente_cpf')
    .eq('id', operacaoId)
    .maybeSingle<{ cedente_nome: string; cedente_cpf: string }>();
  if (!op) return { ok: false, error: 'Operação não encontrada.' };
  if (soNumeros(op.cedente_cpf) !== soNumeros(cpfLido)) return { ok: false, error: CPF_MUDOU };

  const { operacao, cedente } = oQueGravar(d, usaIa ? gravado : undefined);
  if (usaIa && gravado) await tirarDoCrm(supabase, operacaoId, cedente, gravado);

  if (Object.keys(operacao).length > 0) {
    const { data: mudou, error: opErr } = await supabase
      .from('operacoes')
      .update(operacao)
      .eq('id', operacaoId)
      // Trocaram o CPF entre a leitura de cima e aqui: os dados da tela são do antigo.
      .eq('cedente_cpf', op.cedente_cpf)
      .select('id');
    if (opErr) return { ok: false, error: 'Não consegui salvar nascimento e estado civil.' };
    if (!mudou.length) return { ok: false, error: CPF_MUDOU };
  }

  if (Object.keys(cedente).length > 0) {
    const { error } = await supabase.from('operacao_cedente').upsert(
      {
        operacao_id: operacaoId,
        ...cedente,
        atualizado_por: gate.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'operacao_id' },
    );
    if (error) {
      // Só o código: o detalhe do banco repete a linha inteira, com RG e conta.
      console.error('[documentos] falha ao salvar cedente:', error.code);
      return { ok: false, error: 'Não consegui salvar as informações do cedente.' };
    }
  }

  // Daqui para baixo o cadastro já está salvo: o que falhar só vai para o registro.
  if (usaIa) {
    if (d.estado_civil === 'casado')
      await acertarTipoDaCertidao(operacaoId, { nome: op.cedente_nome, cpf: op.cedente_cpf });
    // O estado civil e o nascimento mudam a lista do que é obrigatório.
    await fecharTarefasDeDocumentos(supabase, operacaoId, gate.userId);
    revalidatePath('/tarefas');
  }

  revalidatePath(`/operacoes/${operacaoId}/documentos`);
  revalidatePath(`/operacoes/${operacaoId}`);
  return { ok: true };
}
