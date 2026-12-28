import { toast } from 'sonner';
import { getSignedUrl } from './documentos-actions';

/** Abre o arquivo em outra aba. Chamar direto do clique. */
export async function abrirArquivo(caminho: string): Promise<void> {
  // A aba abre já no clique: aberta depois de esperar o link, o navegador
  // trata como popup e barra.
  const aba = window.open('', '_blank');
  if (aba) aba.opener = null;
  // Sem internet a chamada estoura, e o erro derrubaria a tela com o que já foi escrito.
  const r = await getSignedUrl(caminho).catch(() => null);
  if (!r?.ok || !r.data?.url) {
    aba?.close();
    toast.error('Não foi possível abrir o arquivo. Tente de novo.');
    return;
  }
  if (aba) aba.location.href = r.data.url;
  else toast.error('O navegador bloqueou a janela. Libere popups para este site e tente de novo.');
}
