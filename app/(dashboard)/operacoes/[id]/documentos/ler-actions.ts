'use server';

import { after } from 'next/server';
import { USA_IA_CADASTRO } from '@/lib/auth/perfis';
import { exigirPerfil } from '@/lib/auth/roles';
import { cadastroGravado, type LinhaCedente, type OperacaoDoCedente } from '@/lib/cadastro/gravado';
import {
  cadastroLigado,
  lerLinhas,
  pegarParaLer,
  rodarLeituras,
  situacaoDaIA,
} from '@/lib/cadastro/guardar';
import type { Campos, Proposta } from '@/lib/cadastro/juntar';
import {
  documentosQueALe,
  montarProposta,
  NAO_COMECOU,
  situacaoDoArquivo,
  VOLTA_AMANHA,
  type Documento,
  type Falha,
  type SituacaoIA,
} from '@/lib/cadastro/situacao';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';

/**
 * "Preencher com IA": o clique manda ler o que é novo e responde na hora; a
 * leitura roda no servidor, dentro do `maxDuration` da página, e a tela pergunta
 * de tempos em tempos. Nada é gravado no cadastro: quem salva é a pessoa.
 */

type Erro = { ok: false; error: string };

/** Quantos arquivos um clique manda ler. O que passar disso fica para o próximo. */
const MAX_ARQUIVOS = 8;

type Op = { cedente_nome: string; cedente_cpf: string | null } & OperacaoDoCedente;

/** Tudo com o login da pessoa: o que ela não enxerga não é lido nem devolvido. */
async function abrir(operacaoId: string) {
  const quem = await exigirPerfil(USA_IA_CADASTRO);
  if (!quem.ok) return quem;
  if (!cadastroLigado())
    return { ok: false as const, error: 'A leitura com IA está desligada. Preencha à mão.' };

  const supabase = await createClient();
  const [op, docs, cedente] = await Promise.all([
    supabase
      .from('operacoes')
      .select('cedente_nome, cedente_cpf, cedente_data_nascimento, cedente_estado_civil')
      .eq('id', operacaoId)
      .maybeSingle<Op>(),
    supabase
      .from('documentos')
      .select('id, tipo, storage_path, uploaded_at')
      .eq('operacao_id', operacaoId)
      .order('uploaded_at')
      .returns<Documento[]>(),
    supabase
      .from('operacao_cedente')
      .select('*')
      .eq('operacao_id', operacaoId)
      .maybeSingle<LinhaCedente>(),
  ]);
  const erro = op.error ?? docs.error ?? cedente.error;
  if (erro) {
    console.error('[cadastro] não abriu a operação:', erro.code);
    return { ok: false as const, error: 'Não deu para abrir a operação. Tente de novo.' };
  }
  if (!op.data) return { ok: false as const, error: 'Operação não encontrada.' };
  return {
    ok: true as const,
    userId: quem.userId,
    operacao: { nome: op.data.cedente_nome, cpf: op.data.cedente_cpf },
    gravado: cadastroGravado(op.data, cedente.data),
    documentos: documentosQueALe(operacaoId, docs.data ?? []),
  };
}

/**
 * O clique em "Preencher com IA".
 *
 * @returns lendo   quantos arquivos estão sendo lidos agora. Zero: nada novo, e a
 *                  tela já pode pedir a proposta em `verLeitura`.
 *          limite  a frase para mostrar no lugar do botão; null = pode ler.
 */
export async function lerDocumentos(
  operacaoId: string,
): Promise<{ ok: true; lendo: number; limite: string | null } | Erro> {
  const aberta = await abrir(operacaoId);
  if (!aberta.ok) return aberta;
  const { documentos, gravado, userId } = aberta;
  if (gravado.tipo_pessoa === 'juridica')
    return { ok: false, error: 'A IA só lê documentos de pessoa física. Preencha à mão.' };

  const sb = createServiceClient();
  try {
    const linhas = await lerLinhas(sb, documentos);
    const { lendo, limite } = await situacaoDaIA(sb, documentos, linhas);
    if (limite) return { ok: true, lendo, limite };

    // Os últimos enviados primeiro: costumam ser a foto refeita.
    const novos = documentos
      .filter((d) => situacaoDoArquivo(linhas.get(d.id)) === 'novo')
      .slice(-MAX_ARQUIVOS);
    const tentativas = await Promise.allSettled(
      novos.map((d) => pegarParaLer(sb, d, linhas.get(d.id), userId)),
    );
    const vezes = tentativas.flatMap((t) => (t.status === 'fulfilled' && t.value) || []);
    // Mesmo que um deles tenha dado erro: os que já estão marcados têm que ser lidos.
    if (vezes.length > 0) after(() => rodarLeituras(sb, vezes));
    const erros = tentativas.flatMap((t) => (t.status === 'rejected' ? [t.reason] : []));
    if (erros.length > 0 && erros.length === novos.length) throw erros[0];
    return { ok: true, lendo: lendo + novos.length - erros.length, limite: null };
  } catch (e) {
    console.error('[cadastro] não começou:', e instanceof Error ? e.message : 'erro');
    return { ok: false, error: NAO_COMECOU };
  }
}

/** O que veio do navegador: só texto, e curto. */
const soTextos = (f: unknown): Campos =>
  Object.fromEntries(
    Object.entries(f && typeof f === 'object' ? f : {}).flatMap(([k, v]) =>
      typeof v === 'string' ? [[k, v.slice(0, 500)]] : [],
    ),
  );

/**
 * A tela pergunta a cada 3 segundos e quando volta a ficar visível. Não gasta
 * nada. O CPF é o de agora: se corrigiram no meio, a proposta já sai certa.
 *
 * @param formulario  o que está na tela agora, com o que a pessoa já digitou.
 * @param aoAbrir     o que estava no banco quando a tela abriu: o que a pessoa
 *                    apagou de lá para cá não volta.
 * @returns proposta  null enquanto ainda há arquivo sendo lido.
 */
export async function verLeitura(
  operacaoId: string,
  formulario: Campos,
  aoAbrir: Campos,
): Promise<{ ok: true; situacao: SituacaoIA; proposta: Proposta | null; falhas: Falha[] } | Erro> {
  const aberta = await abrir(operacaoId);
  if (!aberta.ok) return aberta;
  const { documentos, operacao, gravado } = aberta;
  try {
    const sb = createServiceClient();
    const linhas = await lerLinhas(sb, documentos);
    const situacao = await situacaoDaIA(sb, documentos, linhas);
    if (situacao.lendo > 0) return { ok: true, situacao, proposta: null, falhas: [] };
    const { proposta, falhas } = montarProposta({
      documentos,
      linhas,
      operacao,
      gravado,
      aoAbrir: soTextos(aoAbrir),
      formulario: soTextos(formulario),
      hoje: hojeEmSaoPaulo(),
    });
    return {
      ok: true,
      situacao,
      proposta,
      // Quem fala do limite é a faixa. Se ele já passou, o arquivo está entre os que faltam ler.
      falhas: falhas.filter((f) => f.texto !== VOLTA_AMANHA),
    };
  } catch (e) {
    console.error('[cadastro] não montou a proposta:', e instanceof Error ? e.name : 'erro');
    return { ok: false, error: 'Não deu para ver a leitura. Tente de novo.' };
  }
}
