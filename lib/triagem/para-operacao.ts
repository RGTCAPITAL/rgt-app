import { veSoOSeu } from '@/lib/auth/perfis';
import { mascararCnj, normalizarCnj } from '@/lib/djen/mappers';
import { acoesDisponiveis, type ContextoFluxo } from '@/lib/fluxo/passagens';
import { createServiceClient } from '@/lib/supabase/service';
import type { Decisao, ResultadoTriagem } from './schema';

/**
 * A análise que a IA fez do processo no Banco, dentro da operação, para o
 * advogado (decisão do Mateo de 23/12/2026). Ele não abre mais o Banco, então
 * recebe só este recorte: nada da ligação, do valor ou do custo da leitura.
 */
export type AnaliseBanco = {
  decisao: Decisao;
  motivo: string;
  fase: string;
  provas: { trecho: string; data: string; confere: boolean }[];
  duvidas: { pergunta: string; resposta: string }[];
  pendencias: string[];
  /** Quando a IA leu (ISO). */
  data: string;
};

/**
 * O advogado da operação, enquanto ela não encerra; e o admin, quando é ele
 * quem pode dar o parecer. Broker e estagiário nunca.
 */
export function podeVerAnalise(c: ContextoFluxo): boolean {
  if (veSoOSeu(c.perfil) || ['finalizada', 'cancelada'].includes(c.etapa)) return false;
  if (c.juridicoId !== null && c.juridicoId === c.userId) return true;
  return c.perfil === 'admin' && acoesDisponiveis(c).some((a) => a.acao === 'aprovar_juridico');
}

export type LeituraPronta = {
  decisao: Decisao;
  /** Leitura antiga pode não ter todos os campos. */
  resultado: Partial<ResultadoTriagem>;
  created_at: string;
};

/** Campo a campo, de propósito: campo novo na leitura não vai sozinho para a tela. */
export function recorteDaLeitura({ decisao, resultado: r, created_at }: LeituraPronta) {
  return {
    decisao,
    motivo: r.motivo_em_uma_frase ?? '',
    fase: r.fase ?? '',
    provas: (r.provas ?? []).map((p) => ({
      trecho: p.trecho,
      data: p.data,
      confere: Boolean(p.confere),
    })),
    duvidas: (r.duvidas ?? []).map((d) => ({ pergunta: d.pergunta, resposta: d.resposta })),
    pendencias: r.pendencias ?? [],
    data: created_at,
  } satisfies AnaliseBanco;
}

/**
 * A leitura pronta mais nova do processo, ou null se não há ou se falhou (o
 * cartão some, a operação abre). Usa a chave do servidor: só chamar com o `ctx`
 * de `carregarContextoFluxo`, que leu a operação com o login da pessoa.
 */
export async function analiseDoBanco(
  ctx: ContextoFluxo,
  numeroProcesso: string,
): Promise<AnaliseBanco | null> {
  if (!podeVerAnalise(ctx)) return null;
  const cnj = normalizarCnj(numeroProcesso);
  if (cnj.length !== 20) return null;
  try {
    const sb = createServiceClient();
    // O mesmo processo pode estar em mais de uma linha (planilhas diferentes),
    // com ou sem a máscara do número.
    const { data: linhas, error } = await sb
      .from('prospeccao_precatorios')
      .select('id')
      .in('numero_processo', [cnj, mascararCnj(cnj)])
      .returns<{ id: string }[]>();
    if (error) throw new Error(error.message);
    if (!linhas?.length) return null;

    // Sem decisão = ainda lendo, ou a leitura falhou.
    const { data: leitura, error: erroLeitura } = await sb
      .from('processo_triagens')
      .select('decisao, resultado, created_at')
      .in(
        'prospeccao_id',
        linhas.map((l) => l.id),
      )
      .not('decisao', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<LeituraPronta>();
    if (erroLeitura) throw new Error(erroLeitura.message);
    return leitura ? recorteDaLeitura(leitura) : null;
  } catch (e) {
    console.error('[operacao] não leu a análise do Banco:', e instanceof Error ? e.message : e);
    return null;
  }
}
