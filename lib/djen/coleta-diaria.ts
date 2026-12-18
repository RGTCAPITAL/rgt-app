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
import {
  classificarDevedor,
  type DevedorClassificado,
  normalizarNome,
  soFiscalizaOuRepresenta,
} from './devedor-publico';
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

/** "EXECUTADO: ...", "Réu(s): ...", "Ente devedor: ...": o texto diz quem deve. */
const RE_ROTULO_DEVEDOR =
  /\b(?:EXECUTAD[OA]|REQUERID[OA]|REU|RECLAMAD[OA]|DEVEDORA?|ENTE DEVEDOR|ENTIDADE DEVEDORA)(?:\(?A?S?\)?)?\s*:\s*([^:;|\n]{4,90})/g;
/** Só vale se o ente vem logo depois do rótulo, e não um nome de pessoa antes. */
const RE_COMECA_ENTE =
  /^(?:[OA] )?(?:MUNICIPIO|PREFEITURA|CAMARA MUNICIPAL|FAZENDA|ESTADO D|GOVERNO|UNIAO|INSS|INSTITUTO|FUNDO|CAIXA|SERVICO|FUNDACAO|AUTARQUIA|UNIVERSIDADE|DEPARTAMENTO)/;

const RE_FIM_DO_NOME =
  /\s(?:ADVOGAD|PROCURADOR|REPRESENTANTE|CPF|CNPJ|SENTENCA|DECISAO|DESPACHO|ATO ORD|CERTIDAO|INTIMACAO|RELATORIO|VISTOS|TRATA|E OUTR)|\(|\d/;

/** Devedor escrito com rótulo no texto. Com dois, vale o que a RGT compra. */
function devedorRotulado(texto: string): DevedorClassificado | null {
  let achado: DevedorClassificado | null = null;
  for (const m of texto.matchAll(RE_ROTULO_DEVEDOR)) {
    const nomes = m[1]!.split(RE_FIM_DO_NOME)[0]!.trim();
    if (!RE_COMECA_ENTE.test(nomes)) continue;
    for (const nome of nomes.split(/,| E (?=[A-Z])/)) {
      const c = classificarDevedor(nome.trim());
      if (c.comprado) return c;
      if (c.classe === 'municipal') achado ??= c;
    }
  }
  return achado;
}

/**
 * "ESTADO DO MARANHÃO PODER JUDICIÁRIO" é o papel timbrado do tribunal, não o
 * devedor. Medido em 17/12/2026: fazia processo de prefeitura virar estadual.
 */
const RE_TIMBRE =
  /^[A-Z ]{0,25}?\s*[-–,.]?\s*(?:PODER|TRIBUNAL|COMARCA|JUIZO|JUIZADO|VARA|\d+ ?[AO]? VARA|GABINETE|DIRETORIA|SECRETARIA|FORUM|NUCLEO|CENTRAL|UNIDADE|CARTORIO)\b/;
const RE_ANTES_TIMBRE = /(?:TRIBUNAL DE JUSTICA|JUSTICA|JUDICIARIO|DIARIO|OAB|COMARCA)[^.]{0,12}$/;
/**
 * "Ministério Público do Estado de X" e "Defensoria Pública do Estado de X"
 * não são o Estado devedor. Só colado ("... DO ESTADO"): "a Defensoria e o
 * Estado de Alagoas" fala do Estado.
 */
const RE_ANTES_ORGAO =
  /(?:MINISTERIO PUBLICO|DEFENSORIA PUBLICA|PROCURADORIA[- ]GERAL DE JUSTICA) D[OA]\s*$/;

/**
 * Quem deve está no polo passivo. Ente público no polo ativo costuma ser o
 * devedor recorrendo (no recurso ele vira o "A"). O terceiro (ex.: a União
 * chamada na execução trabalhista pelo INSS) vem por último.
 */
const ORDEM_DO_POLO: Record<string, number> = { P: 0, A: 1, T: 3 };

/**
 * Na Justiça do Trabalho a União pela PGF ou PGFN cobra (contribuição do INSS,
 * multa): é credora, venha no polo que vier. O DJEN quase nunca usa o "T" no
 * TRT. Já no TRF a PGFN defende a União, que pode ser a devedora.
 */
function cobraNoTrabalho(nome: string, tribunal: string): boolean {
  return (
    /^TRT/i.test(tribunal) &&
    /\bPGFN?\b|PROCURADORIA.GERAL (FEDERAL|DA FAZENDA)/.test(normalizarNome(nome))
  );
}

/**
 * O devedor provável do processo: ente público intimado, senão o que o texto
 * cita. Entre os intimados vale primeiro o polo (réu, depois autor ou
 * recorrente, depois sem polo; o terceiro e a União que cobra na Justiça do
 * Trabalho por último) e, no mesmo polo, o
 * federal (a RGT compra de qualquer lugar), depois o que a RGT compra. MP e
 * Defensoria não são devedor.
 */
export function devedorDoProcesso(pubs: readonly Publicacao[]): DevedorClassificado | null {
  const peso = (c: DevedorClassificado) => (c.classe === 'federal' ? 2 : c.comprado ? 1 : 0);
  let melhor: { c: DevedorClassificado; polo: number } | null = null;
  for (const p of pubs) {
    for (const d of p.destinatarios) {
      const c = classificarDevedor(d.nome);
      if (c.classe === 'privado' || soFiscalizaOuRepresenta(d.nome)) continue;
      const polo = cobraNoTrabalho(d.nome, p.siglaTribunal) ? 3 : (ORDEM_DO_POLO[d.polo] ?? 2);
      if (!melhor || polo < melhor.polo || (polo === melhor.polo && peso(c) > peso(melhor.c)))
        melhor = { c, polo };
    }
  }
  if (melhor) return melhor.c;
  const texto = normal(pubs.map((p) => p.texto).join(' '))
    .replace(/<[^>]+>/g, ' ')
    .replace(/&NBSP;/g, ' ')
    .replace(/\s+/g, ' ');
  const rotulado = devedorRotulado(texto);
  if (rotulado) return rotulado;
  if (/INSTITUTO NACIONAL DO SEGURO SOCIAL|\bINSS\b/.test(texto)) {
    return classificarDevedor('INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS');
  }
  if (/UNIAO FEDERAL|FAZENDA NACIONAL/.test(texto)) return classificarDevedor('UNIÃO FEDERAL');
  for (const m of texto.matchAll(/\bESTADO D[OEA] ([A-Z]+(?: [A-Z]+)?)/g)) {
    const depois = texto.slice(m.index + 'ESTADO DE '.length, m.index + 80);
    const antes = texto.slice(Math.max(0, m.index - 40), m.index);
    if (RE_TIMBRE.test(depois) || RE_ANTES_TIMBRE.test(antes) || RE_ANTES_ORGAO.test(antes))
      continue;
    return classificarDevedor(`ESTADO DE ${m[1]}`);
  }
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
    // Citar um Estado, mesmo só no timbre, não prova devedor, mas também não é
    // motivo pra perder o processo: entra sem devedor e fica no fim da fila.
    const citaEstado = pubs.some((p) => /\bESTADO D[OEA] /.test(normal(p.texto)));
    if (!RE_CLASSE_FAZENDA.test(classes) && !citaEstado)
      return { entra: false, motivo: 'sem_sinal_de_fazenda' };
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
