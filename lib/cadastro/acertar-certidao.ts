import { createServiceClient } from '@/lib/supabase/service';
import { cadastroLigado, lerLinhas } from './guardar';
import { papeisDoCredor } from './juntar';
import { documentosQueALe, leituraDe, type Documento } from './situacao';

/**
 * O estado civil virou "Casado", e a lista passa a pedir a certidão de
 * casamento. Se a IA viu que o arquivo posto como nascimento já é ela, troca o
 * tipo, para ninguém ter que enviar de novo. Só a que é do credor com certeza: a
 * ilegível, a sem nome e a de outra pessoa ficam onde estão, e a lista continua
 * pedindo a certidão.
 *
 * Só para o servidor, depois de salvar: `documentos` não aceita mudança com o
 * login da pessoa. Nunca derruba quem chama: o cadastro já foi gravado.
 */
export async function acertarTipoDaCertidao(
  operacaoId: string,
  operacao: { nome: string; cpf: string | null },
): Promise<void> {
  if (!cadastroLigado()) return;
  try {
    const sb = createServiceClient();
    const { data, error } = await sb
      .from('documentos')
      .select('id, tipo, storage_path, uploaded_at')
      .eq('operacao_id', operacaoId)
      // As duas: a frente que diz de quem é o verso pode já estar no tipo certo.
      .in('tipo', ['certidao_nascimento', 'certidao_casamento'])
      .returns<Documento[]>();
    if (error) throw new Error(`ler os documentos: erro ${error.code}`);
    const documentos = documentosQueALe(operacaoId, data);
    const linhas = await lerLinhas(sb, documentos);

    const lidas = documentos.flatMap((d) => leituraDe(d, linhas.get(d.id)) ?? []);
    const trocar = papeisDoCredor(lidas, operacao).filter(
      (p) => p.linha === 'certidao_nascimento' && p.resultado.tipo === 'certidao_casamento',
    );
    if (trocar.length === 0) return;
    const { error: erroMudar } = await sb
      .from('documentos')
      .update({ tipo: 'certidao_casamento' })
      .eq('operacao_id', operacaoId)
      .eq('tipo', 'certidao_nascimento')
      .in(
        'id',
        trocar.map((p) => p.documentoId),
      );
    if (erroMudar) throw new Error(`trocar o tipo: erro ${erroMudar.code}`);
  } catch (e) {
    console.error(
      '[cadastro] não acertou o tipo da certidão:',
      operacaoId,
      e instanceof Error ? e.message : 'erro',
    );
  }
}
