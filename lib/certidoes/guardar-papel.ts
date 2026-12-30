import { BUCKET_DOCUMENTOS } from '@/lib/documentos/arquivo';
import { createServiceClient } from '@/lib/supabase/service';
import { lerPapel } from './ler-papel';
import { NAO_LIDO, TIPOS_QUE_LE } from './papel';

/** A pessoa está esperando o envio terminar: passou disto, segue sem conferir. */
const LIMITE_MS = 10_000;

/**
 * Confere o papel que acabou de ser anexado à mão e guarda o resultado para a
 * tela. Só para o servidor, depois de conferir a pessoa. Nunca lança e nunca
 * desfaz o envio: sem isto, o arquivo só fica sem conferência.
 */
export async function guardarPapel(doc: {
  id: string;
  operacaoId: string;
  tipo: string;
  caminho: string;
  mime: string;
}): Promise<void> {
  if (!TIPOS_QUE_LE.has(doc.tipo)) return;
  let relogio: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      conferir(doc),
      new Promise((_, falha) => {
        relogio = setTimeout(() => falha(new Error('demorou demais')), LIMITE_MS);
      }),
    ]);
  } catch (e) {
    console.error('[certidoes] não conferiu o papel:', doc.id, e instanceof Error ? e.message : e);
  } finally {
    clearTimeout(relogio);
  }
}

async function conferir(doc: Parameters<typeof guardarPapel>[0]) {
  const sb = createServiceClient();
  const ler = async () => {
    if (doc.mime !== 'application/pdf') return NAO_LIDO;
    const [arquivo, op] = await Promise.all([
      sb.storage.from(BUCKET_DOCUMENTOS).download(doc.caminho),
      sb
        .from('operacoes')
        .select('cedente_nome, cedente_cpf')
        .eq('id', doc.operacaoId)
        .single<{ cedente_nome: string; cedente_cpf: string | null }>(),
    ]);
    if (arquivo.error) throw arquivo.error;
    if (op.error) throw new Error(op.error.message);
    return lerPapel(new Uint8Array(await arquivo.data.arrayBuffer()), {
      tipo: doc.tipo,
      cpf: op.data.cedente_cpf,
      nome: op.data.cedente_nome,
    });
  };
  const papel = await ler();
  const { error } = await sb.from('documento_papeis').upsert({
    documento_id: doc.id,
    operacao_id: doc.operacaoId,
    lido: papel.lido,
    avisos: papel.avisos,
    valida_ate: papel.validaAte,
  });
  if (error) throw new Error(error.message);
}
