/**
 * Entende uma lista de precatórios que veio em planilha: onde estão os títulos,
 * qual coluna é o número do precatório e o que cada linha diz. Puro: recebe a
 * matriz de células, sem a lib xlsx e sem banco.
 *
 * Nada some calado: linha sem número válido é contada e mostrada na tela.
 */
import { cnjValido, normalizarTexto, rotuloColuna } from '@/lib/leads-import';
import { ehDeAlagoas, LINHAS_POR_ENVIO, POR_MINUTO, type LinhaPlanilha } from './tipos';

/** O mesmo teto do servidor (conferir/actions.ts). */
export const MAX_COLUNAS = 100;
const LINHAS_DO_TITULO = 30;
/** O Next recusa envio com mais de 1 MB: planilha larga vai em pedaços menores. */
const LETRAS_POR_ENVIO = 600_000;

export type Campo = 'numero' | 'valor' | 'orcamento' | 'natureza' | 'origem';
/** Em que coluna está cada campo (posição a partir de 0). */
export type Colunas = Record<Campo, number | null>;

export type AbaLida = {
  nome: string;
  matriz: unknown[][];
  /** Posição da primeira linha depois dos títulos. */
  inicio: number;
  /** Título de cada coluna, na ordem. Sem título vira "Coluna F". */
  titulos: string[];
  proposta: Colunas;
};

export type Montagem = {
  linhas: LinhaPlanilha[];
  /** Precatórios de Alagoas sem contar o mesmo duas vezes: é o que será consultado. */
  precatorios: number;
  /** Linhas de Alagoas: o parcelado tem uma por ano. */
  linhasDeAlagoas: number;
  /** Soma em reais das linhas de Alagoas. */
  soma: number;
  outroTribunal: number;
  /** A maioria não começa como precatório: a coluna escolhida deve ser a do processo de origem. */
  pareceOrigem: boolean;
  fora: {
    qtd: number;
    /** Guardados como número: o Excel troca os últimos dígitos por zero. */
    cortados: number;
    exemplos: { linha: number; motivo: string }[];
  };
};

// Leitura de uma célula --------------------------------------------------------

/** Os 20 dígitos do precatório, ou null. Dígito grudado no fim é ignorado. */
export function extrairNumero(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const mascarado = v.match(/\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/)?.[0];
  const digitos = (mascarado ?? v).replace(/\D/g, '').slice(0, 20);
  return cnjValido(digitos) ? digitos : null;
}

/** Em Alagoas o número do precatório começa com 05; o do processo de origem, quase nunca. */
const pareceDePrecatorio = (numero: string | null) => numero?.startsWith('05') ?? false;

/**
 * Dinheiro escrito do jeito brasileiro ou americano. Com ponto e vírgula, o
 * último separa os centavos. Com um só, vale milhar quando os grupos fecham em
 * três dígitos ("1.234"), senão centavos ("121810.727", que sai de fórmula).
 */
export function lerValor(v: unknown): number | null {
  let n: number;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string') {
    let s = v.replace(/R\$|\s/gi, '');
    if (!/^\d[\d.,]*$/.test(s)) return null;
    const ponto = s.lastIndexOf('.');
    const virgula = s.lastIndexOf(',');
    if (ponto >= 0 && virgula >= 0) {
      s = ponto > virgula ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}([.,]\d{3})+$/.test(s)) {
      s = s.replace(/[.,]/g, '');
    } else {
      s = s.replace(',', '.');
    }
    n = Number(s);
  } else return null;
  // Acima de 1 trilhão não é valor: é número de processo na coluna errada.
  if (!Number.isFinite(n) || n < 0 || n >= 1e12) return null;
  return Math.round(n * 100) / 100;
}

/** O ano do orçamento: 2027, "LOA 2027" ou uma data. */
export function lerAno(v: unknown): number | null {
  if (v instanceof Date) return lerAno(dataBR(v));
  const ano = String(v ?? '').match(/(?:^|\D)(20\d{2})(?!\d)/)?.[1];
  return ano ? Number(ano) : null;
}

/** dd/mm/aaaa. A folga cobre os segundos que a lib do Excel erra na meia-noite. */
function dataBR(d: Date): string | null {
  if (Number.isNaN(d.getTime())) return null;
  const c = new Date(d.getTime() + 120_000);
  const dois = (n: number) => String(n).padStart(2, '0');
  return `${dois(c.getDate())}/${dois(c.getMonth() + 1)}/${c.getFullYear()}`;
}

function comoVeio(v: unknown): string | number | null {
  if (v instanceof Date) return dataBR(v);
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
  const s = String(v ?? '').trim();
  return s ? s.slice(0, 2000) : null;
}

function texto(v: unknown, maximo: number): string | null {
  const s = comoVeio(v);
  return s === null ? null : String(s).slice(0, maximo);
}

const vazia = (v: unknown) => comoVeio(v) === null;

// Títulos ------------------------------------------------------------------------

/** O título tem alguma destas palavras inteiras? ("ente" não casa com "pendente".) */
const tem = (titulo: string, palavras: string) =>
  new RegExp(`(^|_)(${palavras})(_|$)`).test(titulo);

/** "Valor do precatório" e "Credor do precatório" falam dele, mas não são o número. */
const OUTRA_COISA =
  'valor|vlr|soma|total|qtd|quantidade|tipo|data|ano|ordem|credor|ente|devedor|natureza|situacao|status|vencimento|orcamento|observacao|pagina|parcela';

const ehOrigem = (t: string) => t.includes('orig');
const ehNumero = (t: string) => t.includes('precat') && !ehOrigem(t) && !tem(t, OUTRA_COISA);

/** Quanto o título combina com o campo. Zero = não é. */
const COMBINA: Record<Exclude<Campo, 'numero'>, (t: string) => number> = {
  valor: (t) => {
    if (tem(t, 'soma')) return 0;
    if (!tem(t, 'valor|vlr')) return tem(t, 'montante|saldo') ? 1 : 0;
    if (tem(t, 'honorarios|pago|paga|proposta|juros|custas|superpreferencial|parcela')) return 1;
    if (t.includes('atualizad')) return 4;
    return /^(valor|vlr)(_r)?$/.test(t) || t.includes('precat') || tem(t, 'face|total') ? 3 : 2;
  },
  orcamento: (t) => {
    if (t.includes('orcament')) return 3;
    if (tem(t, 'loa|exercicio')) return 2;
    return tem(t, 'ano|vencimento') ? 1 : 0;
  },
  natureza: (t) => (t.includes('natureza') ? 1 : 0),
  origem: (t) => {
    if (ehOrigem(t)) return 2;
    return tem(t, 'processo|autos') && !t.includes('precat') ? 1 : 0;
  },
};

/** Quantos campos diferentes a linha nomeia: a dos títulos é a que nomeia mais. */
function pontosDaLinha(linha: unknown[]): number {
  const campos = new Set<string>();
  for (const v of linha) {
    // Célula comprida é explicação do topo da planilha, não título.
    if (typeof v !== 'string' || v.length > 80) continue;
    const t = normalizarTexto(v);
    if (ehNumero(t)) campos.add('numero');
    for (const [campo, combina] of Object.entries(COMBINA)) if (combina(t) > 0) campos.add(campo);
    if (tem(t, 'credor|devedor|ordem|nome')) campos.add('outro');
  }
  return campos.size;
}

function acharTitulos(matriz: unknown[][]): number | null {
  const temNumero = (l: unknown[] | undefined) => (l ?? []).some((v) => extrairNumero(v));
  const primeiroDado = matriz.findIndex(temNumero);
  let achada: number | null = null;
  let pontos = 0;
  for (let i = 0; i < Math.min(LINHAS_DO_TITULO, matriz.length); i++) {
    const linha = matriz[i] ?? [];
    if (temNumero(linha)) continue;
    const p = pontosDaLinha(linha);
    // No empate vale a mais perto dos dados: em cima dela costuma ter um texto.
    const antesDosDados = primeiroDado === -1 || i < primeiroDado;
    if (p > pontos || (p > 0 && p === pontos && antesDosDados)) {
      achada = i;
      pontos = p;
    }
  }
  if (achada !== null) return achada;
  // Nenhum título conhecido: texto logo em cima do primeiro número é o título dele.
  if (primeiroDado < 1) return null;
  const coluna = matriz[primeiroDado]!.findIndex((v) => extrairNumero(v));
  return typeof matriz[primeiroDado - 1]?.[coluna] === 'string' ? primeiroDado - 1 : null;
}

// Colunas --------------------------------------------------------------------------

function proporColunas(titulos: string[], dados: unknown[][]): Colunas {
  const norm = titulos.map(normalizarTexto);
  const posicoes = norm.map((_, i) => i);
  const quantos = (i: number, le: (v: unknown) => unknown) =>
    dados.reduce((n, l) => n + (le(l[i]) === null ? 0 : 1), 0);
  const cnjs = posicoes.map((i) => quantos(i, extrairNumero));
  const maior = (cols: number[], nota: (i: number) => number) =>
    cols.reduce<number | null>((m, i) => (m === null || nota(i) > nota(m) ? i : m), null);

  // Título com "precatório" ganha, mesmo que os números tenham vindo cortados:
  // trocar pelo processo ao lado procuraria outra coisa no Diário.
  const comTitulo = posicoes.filter(
    (i) =>
      (ehNumero(norm[i]!) && dados.some((l) => /\d/.test(String(l[i] ?? '')))) ||
      // "Precatório/Ano": o título tem "ano", mas a coluna traz o número.
      (cnjs[i]! > 0 && norm[i]!.includes('precat') && !ehOrigem(norm[i]!)),
  );
  // Sem o título, ou com dois parecidos ("Processo do precatório" e "Nº precatório"),
  // o que separa o precatório do processo de origem é o começo do número.
  const com05 = posicoes.map((i) =>
    quantos(i, (v) => (pareceDePrecatorio(extrairNumero(v)) ? true : null)),
  );
  const nota = (i: number) => com05[i]! * 1e6 + cnjs[i]! - (COMBINA.origem(norm[i]!) ? 0.5 : 0);
  const numero = comTitulo.length
    ? maior(comTitulo, nota)
    : maior(
        posicoes.filter((i) => cnjs[i]! > 0 && !ehOrigem(norm[i]!)),
        nota,
      );

  const campo = (nome: Exclude<Campo, 'numero'>, le: (v: unknown) => unknown) =>
    maior(
      posicoes.filter((i) => i !== numero && COMBINA[nome](norm[i]!) > 0 && quantos(i, le) > 0),
      (i) => COMBINA[nome](norm[i]!),
    );
  return {
    numero,
    valor: campo('valor', lerValor),
    orcamento: campo('orcamento', lerAno),
    natureza: campo('natureza', (v) => texto(v, 100)),
    origem: campo('origem', extrairNumero),
  };
}

export function lerAba(nome: string, matriz: unknown[][]): AbaLida {
  const titulo = acharTitulos(matriz);
  const inicio = titulo === null ? 0 : titulo + 1;
  const dados = matriz.slice(inicio);
  const cabecalho = titulo === null ? [] : (matriz[titulo] ?? []);

  let largura = 0;
  for (const l of [cabecalho, ...dados]) {
    for (let i = Math.min(l?.length ?? 0, MAX_COLUNAS) - 1; i >= largura; i--) {
      if (!vazia(l[i])) largura = i + 1;
    }
  }
  const titulos = Array.from(
    { length: largura },
    (_, i) => texto(cabecalho[i], 200) ?? `Coluna ${rotuloColuna(i)}`,
  );
  return { nome, matriz, inicio, titulos, proposta: proporColunas(titulos, dados) };
}

/** A aba com mais precatórios válidos. Empate: a primeira. */
export function melhorAba(abas: AbaLida[]): number {
  const validos = abas.map((a) => montarLinhas(a, a.proposta).linhas.length);
  return Math.max(0, validos.indexOf(Math.max(...validos)));
}

// Linhas ----------------------------------------------------------------------------

function porQueFicouDeFora(v: unknown): { motivo: string; cortado: boolean } {
  if (vazia(v)) return { motivo: 'sem número', cortado: false };
  const cortado =
    typeof v === 'number' ? v >= 1e15 : /^\d+([.,]\d+)?e\+?\d+$/i.test(String(v).trim());
  if (cortado) return { motivo: 'o Excel cortou o número', cortado };
  return { motivo: 'sem número válido', cortado };
}

/**
 * As linhas prontas para conferir. Não junta repetidas: o precatório parcelado
 * tem uma linha por ano, e a planilha volta do tamanho que veio.
 */
export function montarLinhas(aba: AbaLida, colunas: Colunas): Montagem {
  const linhas: LinhaPlanilha[] = [];
  const numeros = new Set<string>();
  const fora: Montagem['fora'] = { qtd: 0, cortados: 0, exemplos: [] };
  let centavos = 0;
  let linhasDeAlagoas = 0;
  let dePrecatorio = 0;
  const celula = (l: unknown[], c: Campo) => (colunas[c] === null ? null : l[colunas[c]]);

  aba.matriz.slice(aba.inicio).forEach((l, i) => {
    if (!l || l.every(vazia)) return;
    const numero = extrairNumero(celula(l, 'numero'));
    if (!numero) {
      const { motivo, cortado } = porQueFicouDeFora(celula(l, 'numero'));
      fora.qtd++;
      if (cortado) fora.cortados++;
      if (fora.exemplos.length < 3) fora.exemplos.push({ linha: aba.inicio + i + 1, motivo });
      return;
    }
    const valor = lerValor(celula(l, 'valor'));
    const origem = celula(l, 'origem');
    linhas.push({
      numero,
      origem: extrairNumero(origem) ?? texto(origem, 60),
      valor,
      orcamento: lerAno(celula(l, 'orcamento')),
      natureza: texto(celula(l, 'natureza'), 100),
      original: aba.titulos.map((_, c) => comoVeio(l[c])),
    });
    if (!ehDeAlagoas(numero)) return;
    numeros.add(numero);
    linhasDeAlagoas++;
    if (pareceDePrecatorio(numero)) dePrecatorio++;
    centavos += Math.round((valor ?? 0) * 100);
  });

  return {
    linhas,
    precatorios: numeros.size,
    linhasDeAlagoas,
    soma: centavos / 100,
    outroTribunal: linhas.length - linhasDeAlagoas,
    pareceOrigem: dePrecatorio * 2 < linhasDeAlagoas,
    fora,
  };
}

/** O próximo pedaço a enviar, a partir da linha `inicio`. */
export function proximoPedaco(linhas: LinhaPlanilha[], inicio: number): LinhaPlanilha[] {
  const pedaco: LinhaPlanilha[] = [];
  let letras = 0;
  for (const l of linhas.slice(inicio, inicio + LINHAS_POR_ENVIO)) {
    letras += JSON.stringify(l).length;
    if (pedaco.length > 0 && letras > LETRAS_POR_ENVIO) break;
    pedaco.push(l);
  }
  return pedaco;
}

/** "cerca de 6 minutos", "perto de 3 horas". */
export function tempoEstimado(precatorios: number): string {
  const minutos = Math.max(1, Math.ceil(precatorios / POR_MINUTO));
  if (minutos < 60) return `cerca de ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}`;
  // Até 15 minutos depois da hora cheia ainda é "perto de".
  const horas = Math.ceil(minutos / 60 - 0.25);
  return `perto de ${horas} ${horas === 1 ? 'hora' : 'horas'}`;
}
