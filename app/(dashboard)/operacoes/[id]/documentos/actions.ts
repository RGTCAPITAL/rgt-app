'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { exigirPerfil } from '@/lib/auth/roles';
import { ehUf } from '@/lib/certidoes/tipos';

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

const ESTADOS_CIVIS = ['solteiro', 'casado', 'divorciado', 'viuvo', 'uniao_estavel'];
const vazioVira = (v: string) => (v.trim() === '' ? null : v.trim());

/**
 * Salva o formulário "Informações do cedente".
 *
 * Nascimento e estado civil moram na operação (vêm do ofício e decidem quais
 * documentos são obrigatórios); o resto vai pra `operacao_cedente`.
 *
 * @param cpfLido  o CPF que a tela mostrava ao abrir. Se "Corrigir dados" trocou
 *                 o CPF de lá para cá, a chave Pix da tela é a antiga: não grava.
 */
export async function salvarCedente(
  operacaoId: string,
  d: DadosCedente,
  cpfLido: string | null,
): Promise<Result> {
  const gate = await exigirPerfil(['admin', 'gestao', 'juridico', 'broker', 'comercial']);
  if (!gate.ok) return { ok: false, error: gate.error };

  if (d.estado_civil && !ESTADOS_CIVIS.includes(d.estado_civil)) {
    return { ok: false, error: 'Estado civil inválido.' };
  }
  if (d.data_nascimento && !/^\d{4}-\d{2}-\d{2}$/.test(d.data_nascimento)) {
    return { ok: false, error: 'Data de nascimento inválida.' };
  }
  if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim())) {
    return { ok: false, error: 'E-mail inválido.' };
  }

  // O estado decide de qual órgão saem as certidões.
  const uf = vazioVira(d.uf)?.toUpperCase() ?? null;
  if (uf && !ehUf(uf)) return { ok: false, error: 'Escolha a UF na lista.' };

  const supabase = await createClient();

  const { data: op } = await supabase
    .from('operacoes')
    .select('cedente_cpf')
    .eq('id', operacaoId)
    .maybeSingle<{ cedente_cpf: string | null }>();
  const soNumeros = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');
  if (op && soNumeros(op.cedente_cpf) !== soNumeros(cpfLido))
    return { ok: false, error: 'O CPF do credor mudou agora há pouco. Atualize a página.' };

  const { error: opErr } = await supabase
    .from('operacoes')
    .update({
      cedente_data_nascimento: vazioVira(d.data_nascimento),
      cedente_estado_civil: vazioVira(d.estado_civil),
    })
    .eq('id', operacaoId);
  if (opErr) return { ok: false, error: 'Não consegui salvar nascimento e estado civil.' };

  const { error } = await supabase.from('operacao_cedente').upsert(
    {
      operacao_id: operacaoId,
      tipo_pessoa: d.tipo_pessoa,
      rg: vazioVira(d.rg),
      rg_orgao: vazioVira(d.rg_orgao),
      naturalidade: vazioVira(d.naturalidade),
      naturalidade_uf: vazioVira(d.naturalidade_uf)?.toUpperCase() ?? null,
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
      atualizado_por: gate.userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'operacao_id' },
  );
  if (error) {
    console.error('[documentos] falha ao salvar cedente', error);
    return { ok: false, error: 'Não consegui salvar as informações do cedente.' };
  }

  revalidatePath(`/operacoes/${operacaoId}/documentos`);
  revalidatePath(`/operacoes/${operacaoId}`);
  return { ok: true };
}
