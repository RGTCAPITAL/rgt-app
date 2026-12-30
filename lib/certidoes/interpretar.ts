import { mesmoNome } from '@/lib/contato/nomes';
import type { Consulta, ResultadoCertidao } from './tipos';

/**
 * Lê a resposta da Direct Data e diz o que a certidão significa. Puro.
 *
 * Aprendido no teste de 24/12/2026:
 *  - "Sucesso com Ressalvas", sem PDF, é o jeito de o órgão dizer que pode haver
 *    pendência (SEFAZ-AL e TRF1). Nunca é falha técnica, nunca é "limpa".
 *  - `efeitoNegativa` veio `true` numa certidão que nem foi emitida: não serve.
 *  - `status` traz o CPF por extenso: nada do texto deles vai para a tela sem
 *    passar por `semDocumento`.
 */

export type Leitura = {
  resultado: ResultadoCertidao;
  resumo: string;
  detalhes: string[];
  processosTotal: number | null;
  emitidaEm: string | null;
  validaAte: string | null;
  codigo: string | null;
  /** Endereço do PDF. Abre sem senha: não guardar nem registrar em log. */
  url: string | null;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
const texto = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Tira CPF e CNPJ de um texto que vem de fora. */
export function semDocumento(t: string): string {
  return t
    .replace(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g, '…')
    .replace(/(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g, '…');
}

/** "24/12/2026 06:23:48" ou "22/06/2027" → "2026-12-24". Data impossível → null. */
export function dataIso(v: unknown): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(texto(v));
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}

const CAMPO: Record<Consulta, string> = {
  federal_civel: 'possuiProcesso',
  federal_criminal: 'possuiProcesso',
  trabalhista: 'possuiProcesso',
  tributos_federais: 'possuiDividas',
  tributos_estaduais: 'possuiDebito',
};
const ITENS: Record<Consulta, string> = {
  federal_civel: 'processos',
  federal_criminal: 'processos',
  trabalhista: 'processos',
  tributos_federais: 'listaDividas',
  tributos_estaduais: 'debitos',
};
const EH_IMPOSTO: ReadonlySet<Consulta> = new Set(['tributos_federais', 'tributos_estaduais']);

const RE_NADA = /n[aã]o\s+consta|nada\s+consta|n[aã]o\s+possui/i;
/** "Efeitos de negativa" na Receita, "Efeito Negativo" na SEFAZ-AL. */
const RE_EFEITO = /efeitos?\s+(de\s+)?negativ[oa]/i;
/** Mato Grosso põe um aviso no lugar do nome de quem não tem cadastro lá. */
const RE_SEM_CADASTRO = /n[aã]o\s+(consta|est[aá]|possui|tem|inscrit|cadastrad|identificad)/i;
const MAX_DETALHES = 5;

/** Um processo ou débito em uma linha: "0000000-00… · 1ª Vara…". */
function linhaDe(item: unknown): string {
  if (typeof item === 'string') return semDocumento(texto(item)).slice(0, 160);
  const o = obj(item);
  const numero = texto(o.numero) || texto(o.codigo);
  const resto = [o.classeProcessual, o.juizo, o.local, o.descricao, o.tributo, o.valor]
    .map((v) => (typeof v === 'number' ? String(v) : texto(v)))
    .filter(Boolean);
  // O número do processo não passa por semDocumento: não é CPF.
  return [numero, semDocumento(resto.join(', '))].filter(Boolean).join(' · ').slice(0, 160);
}

/**
 * `corpo` é a resposta final (HTTP 200) de uma consulta. null = formato que não
 * conhecemos (quem chama trata como falha, nunca como limpa).
 */
export function interpretar(consulta: Consulta, corpo: unknown, cedente: string): Leitura | null {
  const meta = obj(obj(corpo).metaDados);
  const situacao = texto(meta.resultado);
  if (!/^sucesso/i.test(situacao)) return null;
  const bruto = obj(corpo).retorno;
  if (!bruto || typeof bruto !== 'object') return null;
  const r = obj(bruto);

  const url = texto(meta.urlComprovante) || null;
  const flag = r[CAMPO[consulta]];
  const itens = lista(r[ITENS[consulta]]);
  const totalDeles = Number(r.totalProcessos);
  const total = Math.max(Number.isFinite(totalDeles) ? totalDeles : 0, itens.length);
  const dizem = [r.titulo, r.status, r.observacao].map(texto).join(' ');
  const nome = texto(r.nome) || texto(r.nomeEntidade);

  const base = {
    detalhes: itens.slice(0, MAX_DETALHES).map(linhaDe).filter(Boolean),
    processosTotal: total > 0 ? total : null,
    emitidaEm: dataIso(r.dataEmissao ?? r.dataExpedicao ?? r.emitidaAs),
    validaAte: dataIso(r.dataValidade ?? r.validaAte),
    codigo: texto(r.codigoValidacao) || texto(r.codigoControleCertidao) || null,
    url,
  };
  const diz = (resultado: ResultadoCertidao, resumo: string): Leitura => ({
    resultado,
    resumo,
    ...base,
  });

  const imposto = EH_IMPOSTO.has(consulta);

  // O órgão não emitiu: é assim que ele avisa que achou alguma coisa.
  if (/ressalva/i.test(situacao) || (!url && flag !== false))
    return diz(
      'pendencia',
      imposto
        ? 'O órgão não emitiu a certidão: tem pendência no nome do credor.'
        : 'O tribunal não emitiu a certidão: pode haver processo, ou alguém com nome parecido.',
    );

  if (flag === true || total > 0) {
    // Dívida parcelada ou suspensa: a lei trata como negativa, mas alguém lê.
    if (imposto && RE_EFEITO.test(dizem))
      return diz(
        'conferir',
        'Tem dívida, mas parcelada ou suspensa (positiva com efeito de negativa).',
      );
    if (imposto) return diz('pendencia', 'Consta dívida no nome do credor.');
    return diz(
      'pendencia',
      total === 1
        ? 'Consta 1 processo contra o credor.'
        : total > 1
          ? `Constam ${total.toLocaleString('pt-BR')} processos contra o credor.`
          : 'Consta processo contra o credor.',
    );
  }

  // O campo diz que não deve, mas o texto fala em positiva: alguém lê.
  if (r.efeitoNegativa === true || RE_EFEITO.test(dizem) || /positiva/i.test(dizem))
    return diz('conferir', 'O órgão chama esta certidão de positiva. Abra o PDF e confira.');
  if (flag !== false || !RE_NADA.test(dizem))
    return diz('conferir', 'A resposta do órgão não ficou clara. Abra o PDF e confira.');
  if (!nome) return diz('conferir', 'A certidão veio sem o nome. Abra o PDF e confira de quem é.');
  if (!RE_SEM_CADASTRO.test(nome) && !mesmoNome(nome, cedente))
    return diz(
      'conferir',
      'A certidão saiu com outro nome: o CPF do cadastro pode ser de outra pessoa.',
    );
  if (!base.validaAte)
    return diz('conferir', 'Nada consta, mas o órgão não disse até quando vale. Confira no PDF.');
  return diz('limpa', 'Nada consta.');
}
