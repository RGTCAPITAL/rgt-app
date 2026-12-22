import type { Instrumentation } from 'next';
import {
  ehErroDeControleDoNext,
  lerDigest,
  origemPelaRota,
  registrarErro,
} from './lib/erros/registrar';

/**
 * O Next chama esta função a cada erro que escapa no servidor: página, server
 * action, rota de API, rotina `/api/cron` e o proxy. Ela grava o erro na
 * tabela `erros_sistema` (ver lib/erros/registrar.ts), para o Mateo saber
 * quando algo quebra sem depender de alguém avisar.
 *
 * Atenção: rotina ou ação que pega o próprio erro (`try/catch` que devolve
 * `{ erro }` ou 500) não chega aqui. Para essas, chame `registrarErro` no catch.
 *
 * O Next espera esta função terminar antes de responder em rotas de API, por
 * isso o registro tem tempo máximo curto e nunca lança.
 */
export const onRequestError: Instrumentation.onRequestError = async (erro, pedido, contexto) => {
  try {
    if (ehErroDeControleDoNext(erro)) return;
    // routePath é o caminho do arquivo (/operacoes/[id]), já sem id nem busca.
    // O path do pedido só entra se faltar, e o registrar tira dele id e busca.
    const rota = contexto.routePath || pedido.path;
    await registrarErro({
      origem: origemPelaRota(rota),
      rota,
      erro,
      digest: lerDigest(erro),
    });
  } catch {
    // O registro nunca vira um segundo erro.
  }
};
