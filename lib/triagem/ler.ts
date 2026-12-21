import { buscarPorCnj } from '@/lib/djen/client';
import { normalizarCnj } from '@/lib/djen/mappers';
import {
  analisarProcesso,
  MODELO_TRIAGEM,
  PRAZO_LEITURA_MS,
  TETO_LEITURA_USD,
  type Leitura,
} from './analisar';
import { montarPublicacoes } from './freios';
import { cortarTexto } from './limites';
import { MODELO_PRIMEIRA, primeiraLeitura } from './primeira-leitura';

/**
 * A sequência de leitura de um processo: IA barata tira o óbvio, IA forte lê o
 * resto e só ela pode dizer "vale ligar". É o mesmo caminho pro botão da tela
 * e pra fila automática.
 *
 * `direto` pula a IA barata: quem pede pra ler de novo quer a leitura completa.
 * O teto e o prazo valem pra leitura inteira: o que a IA barata gastou (em
 * dinheiro e em tempo) sai do que a forte pode usar.
 */
export async function lerProcesso(
  numero: string,
  hoje: string,
  consultarTribunal: (cnj: string, ate: number) => Promise<string>,
  direto: boolean,
  limites: {
    tetoUsd?: number;
    prazoMs?: number;
    /** Dados do tribunal já pagos, entregues à IA forte na primeira mensagem. */
    tribunal?: { numero: string; texto: string };
    /** O que a lista oficial do tribunal diz (lista-oficial.ts). */
    lista?: string;
  } = {},
): Promise<Leitura & { modelo: string }> {
  const fimEm = Date.now() + (limites.prazoMs ?? PRAZO_LEITURA_MS);
  const teto = limites.tetoUsd ?? TETO_LEITURA_USD;
  let custoAntes = 0;
  if (!direto) {
    try {
      const pubs = await buscarPorCnj(normalizarCnj(numero));
      if (pubs.length > 0) {
        const p = await primeiraLeitura(cortarTexto(montarPublicacoes(pubs)));
        custoAntes = p.custoUsd;
        // Está na lista de precatórios: "é RPV" deve ser dos honorários, e quem confere é a forte.
        const rpvNaLista = Boolean(limites.lista) && p.leitura?.motivo === 'rpv';
        if (p.tira && !rpvNaLista)
          return { ok: true, resultado: p.tira, custoUsd: custoAntes, modelo: MODELO_PRIMEIRA };
      }
    } catch (e) {
      // Diário fora do ar: a leitura completa tenta de novo e avisa se falhar.
      console.error('[triagem] primeira leitura não começou:', e);
    }
  }
  const leitura = await analisarProcesso(numero, hoje, consultarTribunal, {
    tetoUsd: teto - custoAntes,
    fimEm,
    tribunal: limites.tribunal,
    lista: limites.lista,
  });
  return { ...leitura, custoUsd: custoAntes + leitura.custoUsd, modelo: MODELO_TRIAGEM };
}
