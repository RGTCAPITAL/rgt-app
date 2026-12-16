/**
 * Robô noturno do Banco de processos (pedido do Renato na reunião de
 * 03/12/2026: "uma automação que toda semana entra lá e puxa todos os
 * processos", limite de ~50 mil por semana).
 *
 * Faz a mesma busca que o Renato faz em comunica.pje.jus.br — palavra
 * "precatório", todos os tribunais, um dia — só que tribunal por tribunal,
 * porque a API do Diário devolve no máximo 10.000 publicações por consulta
 * e o Brasil inteiro num dia passa disso (medido em 03/12: >10.000).
 *
 * Cada (dia, tribunal) é uma linha em `diario_coletas`; a rota de cron vai
 * pegando as pendentes até acabar o tempo dela (5 min na Vercel) e a próxima
 * execução continua de onde parou.
 *
 * O que entra no banco: processo com devedor que a RGT compra (federal ou
 * estadual) ou de classe contra a Fazenda/precatório, que não esteja vendido,
 * com fundo ou pago. Processo que já está no banco não entra de novo.
 */

import { consultarPagina } from './client';
import { consolidarProcesso, peritosCitados } from './consolidar';
import { classificarDevedor, type DevedorClassificado } from './devedor-publico';
import { esferaPeloTribunal, naturezaCredito, tipoRequisicao } from './tipo-ativo';
import type { Publicacao } from './types';

export const PALAVRA_COLETA = 'precatório';
const POR_PAGINA = 1000;
const TETO_API = 10_000;

/** Alertas que tiram o processo da lista: já vendido, fundo no processo, já pago. */
const DESCARTA: ReadonlySet<string> = new Set(['1', '1a', '1b', '1c', '2', '4']);

const normal = (s: string | null | undefined) =>
  (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

const RE_CLASSE_FAZENDA = /FAZENDA PUBLICA|PRECATORIO|REQUISICAO DE PEQUENO VALOR|REQUISITORIO/;

/**
 * "Processo maduro" (Renato, 03/12): já tem precatório ou RPV, ou o juiz
 * mandou expedir. Sem isso a busca por "precatório" traz milhares de
 * processos que só citam a palavra (medido em 02/12: 4.459 só no TJSP).
 */
const RE_CLASSE_MADURA = /^PRECATORIO|REQUISICAO DE PEQUENO VALOR|\bRPV\b/;
const RE_TEXTO_MADURO =
  /EXPE(C|DI)A-?SE[^.]{0,80}(PRECATORIO|RPV|REQUISI|OFICIO)|(PRECATORIO|REQUISITORIO|RPV)[^.]{0,40}(EXPEDID|TRANSMITID|CADASTRAD|AUTUAD|INSCRIT)/;

export function processoMaduro(pubs: readonly Publicacao[], redFlags: readonly string[]): boolean {
  if (redFlags.includes('X1') || redFlags.includes('X4')) return true;
  if (pubs.some((p) => RE_CLASSE_MADURA.test(normal(p.classe.nome)))) return true;
  return pubs.some((p) => RE_TEXTO_MADURO.test(normal(p.texto)));
}

/** O devedor provável do processo: ente público intimado, senão o que o texto cita. */
export function devedorDoProcesso(pubs: readonly Publicacao[]): DevedorClassificado | null {
  for (const p of pubs) {
    for (const d of p.destinatarios) {
      const c = classificarDevedor(d.nome);
      if (c.classe !== 'privado') return c;
    }
  }
  const texto = normal(pubs.map((p) => p.texto).join(' '));
  if (/INSTITUTO NACIONAL DO SEGURO SOCIAL|\bINSS\b/.test(texto)) {
    return classificarDevedor('INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS');
  }
  if (/UNIAO FEDERAL|FAZENDA NACIONAL/.test(texto)) return classificarDevedor('UNIÃO FEDERAL');
  const estado = texto.match(/\bESTADO D[OEA] ([A-Z]+(?: [A-Z]+)?)/);
  if (estado) return classificarDevedor(`ESTADO DE ${estado[1]}`);
  return null;
}

export type ProcessoColetado = {
  numero_processo: string;
  tribunal: string;
  esfera: string | null;
  ente_devedor_nome: string | null;
  /** 'Precatório' | 'RPV' | null (ver tipo-ativo.ts). */
  tipo_requisicao: string | null;
  /** 'Alimentar' | 'Comum' | null. */
  natureza_credito: string | null;
  cedente_nome_provavel: string | null;
  advogado_nome: string | null;
  advogado_oab: string | null;
  red_flags: string[];
};

export type Triagem =
  | { entra: true; processo: ProcessoColetado }
  | {
      entra: false;
      motivo: 'vendido_ou_pago' | 'devedor_nao_comprado' | 'sem_sinal_de_fazenda' | 'nao_maduro';
    };

const ESFERA: Record<string, string> = {
  federal: 'Federal',
  estadual: 'Estadual',
  municipal: 'Municipal',
};

/** Decide, com as publicações de UM processo, se ele entra no banco. Puro. */
export function triarProcesso(
  pubs: readonly Publicacao[],
  peritos: ReadonlySet<string> = new Set(),
): Triagem {
  const { credor, advogado, redFlags } = consolidarProcesso(pubs, { peritos });
  if (redFlags.some((f) => DESCARTA.has(f))) return { entra: false, motivo: 'vendido_ou_pago' };
  if (!processoMaduro(pubs, redFlags)) return { entra: false, motivo: 'nao_maduro' };

  const devedor = devedorDoProcesso(pubs);
  if (devedor && !devedor.comprado) return { entra: false, motivo: 'devedor_nao_comprado' };
  if (!devedor) {
    const classes = normal(pubs.map((p) => p.classe.nome).join(' '));
    if (!RE_CLASSE_FAZENDA.test(classes)) return { entra: false, motivo: 'sem_sinal_de_fazenda' };
  }

  const recente = pubs[0];
  return {
    entra: true,
    processo: {
      numero_processo: recente.processo.cnj,
      tribunal: recente.siglaTribunal,
      esfera:
        (devedor ? ESFERA[devedor.classe] : null) ?? esferaPeloTribunal(recente.siglaTribunal),
      ente_devedor_nome: devedor?.nome ?? null,
      tipo_requisicao: tipoRequisicao(pubs),
      natureza_credito: naturezaCredito(pubs, recente.siglaTribunal),
      cedente_nome_provavel: credor.nome,
      advogado_nome: advogado?.nome ?? null,
      advogado_oab: advogado?.oab ?? null,
      red_flags: redFlags,
    },
  };
}

export type ResultadoTribunal = {
  publicacoes: number;
  cortado: boolean;
  processos: number;
  entram: ProcessoColetado[];
  descartados: Record<string, number>;
};

/** Busca um tribunal num dia, paginando, e tria os processos. Só lê o Diário. */
export async function coletarTribunal(
  siglaTribunal: string,
  dia: string,
): Promise<ResultadoTribunal> {
  const pubs: Publicacao[] = [];
  let count = 0;
  for (let pagina = 1; pagina <= TETO_API / POR_PAGINA; pagina++) {
    const r = await consultarPagina({
      siglaTribunal,
      texto: PALAVRA_COLETA,
      dataDisponibilizacaoInicio: dia,
      dataDisponibilizacaoFim: dia,
      itensPorPagina: POR_PAGINA,
      pagina,
    });
    if (pagina === 1) count = r.count;
    pubs.push(...r.publicacoes);
    if (r.publicacoes.length < POR_PAGINA) break;
  }

  const porProcesso = new Map<string, Publicacao[]>();
  for (const p of pubs) {
    const l = porProcesso.get(p.processo.cnj) ?? [];
    l.push(p);
    porProcesso.set(p.processo.cnj, l);
  }
  const peritos = peritosCitados(pubs);

  const entram: ProcessoColetado[] = [];
  const descartados: Record<string, number> = {};
  for (const lista of porProcesso.values()) {
    lista.sort((a, b) => b.dataDisponibilizacao.localeCompare(a.dataDisponibilizacao));
    const t = triarProcesso(lista, peritos);
    if (t.entra) entram.push(t.processo);
    else descartados[t.motivo] = (descartados[t.motivo] ?? 0) + 1;
  }

  return {
    publicacoes: count,
    cortado: count >= TETO_API,
    processos: porProcesso.size,
    entram,
    descartados,
  };
}
