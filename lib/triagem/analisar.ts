import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { getCliente } from '@/lib/ia/client';
import { buscarPorCnj } from '@/lib/djen/client';
import { normalizarCnj } from '@/lib/djen/mappers';
import { aplicarFreios, bomComDuvidaQueMata, montarPublicacoes } from './freios';
import { INSTRUCOES_TRIAGEM } from './instrucoes';
import { decisaoIASchema, type ResultadoTriagem } from './schema';

/**
 * A IA de triagem: lê as publicações, vai atrás do processo de origem quando
 * precisa, consulta o tribunal quando a dúvida pede e registra uma decisão. Só servidor; cada leitura custa
 * cerca de US$ 0,10, então quem chama confere perfil e limite antes.
 */

export const MODELO_TRIAGEM = 'claude-opus-5-5';

/** US$ por milhão de tokens (mesma tabela de lib/whatsapp/robo/claude.ts). */
const PRECO = { entrada: 4, saida: 20, cacheEscrita: 5, cacheLeitura: 0.2 };

/** Nos testes nenhum processo passou de 5 voltas. */
const MAX_VOLTAS = 8;

const FERRAMENTAS: Anthropic.Tool[] = [
  {
    name: 'ler_publicacoes',
    description:
      'Grátis. Lê as publicações do Diário de Justiça de um processo pelo número (20 dígitos).',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { numero: { type: 'string' } },
      required: ['numero'],
      additionalProperties: false,
    },
  },
  {
    name: 'consultar_tribunal',
    description:
      'PAGA, uma por processo. Busca o cadastro do processo no tribunal: partes, devedor, classe e andamentos. Só para dúvida que o Diário não resolveu e que muda a decisão.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { numero: { type: 'string' } },
      required: ['numero'],
      additionalProperties: false,
    },
  },
  {
    name: 'registrar_decisao',
    description: 'Registra a decisão final do processo.',
    strict: true,
    input_schema: z.toJSONSchema(decisaoIASchema) as Anthropic.Tool.InputSchema,
  },
];

export type Leitura = { custoUsd: number } & (
  { ok: true; resultado: ResultadoTriagem } | { ok: false; erro: string }
);

function custo(u: Anthropic.Usage): number {
  return (
    (u.input_tokens * PRECO.entrada +
      u.output_tokens * PRECO.saida +
      (u.cache_creation_input_tokens ?? 0) * PRECO.cacheEscrita +
      (u.cache_read_input_tokens ?? 0) * PRECO.cacheLeitura) /
    1_000_000
  );
}

/** Nunca lança: o que já foi gasto precisa voltar pra quem grava, mesmo no erro. */
export async function analisarProcesso(
  numero: string,
  hoje: string,
  consultarTribunal: (cnj: string) => Promise<string>,
): Promise<Leitura> {
  const cnj = normalizarCnj(numero);
  const lidos: string[] = [];
  let custoUsd = 0;
  let consultou = false;
  let avisou = false;

  try {
    if (cnj.length !== 20) return { ok: false, erro: 'Número de processo inválido.', custoUsd };
    const cliente = getCliente();
    const mensagens: Anthropic.MessageParam[] = [
      {
        role: 'user',
        content: `Hoje é ${hoje}. Processo ${cnj}. Analise e registre a decisão.`,
      },
    ];

    for (let volta = 0; volta < MAX_VOLTAS; volta++) {
      const r = await cliente.messages.create({
        model: MODELO_TRIAGEM,
        max_tokens: 16_000,
        output_config: { effort: 'medium' },
        cache_control: { type: 'ephemeral' },
        system: INSTRUCOES_TRIAGEM,
        tools: FERRAMENTAS,
        messages: mensagens,
      });
      custoUsd += custo(r.usage);
      if (r.stop_reason === 'refusal')
        return { ok: false, erro: 'A IA recusou ler este processo.', custoUsd };
      if (r.stop_reason === 'max_tokens')
        return { ok: false, erro: 'A resposta da IA ficou grande demais.', custoUsd };

      mensagens.push({ role: 'assistant', content: r.content });
      const pedidos = r.content.filter((b) => b.type === 'tool_use');
      if (pedidos.length === 0) {
        mensagens.push({ role: 'user', content: 'Registre a decisão com registrar_decisao.' });
        continue;
      }

      const respostas: Anthropic.ToolResultBlockParam[] = [];
      for (const p of pedidos) {
        const responder = (content: string, is_error = false) =>
          respostas.push({ type: 'tool_result', tool_use_id: p.id, content, is_error });

        if (p.name === 'ler_publicacoes') {
          const n = normalizarCnj(String((p.input as { numero?: unknown }).numero ?? ''));
          if (n.length !== 20) {
            responder('O número precisa ter 20 dígitos.', true);
            continue;
          }
          const texto = montarPublicacoes(await buscarPorCnj(n));
          lidos.push(texto);
          responder(texto);
        } else if (p.name === 'consultar_tribunal') {
          const n = normalizarCnj(String((p.input as { numero?: unknown }).numero ?? ''));
          if (lidos.length === 0) {
            responder('Leia as publicações antes de gastar uma consulta.', true);
          } else if (consultou) {
            responder('Limite de uma consulta por processo.', true);
          } else if (
            n !== cnj &&
            !(n.length === 20 && normalizarCnj(lidos.join(' ')).includes(n))
          ) {
            // Número que não é deste processo nem foi citado no texto: seria
            // pagar por um processo que a IA inventou.
            responder('Esse número não aparece no que você leu.', true);
          } else {
            consultou = true;
            const texto = await consultarTribunal(n);
            lidos.push(texto);
            responder(texto);
          }
        } else if (p.name === 'registrar_decisao') {
          if (lidos.length === 0) {
            responder('Leia as publicações antes de decidir.', true);
            continue;
          }
          const d = decisaoIASchema.safeParse(p.input);
          if (d.success && bomComDuvidaQueMata(d.data) && !avisou) {
            avisou = true;
            responder(
              'Você marcou BOM, mas uma pendência diz que pode não servir. Resolva essa dúvida com as ferramentas. Se não der, é CONFERIR.',
              true,
            );
            continue;
          }
          if (d.success)
            return { ok: true, resultado: aplicarFreios(d.data, lidos.join('\n')), custoUsd };
          responder('Decisão fora do formato. Registre de novo.', true);
        } else {
          responder('Ferramenta desconhecida.', true);
        }
      }
      mensagens.push({ role: 'user', content: respostas });
    }
    return { ok: false, erro: 'A IA não chegou a uma decisão.', custoUsd };
  } catch (e) {
    console.error('[triagem] falhou:', e);
    const erro =
      e instanceof Anthropic.APIError
        ? 'A IA não respondeu. Pode ser falta de saldo ou instabilidade.'
        : e instanceof Error
          ? e.message.slice(0, 300)
          : 'Falha desconhecida.';
    return { ok: false, erro, custoUsd };
  }
}
