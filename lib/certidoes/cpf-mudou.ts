import type { SupabaseClient } from '@supabase/supabase-js';
import { TIPOS_DE_CERTIDAO } from '@/lib/documentos/blocos';
import { createServiceClient } from '@/lib/supabase/service';

const PREFIXO = 'CPF antigo - ';

/**
 * O CPF do credor foi corrigido: as certidões e o Serasa que já chegaram são do
 * CPF antigo, que pode ser de outra pessoa. As respostas dos órgãos deixam de
 * valer (a tela pede para puxar de novo) e os arquivos saem da lista de
 * certidões. Nada é apagado: vão para "Documentos diversos" do cedente com
 * "CPF antigo" no nome, e o que foi gasto continua registrado.
 *
 * Os arquivos saem primeiro: se o resto falhar, a resposta do órgão ainda manda.
 * Ao contrário, uma certidão com processo viraria só "arquivo anexado".
 *
 * Só para o servidor, depois de conferir quem pediu: `documentos` e
 * `certidao_consultas` não aceitam mudança com o login da pessoa. Pode repetir.
 *
 * @returns quantas certidões e arquivos saíram; null = não deu, e então o CPF
 *          não pode mudar.
 */
export async function soltarCertidoesDoCpfAntigo(
  operacaoId: string,
  sb: SupabaseClient = createServiceClient(),
): Promise<number | null> {
  const { data: arquivos, error: erroLer } = await sb
    .from('documentos')
    .select('id, nome_original')
    .eq('operacao_id', operacaoId)
    .in('tipo', TIPOS_DE_CERTIDAO)
    .returns<{ id: string; nome_original: string }[]>();
  if (erroLer) return falhou(erroLer.message);

  const respostas = await Promise.all(
    (arquivos ?? []).map((a) =>
      sb
        .from('documentos')
        .update({ tipo: 'diversos_cedente', nome_original: PREFIXO + a.nome_original })
        .eq('id', a.id),
    ),
  );
  const erroMudar = respostas.find((r) => r.error)?.error;
  if (erroMudar) return falhou(erroMudar.message);

  const { data: consultas, error } = await sb
    .from('certidao_consultas')
    .update({
      status: 'falhou',
      resultado: null,
      uid: null,
      erro: 'O CPF do credor mudou. Puxe de novo.',
    })
    .eq('operacao_id', operacaoId)
    .neq('status', 'falhou')
    .select('id');
  if (error) return falhou(error.message);

  // As que já tinham falhado também eram do CPF antigo: sem isto, o próximo clique
  // reabriria o pedido antigo, ou a tela seguiria dizendo que o estado não o conhece.
  const { error: erroAntigas } = await sb
    .from('certidao_consultas')
    .update({ uid: null, erro: 'O CPF do credor mudou. Puxe de novo.' })
    .eq('operacao_id', operacaoId)
    .eq('status', 'falhou');
  if (erroAntigas) return falhou(erroAntigas.message);
  return (arquivos?.length ?? 0) + (consultas?.length ?? 0);
}

function falhou(mensagem: string): null {
  console.error('[certidoes] CPF mudou, as antigas ficaram:', mensagem);
  return null;
}
