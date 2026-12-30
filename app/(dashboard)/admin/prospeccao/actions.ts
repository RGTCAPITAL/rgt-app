'use server';

import { semVendidos } from '@/lib/conferencia/carregar';
import { levarContatoAoCrm } from '@/lib/contato/levar-ao-crm';
import { levarLeituraAoCrm } from '@/lib/triagem/levar-ao-crm';
import { createServiceClient as servicoContato } from '@/lib/supabase/service';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { exigirPerfil } from '@/lib/auth/roles';
import { avisarPastaNova } from '@/lib/avisos/gravar';
import { todosRecebem } from './quem-recebe';

/**
 * Payload de UMA prospecção já agregada por CNJ (soma de N RPs do mesmo processo).
 * Um processo trabalhista pode ter várias linhas na planilha TRT (juros, honorários,
 * principal atualizado). Broker prospecta o credor uma vez só — agregamos.
 */
export type LinhaProspeccao = {
  numero_processo: string;
  numero_precatorio: string | null; // primeiro RP encontrado (referência)
  numero_rp: string | null; // primeiro Nº RP encontrado
  tribunal: string;
  esfera: string | null;
  ente_devedor_nome: string | null;
  natureza_credito: string | null;
  tipo_requisicao: string | null;
  valor_face: number | null; // SOMA de todos os RPs deste processo
  autuacao_data: string | null; // ISO YYYY-MM-DD (mais antiga)
  vencimento_ano: number | null;
  vara_origem: string | null;
  qtd_rps: number; // quantidade de RPs agregadas (>= 1)
};

const MAX_LINHAS = 5000;

function normalizarCnj(s: string | null | undefined): string | null {
  if (!s) return null;
  const digits = String(s).replace(/\D/g, '');
  if (digits.length !== 20) return null;
  return digits;
}

/**
 * Importa um lote de precatórios prospectáveis.
 *
 * Idempotente via UNIQUE (numero_processo, fonte_lote):
 * re-importar a mesma planilha com o mesmo fonte_lote não duplica.
 * PostgREST não expõe ON CONFLICT diretamente, então usamos upsert.
 */
export async function importarLoteProspeccao(
  rows: LinhaProspeccao[],
  fonteLote: string,
): Promise<
  | { ok: true; data: { criados: number; ignorados: number; erros: string[] } }
  | { ok: false; error: string }
> {
  if (!fonteLote || !/^[a-z0-9_-]{3,60}$/.test(fonteLote)) {
    return { ok: false, error: 'fonte_lote inválido (use minúsculas, dígitos, - _; 3-60 chars)' };
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, error: 'Nenhuma linha detectada.' };
  }
  if (rows.length > MAX_LINHAS) {
    return { ok: false, error: `Máximo ${MAX_LINHAS} linhas por import.` };
  }

  const auth = await exigirPerfil(['admin', 'gestao']);
  if (!auth.ok) return { ok: false, error: auth.error };
  const user = { id: auth.userId };

  const supabase = await createClient();

  const erros: string[] = [];
  const validos = rows
    .map((r, i) => {
      const cnj = normalizarCnj(r.numero_processo);
      if (!cnj) {
        erros.push(`L${i + 1}: CNJ inválido`);
        return null;
      }
      if (!r.tribunal) {
        erros.push(`L${i + 1}: tribunal ausente`);
        return null;
      }
      return {
        numero_processo: cnj,
        numero_precatorio: r.numero_precatorio,
        numero_rp: r.numero_rp,
        tribunal: r.tribunal,
        esfera: r.esfera,
        ente_devedor_nome: r.ente_devedor_nome,
        natureza_credito: r.natureza_credito,
        tipo_requisicao: r.tipo_requisicao,
        valor_face: r.valor_face,
        autuacao_data: r.autuacao_data,
        vencimento_ano: r.vencimento_ano,
        vara_origem: r.vara_origem,
        qtd_rps: r.qtd_rps,
        fonte_lote: fonteLote,
        criado_por: user.id,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (validos.length === 0) {
    return { ok: false, error: `Nenhuma linha válida. ${erros.slice(0, 3).join(' · ')}` };
  }

  // Upsert por (numero_processo, fonte_lote) — se já existir, mantém o que tá
  const { data, error } = await supabase
    .from('prospeccao_precatorios')
    .upsert(validos, {
      onConflict: 'numero_processo,fonte_lote',
      ignoreDuplicates: true,
    })
    .select('id');

  if (error) return { ok: false, error: error.message };

  revalidatePath('/admin/prospeccao');
  return {
    ok: true,
    data: {
      criados: data?.length ?? 0,
      ignorados: validos.length - (data?.length ?? 0),
      erros,
    },
  };
}

/**
 * Descarta uma prospecção com motivo (não vai virar lead).
 * Broker usa quando: credor morreu, processo já foi vendido, sem interesse, etc.
 */
export async function descartarProspeccao(
  id: string,
  motivo: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!motivo || motivo.trim().length < 3) {
    return { ok: false, error: 'Motivo é obrigatório (mín 3 chars).' };
  }

  const auth = await exigirPerfil(['admin', 'gestao', 'broker']);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase
    .from('prospeccao_precatorios')
    .update({
      status: 'descartado',
      descartado_motivo: motivo.trim(),
      descartado_em: new Date().toISOString(),
    })
    .eq('id', id);

  if (error) return { ok: false, error: error.message };
  revalidatePath('/admin/prospeccao');
  return { ok: true };
}

/**
 * O que a Rita já sabe vai junto pro cartão: telefone, e-mail e CPF achados, e o
 * devedor e o valor que ela leu no processo. O credor já foi criado, então uma
 * falha aqui vai pro log e não desfaz a distribuição.
 */
async function completarNoCrm(ids: string[], o = { email: true }) {
  const sb = servicoContato();
  await levarContatoAoCrm(sb, ids, o).catch((e) => console.error('[contato] levar ao CRM:', e));
  await levarLeituraAoCrm(sb, ids).catch((e) => console.error('[triagem] levar ao CRM:', e));
}

/**
 * Vira uma prospecção em lead formal. Broker acabou de descobrir contato.
 *
 * Cria row em `leads` com nome vindo do Judit (ou digitado manual se Judit não rodou)
 * + telefone/email/notas. Marca prospeccao.status='lead_criado' + FK.
 */
export async function virarLead(
  prospeccaoId: string,
  input: { nome: string; telefone: string | null; email: string | null; notas: string | null },
): Promise<{ ok: true; leadId: string } | { ok: false; error: string }> {
  if (!input.nome || input.nome.trim().length < 2) {
    return { ok: false, error: 'Nome do credor obrigatório.' };
  }

  const auth = await exigirPerfil(['admin', 'gestao', 'broker']);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();

  // Vendido não entra no CRM. A tabela só abre para admin e gestão: para o
  // parceiro externo tudo segue como era (decisão do Mateo).
  const { data: linha } = await supabase
    .from('prospeccao_precatorios')
    .select('numero_processo, numero_precatorio, qtd_rps')
    .eq('id', prospeccaoId)
    .maybeSingle<{ numero_processo: string; numero_precatorio: string | null; qtd_rps: number }>();
  if (linha && (await semVendidos(supabase, [linha])).length === 0)
    return { ok: false, error: 'O credor já vendeu este precatório: não dá para mandar pro CRM.' };

  // Uma RPC em vez de INSERT + UPDATE separados: se o segundo passo falhasse,
  // sobrava lead órfão no CRM e o broker clicava de novo, duplicando.
  const { data: leadId, error } = await supabase.rpc('virar_prospeccao_em_lead', {
    p_prospeccao_id: prospeccaoId,
    p_nome: input.nome,
    p_telefone: input.telefone,
    p_email: input.email,
    p_notas: input.notas,
  });

  if (error) return { ok: false, error: error.message };
  if (!leadId) return { ok: false, error: 'Não foi possível criar o lead.' };
  await completarNoCrm([prospeccaoId], { email: auth.role !== 'broker' });

  revalidatePath('/admin/prospeccao');
  revalidatePath('/crm');
  return { ok: true, leadId: leadId as unknown as string };
}

/**
 * Distribuir: a gestão escolhe processos no Banco e manda pra equipe (pedido do
 * Renato em 03/12/2026). Cada processo vira um credor na etapa "Novo" do CRM,
 * na pasta de quem vai trabalhar. `donos[i]` recebe `ids[i]`; quem divide é a
 * janela (lib/prospeccao/distribuir.ts).
 *
 * Tudo ou nada, no banco (distribuir_processos, migration 060): se alguém
 * distribuiu um dos processos ao mesmo tempo, nada é criado e a tela avisa.
 */
export async function distribuirProcessos(
  ids: string[],
  donos: string[],
  dia: string,
): Promise<{ ok: true; qtd: number } | { ok: false; error: string }> {
  if (ids.length === 0) return { ok: false, error: 'Selecione ao menos um processo.' };
  if (ids.length !== donos.length) return { ok: false, error: 'Cada processo precisa de um dono.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return { ok: false, error: 'Dia inválido.' };

  const auth = await exigirPerfil(['admin', 'gestao']);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  // A função do banco confere se a conta está ativa, mas não o perfil. A
  // janela pode estar aberta desde antes de alguém mudar de perfil.
  const { data: contas, error: erroContas } = await supabase
    .from('usuarios')
    .select('id, ativo, perfil:perfis(slug)')
    .in('id', [...new Set(donos)])
    .returns<{ id: string; ativo: boolean; perfil: { slug: string } | null }[]>();
  if (erroContas) {
    console.error('[banco] conferir quem recebe:', erroContas.message);
    return { ok: false, error: 'Não consegui conferir quem vai receber. Tente de novo.' };
  }
  if (!todosRecebem(donos, contas))
    return {
      ok: false,
      error: 'Só estagiário recebe credor na distribuição. Atualize a página.',
    };
  const { data, error } = await supabase.rpc('distribuir_processos', {
    p_ids: ids,
    p_donos: donos,
    p_dia: dia,
  });
  if (error) return { ok: false, error: error.message };
  await completarNoCrm(ids);
  // Aviso no sino de quem recebeu (achado 7 do teste de 22/12): um por pessoa,
  // não um por credor. Fica aqui, e não na função do banco, porque ela roda
  // com o login da gestão, que não pode gravar aviso, e é tudo ou nada: um
  // aviso recusado desfaria a distribuição. Nunca lança erro.
  await avisarPastaNova({ donos, dia, autorId: auth.userId });

  revalidatePath('/admin/prospeccao');
  revalidatePath('/crm');
  return { ok: true, qtd: Number(data ?? ids.length) };
}

/**
 * Observação livre da gestão sobre um processo do banco (pedido do Renato em
 * 03/12/2026: "cria outra coluna e bota campo de observação"). Texto vazio
 * apaga a observação.
 */
export async function salvarObservacao(
  id: string,
  texto: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await exigirPerfil(['admin', 'gestao', 'broker']);
  if (!gate.ok) return { ok: false, error: gate.error };
  const t = texto.trim();
  if (t.length > 1000) return { ok: false, error: 'Observação longa demais (máx. 1.000 letras).' };

  const supabase = await createClient();
  const { error } = await supabase
    .from('prospeccao_precatorios')
    .update({
      observacao: t || null,
      observacao_por: t ? gate.userId : null,
      observacao_em: t ? new Date().toISOString() : null,
    })
    .eq('id', id);
  if (error) {
    console.error('[banco] falha ao salvar observação', error);
    return { ok: false, error: 'Não consegui salvar a observação.' };
  }
  revalidatePath('/admin/prospeccao');
  return { ok: true };
}
