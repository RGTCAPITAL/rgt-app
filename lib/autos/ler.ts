import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { getCliente } from '@/lib/ia/client';
import { mascararCnj } from '@/lib/djen/mappers';
import { tokensDe } from '@/lib/triagem/limites';
import { conferirParecer } from './conferir';
import { INSTRUCOES_AUTOS } from './instrucoes';
import { escolherPaginas, ondeFicam, tokensDaPagina, type Pagina } from './paginas';
import { lerPaginas, PdfError, recortar } from './pdf';
import { parecerIASchema, type ParecerIA, type ResultadoAutos } from './schema';

/**
 * A Rita lê os autos que o advogado enviou e escreve o rascunho do parecer. Só
 * servidor. Custa de alguns centavos a poucos dólares por leitura: quem chama
 * confere perfil e limite antes (lib/autos/guardar.ts).
 */

export const MODELO_AUTOS = 'claude-opus-5-5';
/** US$ por milhão de tokens. */
const PRECO = { entrada: 4, saida: 20 };
/** Raciocínio + resposta. */
const MAX_SAIDA = 32_000;
/** O servidor corta em 5 minutos: para antes, a tempo de gravar o erro. */
const PRAZO_MS = 4 * 60_000;
/** Folhas por recorte, e o total de recortes num pedido (o limite é 128 MB já em base64). */
const FOLHAS_POR_RECORTE = 50;
const MAX_BYTES_RECORTES = 80 * 1024 * 1024;

export type Preparo = {
  dentro: Pagina[];
  fora: Pagina[];
  paginas: number;
  blocos: Anthropic.ContentBlockParam[];
  /** O pior custo da leitura, para reservar no limite do dia. */
  custoMaximo: number;
};

/** Abre os PDFs e monta o que a IA vai ler. De graça: não chama a IA. */
export async function prepararAutos(arquivos: Uint8Array[]): Promise<Preparo> {
  const todas: Pagina[] = [];
  for (const [i, bytes] of arquivos.entries()) todas.push(...(await lerPaginas(bytes, i + 1)));
  if (todas.length === 0) throw new PdfError('O arquivo não tem nenhuma página.');

  const escolha = escolherPaginas(todas);
  const semLer = [...escolha.fora];
  const dentro: Pagina[] = [];
  const blocos: Anthropic.ContentBlockParam[] = [];
  let bytesRecortes = 0;
  let texto: string[] = [];
  const soltarTexto = () => {
    if (texto.length > 0) blocos.push({ type: 'text', text: texto.join('\n\n') });
    texto = [];
  };

  for (let i = 0; i < escolha.dentro.length; i++) {
    const p = escolha.dentro[i];
    if (!p.imagem) {
      texto.push(`[arquivo ${p.arquivo}, página ${p.pagina}]\n${p.texto || '(página em branco)'}`);
      dentro.push(p);
      continue;
    }
    // As folhas digitalizadas seguidas vão juntas, num recorte do PDF.
    const folhas = [p];
    while (folhas.length < FOLHAS_POR_RECORTE) {
      const q = escolha.dentro[i + 1];
      if (!q?.imagem || q.arquivo !== p.arquivo) break;
      folhas.push(q);
      i++;
    }
    const pdf = await recortar(
      arquivos[p.arquivo - 1],
      folhas.map((f) => f.pagina),
    );
    if (!pdf || bytesRecortes + pdf.byteLength > MAX_BYTES_RECORTES) {
      semLer.push(...folhas);
      continue;
    }
    bytesRecortes += pdf.byteLength;
    dentro.push(...folhas);
    texto.push(
      `As próximas ${folhas.length} folhas são digitalizadas. Na ordem: arquivo ${p.arquivo}, ${ondeFicam(folhas, 1)}.`,
    );
    soltarTexto();
    blocos.push({
      type: 'document',
      source: {
        type: 'base64',
        media_type: 'application/pdf',
        data: Buffer.from(pdf).toString('base64'),
      },
    });
  }
  soltarTexto();
  if (dentro.length === 0)
    throw new PdfError('Não consegui ler nenhuma página. Salve o PDF de novo e envie outra vez.');

  const entrada =
    dentro.reduce((a, p) => a + tokensDaPagina(p), 0) + tokensDe(INSTRUCOES_AUTOS.length) + 3_000;
  return {
    dentro,
    fora: semLer.sort((a, b) => a.arquivo - b.arquivo || a.pagina - b.pagina),
    paginas: todas.length,
    blocos,
    custoMaximo: (entrada * PRECO.entrada + MAX_SAIDA * PRECO.saida) / 1_000_000,
  };
}

export type LeituraAutos = { custoUsd: number } & (
  { ok: true; resultado: ResultadoAutos } | { ok: false; erro: string }
);

/** Nunca lança: o que já foi gasto volta para quem grava, mesmo no erro. */
export async function lerAutos(
  p: Preparo,
  ctx: { numero: string; hoje: string; arquivos: number },
): Promise<LeituraAutos> {
  const cortou =
    p.fora.length > 0
      ? ` Os autos não couberam inteiros: ficaram sem leitura ${ondeFicam(p.fora, ctx.arquivos)}. Se algum ponto depender delas, trate como "nao_consta" e diga em "falta".`
      : ' Estes são todos os arquivos que o advogado enviou.';
  let comecou = false;
  const prazo = AbortSignal.timeout(PRAZO_MS);
  try {
    const fluxo = getCliente().messages.stream(
      {
        model: MODELO_AUTOS,
        max_tokens: MAX_SAIDA,
        output_config: { effort: 'high', format: zodOutputFormat(parecerIASchema) },
        system: INSTRUCOES_AUTOS,
        messages: [
          {
            role: 'user',
            content: [
              ...p.blocos,
              {
                type: 'text',
                text: `Hoje é ${ctx.hoje}. O crédito em análise é o do processo ${mascararCnj(ctx.numero)}.${cortou} Prepare o parecer.`,
              },
            ],
          },
        ],
      },
      { signal: prazo, maxRetries: 1 },
    );
    fluxo.on('message', () => (comecou = true));
    fluxo.on('streamEvent', () => (comecou = true));
    const r = await fluxo.finalMessage();
    const u = r.usage;
    const custoUsd = (u.input_tokens * PRECO.entrada + u.output_tokens * PRECO.saida) / 1_000_000;
    if (r.stop_reason === 'refusal')
      return { ok: false, erro: 'A IA recusou ler estes autos.', custoUsd };
    if (r.stop_reason === 'max_tokens' || !r.parsed_output)
      return { ok: false, erro: 'A resposta da IA veio incompleta. Tente de novo.', custoUsd };
    return {
      ok: true,
      custoUsd,
      resultado: conferirParecer(r.parsed_output as ParecerIA, {
        numero: ctx.numero,
        dentro: p.dentro,
        fora: p.fora,
        arquivos: ctx.arquivos,
      }),
    };
  } catch (e) {
    console.error('[autos] leitura falhou:', e instanceof Error ? e.message : e);
    // Caiu depois de começar a responder: os autos já foram lidos e cobrados.
    const custoUsd = comecou || prazo.aborted ? p.custoMaximo : 0;
    const ocupada = e instanceof Anthropic.APIError && [429, 529].includes(e.status ?? 0);
    return {
      ok: false,
      custoUsd,
      erro: prazo.aborted
        ? 'A leitura demorou demais. Tente de novo ou envie só as peças principais.'
        : ocupada
          ? 'A IA está ocupada agora. Tente de novo em alguns minutos.'
          : 'A leitura caiu no meio. Tente de novo.',
    };
  }
}
