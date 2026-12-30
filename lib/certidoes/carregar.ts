import type { SupabaseClient } from '@supabase/supabase-js';
import { cpfValido } from '@/lib/contato/normalizar';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { certidoesParaConferir, type ParaConferir } from './conferencia';
import type { DadosDoCredor } from './directdata';
import { avisosNoDia, type Papel } from './papel';
import { situacaoDasCertidoes, type SituacaoCertidao } from './situacao';
import { ehUf, type ConsultaFeita, type Uf } from './tipos';

/** Antes da migration 073 a tabela não existe: a tela segue como era. */
const SEM_TABELA = new Set(['PGRST205', '42P01']);

const JA_ASSINADA = new Set(['pagamento', 'finalizada', 'cancelada']);

export type CertidoesLidas =
  | {
      ok: true;
      certidoes: SituacaoCertidao[];
      conferir: ParaConferir[];
      /** O papel de cada arquivo anexado à mão, pelo id do documento. */
      papeis: Record<string, Papel>;
    }
  | { ok: false; semTabela: boolean };

/**
 * Em que pé está cada certidão desta operação. ok: false = não deu para saber (o
 * banco ainda não tem a tabela, ou a leitura falhou): a tela esconde o botão e
 * o servidor não libera nada com base nisso.
 */
export async function certidoesDaOperacao(
  sb: SupabaseClient,
  operacaoId: string,
): Promise<CertidoesLidas> {
  const [consultas, arquivos, op, cedente, lidos] = await Promise.all([
    sb
      .from('certidao_consultas')
      .select(
        'id, consulta, uf, status, resultado, resumo, detalhes, emitida_em, valida_ate, erro, documento_ids, created_at, concluida_em, criado_por',
      )
      .eq('operacao_id', operacaoId)
      .order('created_at', { ascending: false })
      .limit(200)
      .returns<ConsultaFeita[]>(),
    sb
      .from('documentos')
      .select('id, tipo, uploaded_at')
      .eq('operacao_id', operacaoId)
      .returns<{ id: string; tipo: string; uploaded_at: string }[]>(),
    sb
      .from('operacoes')
      .select('etapa_atual, cartorio_em')
      .eq('id', operacaoId)
      .maybeSingle<{ etapa_atual: string; cartorio_em: string | null }>(),
    sb
      .from('operacao_cedente')
      .select('uf')
      .eq('operacao_id', operacaoId)
      .maybeSingle<{ uf: string | null }>(),
    sb
      .from('documento_papeis')
      .select('documento_id, lido, avisos, valida_ate')
      .eq('operacao_id', operacaoId)
      .returns<
        { documento_id: string; lido: boolean; avisos: string[]; valida_ate: string | null }[]
      >(),
  ]);
  const erro = consultas.error ?? arquivos.error ?? op.error ?? cedente.error;
  if (erro) {
    const semTabela = SEM_TABELA.has(erro.code);
    if (!semTabela) console.error('[certidoes] não leu:', erro.message);
    return { ok: false, semTabela };
  }
  // No cartório a certidão tem que valer no dia marcado, não só hoje. Depois da
  // escritura assinada, vencer já não muda nada.
  const hoje = hojeEmSaoPaulo();
  const cartorio =
    op.data?.etapa_atual === 'cartorio' && op.data.cartorio_em
      ? hojeEmSaoPaulo(new Date(op.data.cartorio_em))
      : hoje;
  const uf = ufValida(cedente.data?.uf);
  const dia = JA_ASSINADA.has(op.data?.etapa_atual ?? '')
    ? '0000-01-01'
    : cartorio > hoje
      ? cartorio
      : hoje;
  // É só uma ajuda: sem ela a pessoa abre o arquivo e responde, como sempre foi.
  if (lidos.error && !SEM_TABELA.has(lidos.error.code))
    console.error('[certidoes] não leu os papéis:', lidos.error.message);
  const papeis = Object.fromEntries(
    (lidos.data ?? []).map((l) => {
      const papel = { lido: l.lido, avisos: l.avisos, validaAte: l.valida_ate };
      return [l.documento_id, { ...papel, avisos: avisosNoDia(papel, hoje, dia) }];
    }),
  );
  const certidoes = situacaoDasCertidoes({
    consultas: consultas.data ?? [],
    arquivos: arquivos.data ?? [],
    hojeIso: hoje,
    diaIso: dia,
    uf,
  });
  return {
    ok: true,
    certidoes,
    conferir: certidoesParaConferir(arquivos.data ?? [], consultas.data ?? [], uf, papeis),
    papeis,
  };
}

export function ufValida(v: string | null | undefined): Uf | null {
  const uf = (v ?? '').trim().toUpperCase();
  return ehUf(uf) ? uf : null;
}

/**
 * O que a busca precisa saber do credor. `impede` diz, em português de quem
 * opera, o que arrumar antes; sem o estado não impede: a tela pergunta na hora.
 */
export async function dadosParaPuxar(
  sb: SupabaseClient,
  operacaoId: string,
): Promise<{ credor: Omit<DadosDoCredor, 'uf'>; uf: Uf | null; impede: string | null }> {
  const [{ data: op }, { data: cedente }] = await Promise.all([
    sb
      .from('operacoes')
      .select('cedente_cpf, cedente_data_nascimento')
      .eq('id', operacaoId)
      .maybeSingle<{ cedente_cpf: string | null; cedente_data_nascimento: string | null }>(),
    sb
      .from('operacao_cedente')
      .select('uf, tipo_pessoa')
      .eq('operacao_id', operacaoId)
      .maybeSingle<{ uf: string | null; tipo_pessoa: string | null }>(),
  ]);
  const cpf = (op?.cedente_cpf ?? '').replace(/\D/g, '');
  const nascimento = op?.cedente_data_nascimento ?? '';
  return {
    credor: { cpf, nascimento },
    uf: ufValida(cedente?.uf),
    impede:
      cedente?.tipo_pessoa === 'juridica'
        ? 'O credor é uma empresa: por enquanto, as certidões dele são à mão.'
        : !cpfValido(cpf)
          ? 'O CPF do credor está errado. Peça à gestão para usar Corrigir dados.'
          : !/^(19|20)\d{2}-\d{2}-\d{2}$/.test(nascimento) || nascimento >= hojeEmSaoPaulo()
            ? 'Falta a data de nascimento do credor. Preencha em Documentos, etapa 2.'
            : null,
  };
}
