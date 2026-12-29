'use server';

import { revalidatePath } from 'next/cache';
import { exigirPerfil } from '@/lib/auth/roles';
import { avisarCorrecao } from '@/lib/avisos/gravar';
import { avisoDadosCorrigidos, avisoJuntarCertidoes, avisoRefazerPreco } from '@/lib/avisos/textos';
import { buscarDepois } from '@/lib/certidoes/buscar-depois';
import { certidoesDaOperacao } from '@/lib/certidoes/carregar';
import { soltarCertidoesDoCpfAntigo } from '@/lib/certidoes/cpf-mudou';
import { travaDaEspera } from '@/lib/certidoes/situacao';
import { advogadoAtivo, mover } from '@/lib/fluxo/mover';
import { TAREFA } from '@/lib/fluxo/passagens';
import { maskCPF } from '@/lib/masks';
import { escreverRegistro, somarRegistro, type Mudanca } from '@/lib/operacoes/registro-correcao';
import { createClient } from '@/lib/supabase/server';
import { brl, colunasMudadas, mudancasDaLinha } from '../../nova/linha';
import { lerParaCorrigir } from './ler';
import {
  chavePixMuda,
  efeitosDaCorrecao,
  errosDaCorrecao,
  ETAPAS_QUE_CORRIGEM,
  formularioDaOperacao,
  linhasDaCorrecao,
  type Formulario,
} from './regras';

type Resposta = { ok: true; aviso?: string } | { ok: false; error: string };

const MUDOU = 'Os dados mudaram agora há pouco. Atualize a página.';

/** O preço e tudo o que o acompanha: sozinho, um deles contaria uma história falsa. */
const SEM_PRECO = {
  preco_proposto: null,
  preco_proposto_em: null,
  preco_proposto_por: null,
  preco_justificativa: null,
  fator_loa_id: null,
  preco_aceito: null,
};

/**
 * Corrige os dados de uma operação já criada (desenho de 29/12/2026:
 * RGT-OS/knowledge/plano-defeitos-2026-12-28.md, 1A). Só admin e gestão, até a
 * DD Fiscal. O que a correção puxa junto está em regras.ts, que a tela usa para
 * avisar antes; aqui tudo é conferido de novo com a operação que está no banco.
 *
 * @param lidaEm  `updated_at` de quando a tela abriu: se a operação mudou de lá
 *                para cá, o "estava X" da tela já não é verdade.
 */
export async function corrigirDados(
  operacaoId: string,
  entrada: { form: Formulario; motivo: string; lidaEm: string },
): Promise<Resposta> {
  const quem = await exigirPerfil(['admin', 'gestao']);
  if (!quem.ok) return quem;

  const { form, lidaEm } = entrada;
  const motivo = String(entrada.motivo ?? '').trim();
  if (!motivo) return { ok: false, error: 'Escreva o motivo da correção.' };
  if (!form?.s1 || !form.s2) return { ok: false, error: MUDOU };

  const supabase = await createClient();
  const op = await lerParaCorrigir(supabase, operacaoId);
  if (!op) return { ok: false, error: 'Operação não encontrada.' };
  if (!ETAPAS_QUE_CORRIGEM.includes(op.etapa_atual))
    return { ok: false, error: 'Para corrigir os dados, volte a etapa em "Mudar etapa".' };
  if (op.updated_at !== lidaEm) return { ok: false, error: MUDOU };

  const erro = Object.values(errosDaCorrecao(formularioDaOperacao(op), form))[0];
  if (erro) return { ok: false, error: erro };

  const { antes, depois } = linhasDaCorrecao(op, form);
  const colunas = colunasMudadas(antes, depois);
  const [entes, eu, repetida] = await Promise.all([
    supabase
      .from('entes_devedores')
      .select('id, nome, situacao')
      .in(
        'id',
        [antes.ente_devedor_id, depois.ente_devedor_id].filter((id) => id !== null),
      )
      .returns<{ id: string; nome: string; situacao: string }[]>(),
    supabase
      .from('usuarios')
      .select('nome, perfil:perfis(permissoes)')
      .eq('id', quem.userId)
      .maybeSingle<{
        nome: string | null;
        perfil: { permissoes: Record<string, unknown> | null } | null;
      }>(),
    colunas.numero_processo
      ? supabase
          .from('operacoes')
          .select('id')
          // Operação antiga pode estar gravada só com os números.
          .in('numero_processo', [
            colunas.numero_processo,
            colunas.numero_processo.replace(/\D/g, ''),
          ])
          .neq('id', operacaoId)
          .limit(1)
      : null,
  ]);
  const JA_EXISTE = 'Já existe uma operação para este processo. Confira o número.';
  if (entes.error ?? repetida?.error)
    return { ok: false, error: 'Não deu para conferir os dados agora. Tente de novo.' };
  if (repetida?.data?.length) return { ok: false, error: JA_EXISTE };
  // O banco recusa estes dois. Aqui é antes de tirar as certidões do lugar.
  const enteNovo = entes.data?.find((e) => e.id === colunas.ente_devedor_id);
  if (enteNovo?.situacao === 'regime_especial' && quem.role !== 'admin')
    return { ok: false, error: 'Este ente está em regime especial: só o admin pode escolher.' };
  if (colunas.esfera === 'municipal' && !eu.data?.perfil?.permissoes?.['pode_esfera_municipal'])
    return { ok: false, error: 'A esfera municipal está bloqueada: só o admin pode escolher.' };

  const mudancas: Mudanca[] = mudancasDaLinha(
    antes,
    depois,
    (id) => entes.data?.find((e) => e.id === id)?.nome ?? 'não identificado',
  );
  if (!Object.keys(colunas).length || !mudancas.length)
    return { ok: false, error: 'Nenhum dado mudou.' };

  const efeitos = efeitosDaCorrecao(op, antes, depois);
  const trocaPix = efeitos.cpfMudou && chavePixMuda(op.cedente, antes.cedente_cpf);
  if (trocaPix)
    mudancas.push({
      rotulo: 'Chave Pix',
      estava: maskCPF(antes.cedente_cpf),
      fica: maskCPF(depois.cedente_cpf),
    });

  // As certidões saem antes de o CPF mudar. Se algo falhar no meio, o pior que
  // acontece é puxar de novo; ao contrário, valeria a certidão de outra pessoa.
  let sairam = 0;
  if (efeitos.certidoesSaem) {
    const lidas = await certidoesDaOperacao(supabase, operacaoId);
    if (!lidas.ok)
      return { ok: false, error: 'Não deu para ver as certidões agora. Tente de novo.' };
    const espera = travaDaEspera(lidas.certidoes);
    if (espera) {
      buscarDepois(operacaoId);
      return { ok: false, error: espera };
    }
    const n = await soltarCertidoesDoCpfAntigo(operacaoId);
    if (n === null)
      return { ok: false, error: 'Não deu para tirar as certidões do CPF antigo. Tente de novo.' };
    sairam = n;
  }
  const naoGravou = (error: string): Resposta => ({
    ok: false,
    error: sairam
      ? `${error} O CPF não mudou, mas as certidões já foram para Documentos diversos.`
      : error,
  });

  const registro = escreverRegistro({
    quem: eu.data?.nome ?? null,
    quando: new Date(),
    mudancas,
    preco:
      efeitos.apagaPreco || efeitos.mantemPreco
        ? {
            valor: brl(op.preco_proposto),
            situacao: efeitos.mantemPreco
              ? 'mantido'
              : op.preco_aceito === false
                ? 'recusado'
                : 'apagado',
          }
        : null,
    motivo,
  });
  const campos = { ...colunas, ...(efeitos.apagaPreco ? SEM_PRECO : {}) };

  let semRegistro = false;
  if (efeitos.vaiPara) {
    const movida = await mover(
      supabase,
      quem.userId,
      operacaoId,
      { ...op, cedente_nome: depois.cedente_nome },
      efeitos.vaiPara,
      registro,
      {
        campos,
        lidaEm,
        // O parceiro externo lê as tarefas da operação: os dados não vão nela.
        descricaoTarefa: 'Os dados foram corrigidos. Veja no Histórico.',
      },
    );
    if (!movida.ok) return naoGravou(traduzir(movida.error, JA_EXISTE));
    semRegistro = movida.semObservacao === true;
  } else {
    const { data, error } = await supabase
      .from('operacoes')
      .update(campos)
      .eq('id', operacaoId)
      .eq('updated_at', lidaEm)
      .select('id');
    if (error) return naoGravou(traduzir(error.message, JA_EXISTE));
    if (!data?.length) return naoGravou(MUDOU);
    semRegistro = !(await somarAoHistorico(supabase, operacaoId, registro));
  }

  // Daqui para baixo os dados já estão corrigidos: o que falhar vira aviso.
  const avisos = semRegistro
    ? ['Os dados foram corrigidos, mas o motivo não ficou registrado no Histórico.']
    : [];
  // Alguém pode ter clicado em "Puxar certidões" no meio, ainda com o CPF antigo.
  if (efeitos.certidoesSaem) {
    const n = await soltarCertidoesDoCpfAntigo(operacaoId);
    if (n === null) avisos.push('Confira as certidões: pode ter sobrado alguma do CPF antigo.');
    sairam += n ?? 0;
  }
  if (sairam) {
    if ((efeitos.vaiPara ?? op.etapa_atual) === 'due_diligence_fiscal')
      await reabrirTarefaDasCertidoes(supabase, operacaoId);
    if (op.dono_id !== quem.userId)
      await avisarCorrecao({
        operacaoId,
        destinatario: op.dono_id,
        texto: avisoJuntarCertidoes(depois.cedente_nome),
      });
  }
  if (trocaPix) {
    const mascarada = /\D/.test(op.cedente?.pix_chave?.trim() ?? '');
    const { error } = await supabase
      .from('operacao_cedente')
      .update({
        pix_chave: mascarada ? maskCPF(depois.cedente_cpf) : depois.cedente_cpf,
      })
      .eq('operacao_id', operacaoId);
    if (error) {
      console.error('[corrigir] a chave Pix ficou com o CPF antigo:', error.message);
      avisos.push('A chave Pix não mudou: troque em Documentos, etapa 2.');
    }
  }

  // O CPF podia estar errado e a conta certa: ninguém apaga, a pessoa confere.
  if (efeitos.certidoesSaem && op.cedente?.conta)
    avisos.push('Confira a conta do banco em Documentos, etapa 2.');

  if (efeitos.apagaPreco && op.dono_id !== quem.userId)
    await avisarCorrecao({
      operacaoId,
      destinatario: op.dono_id,
      texto: avisoRefazerPreco(depois.cedente_nome),
    });
  // Quando a operação volta para o advogado, a tarefa nova já avisa.
  const advogado = advogadoAtivo(op);
  if (op.etapa_atual === 'due_diligence_juridica' && !efeitos.vaiPara && advogado)
    await avisarCorrecao({
      operacaoId,
      destinatario: advogado,
      texto: avisoDadosCorrigidos(
        depois.cedente_nome,
        mudancas.map((m) => m.rotulo),
        efeitos.numeroMudou,
      ),
    });

  revalidatePath(`/operacoes/${operacaoId}`, 'layout');
  revalidatePath('/operacoes');
  return avisos.length ? { ok: true, aviso: avisos.join(' ') } : { ok: true };
}

/**
 * Na DD Fiscal, a tarefa "Certidões e Serasa" fecha sozinha quando os arquivos
 * chegam. Eles saíram: ela reabre. Não nasce outra, porque o aviso que o banco
 * manda ao criar esta tarefa diz que o jurídico acabou de aprovar.
 */
async function reabrirTarefaDasCertidoes(
  supabase: Awaited<ReturnType<typeof createClient>>,
  operacaoId: string,
) {
  const { data: ultima } = await supabase
    .from('tarefas')
    .select('id, status')
    .eq('operacao_id', operacaoId)
    .like('titulo', `${TAREFA.certidoes}:%`)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string; status: string }>();
  if (ultima?.status !== 'concluida') return;
  const { error } = await supabase
    .from('tarefas')
    .update({ status: 'pendente', concluida_em: null, concluida_por_id: null })
    .eq('id', ultima.id);
  if (error) console.error('[corrigir] não reabriu a tarefa das certidões:', error.message);
}

/** Junta o registro ao que já está escrito na etapa em que a operação está. */
async function somarAoHistorico(
  supabase: Awaited<ReturnType<typeof createClient>>,
  operacaoId: string,
  registro: string,
): Promise<boolean> {
  const { data: aberta, error: erroLer } = await supabase
    .from('etapas_operacao')
    .select('id, observacao')
    .eq('operacao_id', operacaoId)
    .is('saiu_em', null)
    .order('entrou_em', { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string; observacao: string | null }>();
  const { data, error } = aberta
    ? await supabase
        .from('etapas_operacao')
        .update({ observacao: somarRegistro(aberta.observacao, registro) })
        .eq('id', aberta.id)
        .select('id')
    : { data: null, error: erroLer };
  if (data?.length) return true;
  console.error('[corrigir] sem registro no Histórico:', error?.message ?? 'nenhuma etapa aberta');
  return false;
}

/** O banco compara só os números do processo: pega o repetido com outra máscara. */
function traduzir(mensagem: string, jaExiste: string): string {
  if (mensagem.includes('cnj_normalizado')) return jaExiste;
  if (mensagem.includes('violates check constraint')) {
    console.error('[corrigir] o banco recusou:', mensagem);
    return 'Um dos dados não combina com os outros. Confira e tente de novo.';
  }
  return mensagem;
}
