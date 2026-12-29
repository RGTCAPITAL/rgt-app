import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { getCliente } from '@/lib/ia/client';
import { podeTerCobrado, tokensDe } from '@/lib/triagem/limites';
import { INSTRUCOES_CADASTRO } from './instrucoes';
import { ERRO_FOTO, ERRO_PDF, type ArquivoPreparado } from './preparar-arquivo';
import { leituraIASchema, type LeituraIA } from './schema';

/**
 * Uma leitura, um arquivo: assim os dados de duas pessoas não se misturam. Só
 * servidor, e custa dinheiro: quem chama confere perfil e limite antes.
 */

/** US$ por milhão de tokens. */
const PRECO = {
  'claude-opus-5-6': { entrada: 4, saida: 20 },
  'claude-sonnet-5-6': { entrada: 2, saida: 10 },
} as const;
export type ModeloCadastro = keyof typeof PRECO;
export const MODELO_CADASTRO: ModeloCadastro = 'claude-opus-5-6';

/** Raciocínio + resposta. */
const MAX_SAIDA = 6_000;
const PRAZO_MS = 75_000;

/**
 * O esquema sai direto do zod, sem o `zodOutputFormat` do SDK, por dois motivos:
 * ele troca as listas fechadas (enum) por um texto na descrição, que a IA não é
 * obrigada a seguir, e lança erro quando a resposta vem cortada, e aí se perde
 * quanto a leitura custou.
 */
const schema: Record<string, unknown> = z.toJSONSchema(leituraIASchema);
delete schema.$schema;
const TOKENS_FIXOS = tokensDe(INSTRUCOES_CADASTRO.length + JSON.stringify(schema).length) + 1_000;

export const SEM_RESPOSTA = 'A IA não respondeu. Tente de novo.';
const RECUSOU = 'A IA não leu este arquivo. Envie outra foto ou preencha à mão.';

const custo = (modelo: ModeloCadastro, entrada: number, saida: number) =>
  (entrada * PRECO[modelo].entrada + saida * PRECO[modelo].saida) / 1_000_000;

/** O pior custo da leitura em dólares, para reservar no limite do dia antes de chamar. */
export const custoMaximo = (
  arquivo: Pick<ArquivoPreparado, 'tokens'>,
  modelo: ModeloCadastro = MODELO_CADASTRO,
): number => custo(modelo, arquivo.tokens + TOKENS_FIXOS, MAX_SAIDA);

export type LeituraDocumento = {
  custoUsd: number;
  /** Zero quando a leitura caiu antes do fim: aí só se sabe o pior custo. */
  tokensEntrada: number;
  tokensSaida: number;
  ms: number;
} & ({ ok: true; resultado: LeituraIA } | { ok: false; erro: string });

/**
 * Nunca lança: o que já foi gasto volta para quem grava, mesmo no erro.
 *
 * @param codigo  o id do documento. É só o que vai para o registro do sistema,
 *                com o motivo e o número do pedido: a mensagem crua do erro e a
 *                resposta podem trazer nome, CPF e conta.
 */
export async function lerDocumento(
  codigo: string,
  arquivo: ArquivoPreparado,
  modelo: ModeloCadastro = MODELO_CADASTRO,
): Promise<LeituraDocumento> {
  const inicio = Date.now();
  const gasto = { custoUsd: 0, tokensEntrada: 0, tokensSaida: 0 };
  const falhou = (erro: string, motivo: string, pedido?: string | null): LeituraDocumento => {
    console.error('[cadastro] leitura falhou:', codigo, motivo, pedido ?? 'sem pedido');
    return { ok: false, erro, ...gasto, ms: Date.now() - inicio };
  };

  let comecou = false;
  const prazo = AbortSignal.timeout(PRAZO_MS);
  try {
    const fluxo = getCliente().messages.stream(
      {
        model: modelo,
        max_tokens: MAX_SAIDA,
        output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
        system: INSTRUCOES_CADASTRO,
        messages: [
          {
            role: 'user',
            content: [arquivo.bloco, { type: 'text', text: 'Transcreva este arquivo.' }],
          },
        ],
      },
      { signal: prazo, maxRetries: 0 },
    );
    fluxo.on('streamEvent', () => (comecou = true));
    const r = await fluxo.finalMessage();
    gasto.tokensEntrada = r.usage.input_tokens;
    gasto.tokensSaida = r.usage.output_tokens;
    gasto.custoUsd = custo(modelo, r.usage.input_tokens, r.usage.output_tokens);

    // Como texto: o SDK instalado ainda não conhece "schema_enforcement_failed".
    const parada: string | null = r.stop_reason;
    if (parada === 'refusal') return falhou(RECUSOU, parada, fluxo.request_id);
    if (parada !== 'end_turn')
      return falhou(SEM_RESPOSTA, parada ?? 'sem motivo', fluxo.request_id);
    const resultado = interpretar(r.content);
    if (!resultado) return falhou(SEM_RESPOSTA, 'fora do formato', fluxo.request_id);
    return { ok: true, resultado, ...gasto, ms: Date.now() - inicio };
  } catch (e) {
    // Caiu depois de o pedido sair: o arquivo pode ter sido lido e cobrado.
    if (comecou || prazo.aborted || podeTerCobrado(e, Date.now() - inicio))
      gasto.custoUsd = custoMaximo(arquivo, modelo);
    const api = e instanceof Anthropic.APIError ? e : null;
    if (api && recusouArquivo(api))
      return falhou(
        arquivo.bloco.type === 'document' ? ERRO_PDF : ERRO_FOTO,
        `arquivo recusado (${api.status})`,
        api.requestID,
      );
    const motivo = prazo.aborted ? 'prazo' : api?.status ? `erro ${api.status}` : 'queda';
    return falhou(SEM_RESPOSTA, motivo, api?.requestID);
  }
}

/** 400 também é conta sem saldo ou pedido malfeito: só culpa o arquivo se a API falar dele. */
const recusouArquivo = (e: InstanceType<typeof Anthropic.APIError>): boolean =>
  e.status === 413 || (e.status === 400 && /\b(pdf|image|document)\b/i.test(e.message));

function interpretar(conteudo: Anthropic.ContentBlock[]): LeituraIA | null {
  const texto = conteudo.filter((b) => b.type === 'text').at(-1)?.text ?? '';
  try {
    return leituraIASchema.safeParse(JSON.parse(texto)).data ?? null;
  } catch {
    return null;
  }
}
