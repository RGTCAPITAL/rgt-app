import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { getCliente } from '@/lib/ia/client';
import { buscarPorCnj } from '@/lib/djen/client';
import { normalizarCnj } from '@/lib/djen/mappers';
import { aplicarFreios, bomComDuvidaQueMata, montarPublicacoes } from './freios';
import { INSTRUCOES_TRIAGEM } from './instrucoes';
import {
  cortarTexto,
  MAX_TEXTO_PRA_IA,
  MAX_TEXTO_TRIBUNAL,
  passageiro,
  podeTerCobrado,
  tokensDe,
} from './limites';
import { decisaoIASchema, type DecisaoIA, type ResultadoTriagem } from './schema';
import { SEM_DADOS, TEMPO_MIN_CONSULTA_MS } from './tribunal';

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

/**
 * Saída máxima de uma chamada (raciocínio + decisão). Nos testes nenhuma
 * passou de uns 3 mil; 8 mil limita o pior caso de uma chamada a US$ 0,16.
 */
const MAX_SAIDA = 8_000;

/**
 * Teto de uma leitura inteira, IA barata incluída: nos testes a mais cara custou
 * US$ 0,33. Antes de cada chamada o pior custo dela (contado por cima) é somado
 * ao que já foi gasto: se passar do teto, a leitura para.
 */
export const TETO_LEITURA_USD = 0.6;
/** Prazo de uma leitura inteira, contado do começo (IA barata incluída). */
export const PRAZO_LEITURA_MS = 5 * 60_000;
/** Uma chamada da IA forte espera no máximo isso (8 mil tokens a ~60 por segundo). */
const TEMPO_CHAMADA_MS = 150_000;
/** Com menos tempo que isso no prazo, não começa outra chamada. */
const TEMPO_MIN_CHAMADA_MS = 30_000;
/**
 * Tempo guardado, depois da consulta ao tribunal, pra IA decidir com os dados.
 * A decisão final costuma levar 20 a 40 s; se a chamada for cortada, a falha
 * fica registrada e a fila tenta de novo noutro dia (os dados ficam pagos). Se
 * havia decisão guardada, ela vale marcada como "não viu os dados", e a fila
 * relê de graça com eles.
 */
const TEMPO_PRA_DECIDIR_MS = 90_000;
/**
 * Tempo mínimo pra pedir que a IA leia o que chegou antes de decidir. Menor
 * que o guardado depois da consulta, pra um atraso pequeno da Judit ou do
 * Diário não fazer aceitar a decisão sem ler: uma chamada precisa de 30 s e
 * decidir leva 20 a 40 s.
 */
const TEMPO_PRA_OUTRA_DECISAO_MS = 60_000;
/**
 * Tokens que a recusa de uma decisão ("leia antes", dúvida) acrescenta. A
 * consulta ao tribunal reserva isso também, pra sempre caber o "leia antes".
 */
const FOLGA_RECUSA_TOKENS = 150;
const AVISO_ULTIMA = 'Esta é a sua última chamada: registre a decisão agora com registrar_decisao.';

export const ERRO_TETO = 'A leitura ficou longa demais e parou no meio.';
export const ERRO_PRAZO = 'A leitura passou do prazo.';
export const ERRO_DEMOROU = 'A IA demorou demais para responder.';

/**
 * Falhas do próprio processo: se repetem a cada tentativa, então ninguém
 * tenta de novo sozinho. As outras (IA fora do ar, sem saldo, Diário fora)
 * são do sistema e passam.
 */
export const FALHAS_DO_PROCESSO: ReadonlySet<string> = new Set([
  'Número de processo inválido.',
  'A IA recusou ler este processo.',
  'A resposta da IA ficou grande demais.',
  'A IA não chegou a uma decisão.',
  ERRO_TETO,
  ERRO_PRAZO,
]);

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
  | { ok: true; resultado: ResultadoTriagem }
  /** `sistemico`: a falha não é do processo (IA fora do ar, sem saldo). */
  | { ok: false; erro: string; sistemico?: boolean }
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

/**
 * O pior custo da próxima chamada: o que entrou de novo (inclusive a resposta
 * anterior da IA, que volta no pedido) é escrito no cache, o que já estava é
 * lido dele, e a saída vai até o máximo. As chamadas de uma leitura saem a
 * segundos uma da outra, dentro dos 5 min do cache.
 */
export function piorCustoDaChamada(tokensNoCache: number, tokensNovos: number): number {
  return (
    (tokensNovos * PRECO.cacheEscrita +
      tokensNoCache * PRECO.cacheLeitura +
      MAX_SAIDA * PRECO.saida) /
    1_000_000
  );
}

const TOKENS_FIXOS = tokensDe(INSTRUCOES_TRIAGEM.length + JSON.stringify(FERRAMENTAS).length + 200);

/** Nunca lança: o que já foi gasto precisa voltar pra quem grava, mesmo no erro. */
export async function analisarProcesso(
  numero: string,
  hoje: string,
  /** `ate`: hora (ms) em que a resposta precisa ter chegado. */
  consultarTribunal: (cnj: string, ate: number) => Promise<string>,
  limites: {
    /** O que esta parte da leitura ainda pode gastar. */
    tetoUsd?: number;
    /** Hora (ms) em que a leitura inteira tem que ter acabado. */
    fimEm?: number;
    /**
     * Dados do tribunal já pagos (releitura de quem esperava por eles): vão
     * na primeira mensagem, sem passar pela conta de "vale pagar".
     */
    tribunal?: { numero: string; texto: string };
    /** O que a lista oficial do tribunal diz (lista-oficial.ts). */
    lista?: string;
  } = {},
): Promise<Leitura> {
  const teto = limites.tetoUsd ?? TETO_LEITURA_USD;
  const fimEm = limites.fimEm ?? Date.now() + PRAZO_LEITURA_MS;
  const cnj = normalizarCnj(numero);
  const lidos: string[] = [];
  /** Onde as provas são conferidas. A lista não conta como "já leu as publicações". */
  const textoLido = () => [limites.lista ?? '', ...lidos].join('\n');
  let custoUsd = 0;
  let consultou = false;
  let avisou = false;
  /** O processo que a IA quis consultar no tribunal, e se viu os dados (vai no resultado). */
  let tribunal: { numero: string; viu_dados: boolean } | undefined;
  // Tokens que a próxima chamada lê do cache, e os que ela manda de novo.
  let noCache = 0;
  let novos = TOKENS_FIXOS;
  /**
   * A última decisão válida que foi devolvida pra IA (ler o que chegou,
   * resolver a dúvida). Se a leitura acabar sem outra por falha do processo
   * (voltas, prazo, teto, resposta grande demais), vale esta, rebaixada: melhor
   * que perder a leitura e bloquear. Queda do sistema não usa a guardada: a
   * fila tenta de novo, como antes. `viuDados`: se, quando a IA decidiu, ela já
   * tinha lido os dados do tribunal (a consulta pode ter vindo depois).
   */
  let guardada: { d: DecisaoIA; viuDados: boolean } | undefined;
  const guardar = (d: DecisaoIA, chegouDoTribunal: boolean) => {
    guardada = { d, viuDados: tribunal?.viu_dados === true && !chegouDoTribunal };
  };
  const comGuardada = (): Leitura | undefined => {
    if (!guardada) return undefined;
    // Os freios primeiro: as regras de compra (pago em parte, valor mínimo,
    // outro estado) valem com o motivo escrito, pra gestão.
    const freada = aplicarFreios(guardada.d, textoLido());
    // "Vale ligar" e "não serve" que a IA ainda ia confirmar com o que leu por
    // último não ficam valendo sozinhos: uma pessoa confere.
    const resultado: ResultadoTriagem =
      freada.decisao === 'BOM' || freada.decisao === 'DESCARTAR'
        ? {
            ...freada,
            decisao: 'CONFERIR',
            quem_resolve: 'juridico',
            gancho_para_ligacao: '',
            pendencias: [
              ...freada.pendencias,
              `A leitura acabou antes de a IA confirmar o "${freada.decisao === 'BOM' ? 'vale ligar' : 'não serve'}" com o que leu por último.`,
            ],
          }
        : freada;
    // Decidida antes de ver os dados do tribunal: a fila relê de graça com eles.
    const t = tribunal && { ...tribunal, viu_dados: guardada.viuDados };
    return { ok: true, resultado: { ...resultado, ...(t && { tribunal: t }) }, custoUsd };
  };

  try {
    if (cnj.length !== 20) return { ok: false, erro: 'Número de processo inválido.', custoUsd };
    const cliente = getCliente();
    let pedido = `Hoje é ${hoje}. Processo ${cnj}. Analise e registre a decisão.`;
    if (limites.lista) pedido += `\n\n${limites.lista}`;
    if (limites.tribunal) {
      // A consulta já foi feita: a IA não gasta outra.
      const dados = cortarTexto(limites.tribunal.texto, MAX_TEXTO_TRIBUNAL);
      consultou = true;
      tribunal = { numero: limites.tribunal.numero, viu_dados: true };
      lidos.push(dados);
      pedido += `\n\nOs dados do tribunal do processo ${limites.tribunal.numero} já foram consultados:\n\n${dados}`;
    }
    novos += tokensDe(pedido.length);
    const mensagens: Anthropic.MessageParam[] = [{ role: 'user', content: pedido }];

    const chamar = async (): Promise<Anthropic.Message> => {
      const pior = piorCustoDaChamada(noCache, novos);
      for (let tentativa = 0; ; tentativa++) {
        const restante = fimEm - Date.now();
        if (restante < TEMPO_MIN_CHAMADA_MS) throw new Error(ERRO_PRAZO);
        const inicio = Date.now();
        try {
          return await cliente.messages.create(
            {
              model: MODELO_TRIAGEM,
              max_tokens: MAX_SAIDA,
              output_config: { effort: 'medium' },
              cache_control: { type: 'ephemeral' },
              system: INSTRUCOES_TRIAGEM,
              tools: FERRAMENTAS,
              messages: mensagens,
            },
            // Sem nova tentativa automática: repetir uma chamada longa que
            // estourou o tempo dobra o gasto e passa do prazo.
            { timeout: Math.min(TEMPO_CHAMADA_MS, restante), maxRetries: 0 },
          );
        } catch (e) {
          const demorou = Date.now() - inicio;
          if (podeTerCobrado(e, demorou)) {
            // A IA pode ter lido tudo antes de cair: conta o pior caso no gasto.
            custoUsd += pior;
            throw e;
          }
          if (tentativa === 0 && passageiro(e, demorou)) {
            await new Promise((ok) => setTimeout(ok, 3_000));
            continue;
          }
          throw e;
        }
      }
    };

    for (let volta = 0; volta < MAX_VOLTAS; volta++) {
      if (custoUsd + piorCustoDaChamada(noCache, novos) > teto)
        return comGuardada() ?? { ok: false, erro: ERRO_TETO, custoUsd };
      const r = await chamar();
      custoUsd += custo(r.usage);
      if (r.stop_reason === 'refusal')
        return { ok: false, erro: 'A IA recusou ler este processo.', custoUsd };
      if (r.stop_reason === 'max_tokens')
        return (
          comGuardada() ?? { ok: false, erro: 'A resposta da IA ficou grande demais.', custoUsd }
        );

      const u = r.usage;
      noCache =
        u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      // A resposta (raciocínio + pedidos) volta no próximo pedido como texto novo.
      novos = u.output_tokens;
      const juntar = (texto: string) => {
        novos += tokensDe(texto.length) + 50;
      };

      mensagens.push({ role: 'assistant', content: r.content });
      const pedidos = r.content.filter((b) => b.type === 'tool_use');
      if (pedidos.length === 0) {
        const lembrete = 'Registre a decisão com registrar_decisao.';
        juntar(lembrete);
        mensagens.push({ role: 'user', content: lembrete });
        continue;
      }

      const respostas: Anthropic.ToolResultBlockParam[] = [];
      // Publicações ou dados do tribunal que chegaram nesta resposta: a IA
      // ainda não leu, então não decide na mesma resposta. A decisão é tratada
      // por último, pra valer qualquer que seja a ordem dos pedidos.
      let chegouAgora = false;
      let chegouDoTribunal = false;
      const naOrdem = [
        ...pedidos.filter((p) => p.name !== 'registrar_decisao'),
        ...pedidos.filter((p) => p.name === 'registrar_decisao'),
      ];
      for (const p of naOrdem) {
        const responder = (content: string, is_error = false) => {
          juntar(content);
          respostas.push({ type: 'tool_result', tool_use_id: p.id, content, is_error });
        };

        if (p.name === 'ler_publicacoes') {
          const n = normalizarCnj(String((p.input as { numero?: unknown }).numero ?? ''));
          if (n.length !== 20) {
            responder('O número precisa ter 20 dígitos.', true);
            continue;
          }
          // Processo enorme: corta as publicações mais antigas no que cabe no
          // teto da leitura (a próxima chamada lê tudo), em vez de parar.
          const folga = teto - custoUsd - piorCustoDaChamada(noCache, novos);
          const cabe = Math.floor(((folga * 1_000_000) / PRECO.cacheEscrita) * 2.5) - 1_000;
          if (cabe < 5_000) {
            responder('Não dá para ler mais nada nesta leitura: decida com o que já leu.', true);
            continue;
          }
          const texto = cortarTexto(
            montarPublicacoes(await buscarPorCnj(n)),
            Math.min(MAX_TEXTO_PRA_IA, cabe),
          );
          lidos.push(texto);
          chegouAgora = true;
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
          } else if (
            // Paga a consulta só se depois dela ainda couber uma chamada pra
            // decidir: na volta, no dinheiro e no tempo. Senão seria jogada fora.
            volta >= MAX_VOLTAS - 1 ||
            custoUsd +
              piorCustoDaChamada(
                noCache,
                novos + tokensDe(MAX_TEXTO_TRIBUNAL + 200) + FOLGA_RECUSA_TOKENS,
              ) >
              teto ||
            fimEm - TEMPO_PRA_DECIDIR_MS - Date.now() < TEMPO_MIN_CONSULTA_MS
          ) {
            consultou = true;
            tribunal = { numero: n, viu_dados: false };
            responder(SEM_DADOS, true);
          } else {
            consultou = true;
            const bruto = await consultarTribunal(n, fimEm - TEMPO_PRA_DECIDIR_MS);
            tribunal = { numero: n, viu_dados: bruto !== SEM_DADOS };
            const texto = cortarTexto(bruto, MAX_TEXTO_TRIBUNAL);
            lidos.push(texto);
            if (bruto !== SEM_DADOS) chegouAgora = chegouDoTribunal = true;
            responder(texto);
          }
        } else if (p.name === 'registrar_decisao') {
          if (lidos.length === 0) {
            responder('Leia as publicações antes de decidir.', true);
            continue;
          }
          // Só devolve a decisão pra IA (ler o que chegou, resolver a dúvida)
          // se ainda couber outra chamada: na volta, no tempo e no dinheiro.
          // Senão fica a decisão como veio (os freios ainda valem): melhor que
          // perder a leitura e bloquear o processo.
          const cabeOutra =
            volta < MAX_VOLTAS - 1 &&
            fimEm - Date.now() >= TEMPO_PRA_OUTRA_DECISAO_MS &&
            custoUsd + piorCustoDaChamada(noCache, novos + FOLGA_RECUSA_TOKENS) <= teto;
          const d = decisaoIASchema.safeParse(p.input);
          if (chegouAgora && cabeOutra) {
            if (d.success) guardar(d.data, chegouDoTribunal);
            responder('Leia o que acabou de chegar antes de registrar a decisão.', true);
            continue;
          }
          if (d.success && bomComDuvidaQueMata(d.data) && !avisou && cabeOutra) {
            guardar(d.data, chegouDoTribunal);
            avisou = true;
            responder(
              'Você marcou BOM, mas uma pendência diz que pode não servir. Resolva essa dúvida com as ferramentas. Se não der, é CONFERIR.',
              true,
            );
            continue;
          }
          if (d.success) {
            // Decidiu sem ter lido os dados do tribunal: a passada 1 relê de graça.
            if (chegouDoTribunal && tribunal) tribunal = { ...tribunal, viu_dados: false };
            return {
              ok: true,
              resultado: {
                ...aplicarFreios(d.data, textoLido()),
                ...(tribunal && { tribunal }),
              },
              custoUsd,
            };
          }
          responder('Decisão fora do formato. Registre de novo.', true);
        } else {
          responder('Ferramenta desconhecida.', true);
        }
      }
      // As respostas voltam na ordem dos pedidos.
      const posicao = new Map(pedidos.map((p, i) => [p.id, i]));
      respostas.sort((a, b) => posicao.get(a.tool_use_id)! - posicao.get(b.tool_use_id)!);
      const conteudo: (Anthropic.ToolResultBlockParam | Anthropic.TextBlockParam)[] = respostas;
      // A próxima é a última chamada: a IA precisa saber, senão pede outra ferramenta.
      if (volta + 1 === MAX_VOLTAS - 1) {
        juntar(AVISO_ULTIMA);
        conteudo.push({ type: 'text', text: AVISO_ULTIMA });
      }
      mensagens.push({ role: 'user', content: conteudo });
    }
    return comGuardada() ?? { ok: false, erro: 'A IA não chegou a uma decisão.', custoUsd };
  } catch (e) {
    // Sem tempo é falha do processo: vale a guardada. Queda do sistema (IA fora,
    // sem saldo, demorou, Diário fora) passa e a fila tenta de novo.
    if (e instanceof Error && e.message === ERRO_PRAZO)
      return comGuardada() ?? { ok: false, erro: ERRO_PRAZO, custoUsd };
    console.error('[triagem] falhou:', e);
    const erro =
      e instanceof Anthropic.APIConnectionTimeoutError
        ? ERRO_DEMOROU
        : e instanceof Anthropic.APIError
          ? 'A IA não respondeu. Tente de novo em alguns minutos.'
          : e instanceof Error
            ? e.message.slice(0, 300)
            : 'Falha desconhecida.';
    return { ok: false, erro, custoUsd, sistemico: true };
  }
}
