import { exigirPerfil } from '@/lib/auth/roles';
import { carregarConferencia } from '@/lib/conferencia/carregar';
import { lerParaExportar, montarExcel, nomeDoExcel } from '@/lib/conferencia/exportar';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { createClient } from '@/lib/supabase/server';

/**
 * GET /admin/prospeccao/conferir/<id>/planilha: baixa a planilha preenchida. Só
 * admin e gestão; para os outros a página não existe (404), como a conferência.
 */

export const maxDuration = 60;

const naoExiste = () => new Response('Não encontrado', { status: 404 });

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const pessoa = await exigirPerfil(['admin', 'gestao']);
  if (!pessoa.ok) return naoExiste();
  const { id } = await params;
  const sb = await createClient();
  try {
    const resumo = await carregarConferencia(sb, id);
    if (!resumo) return naoExiste();
    const excel = montarExcel({ resumo, ...(await lerParaExportar(sb, id)) });
    return new Response(excel, {
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        // O nome só tem letra, número e hífen: não quebra o cabeçalho.
        'content-disposition': `attachment; filename="${nomeDoExcel(resumo.nome, hojeEmSaoPaulo())}"`,
        'cache-control': 'private, no-store',
      },
    });
  } catch (e) {
    console.error('[conferencia] não montou o Excel:', e instanceof Error ? e.message : e);
    return new Response('Não consegui montar a planilha agora. Tente de novo em um minuto.', {
      status: 500,
    });
  }
}
