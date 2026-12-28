import type { Publicacao } from '@/lib/djen/types';
import { traduzirAcentos } from './acentos';
import {
  SITUACAO_TEXTO,
  type Aviso,
  type Leitura,
  type QuemVendeu,
  type Situacao,
  type Venda,
} from './tipos';

/**
 * Lê as publicações de UM precatório de Alagoas e diz se o crédito já foi
 * vendido. Só regras, sem rede e sem banco. Medido nos textos de verdade da
 * lista do Renato (28/12/2026).
 *
 * Como o Tribunal escreve uma venda, sempre em parágrafos numerados:
 *   relato  "Às fls. 1/2, o FUNDO informou acerca da celebração do Termo de
 *            Cessão, correspondente a 80% (...), no qual figura como cedente FULANO."
 *   exame   "verifica-se que o credor FULANO cedeu 100% de sua parte do crédito ao FUNDO"
 *   ordem   "DEFIRO o pedido (...) registre a cessão dos créditos de FULANO para FUNDO"
 * Antes disso sai um ato avisando do "pleito de homologação", sem dizer de quem.
 *
 * O erro mais caro é dizer que está livre o que já foi vendido: menção a venda
 * que as regras não entendem vira 'conferir', nunca 'livre'.
 */

type PublicacaoLida = Pick<Publicacao, 'dataDisponibilizacao' | 'texto'>;

// --- Texto -------------------------------------------------------------------

const ENTIDADES: Record<string, string> = {
  amp: '&',
  nbsp: ' ',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  sect: '§',
  ndash: '–',
  mdash: '–',
};

/** Tira o HTML e as marcas de negrito do sistema do Tribunal. */
function limparTexto(html: string): string {
  return traduzirAcentos(
    html.replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))),
  )
    .replace(/&(\w+);/g, (tudo, nome) => ENTIDADES[nome] ?? tudo)
    .replace(/\x01B[01]\x04/g, '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const numero = (s: string) => Number(s.replace(',', '.'));

// --- Nomes -------------------------------------------------------------------

/** "o Fundo X, " → "Fundo X". O artigo só sai se for palavra solta: "Ademir" fica inteiro. */
function limparNome(nome: string): string {
  return (
    nome
      .replace(/\s+/g, ' ')
      .replace(/\b(d[aeo]s?) \1\b/g, '$1')
      .replace(/^[\s,;:.–-]+/, '')
      .replace(/^credor(?:a|es|as|e)?(?=[A-ZÀ-Ú])/, '')
      .replace(
        /^(?:(?:[oa]s?|d[oa]s?|a empresa|sr[.ª]?a?|dr[.ª]?a?|(?:ent[ãa]o )?credor(?:a|es|as|e)?|cedentes?|cession[áa]ri[oa]s?)\s+)+(?=\S)/i,
        '',
      )
      .replace(
        /^(?:sociedade|escrit[óo]rio|patron[oa]|advogad[oa]|caus[íi]dic[oa])\s+(?=[A-ZÀ-Ú])/,
        '',
      )
      .replace(/\s*\((?:pessoa|principal|destaque|litisconsorte)[^)]*\)/gi, '')
      .replace(/,?\s+[àa]s?\s+fls?\..*$|\s*-\s*cession[áa]ri[oa]$/i, '')
      .replace(/[\s,;:–-]+$/, '')
      .replace(/\.+$/, '')
      .replace(/\b(S\.A|S\.S|Ltda|Cia)$/i, '$1.')
      // Nota de rodapé grudada, número do parágrafo seguinte ou artigo solto no fim.
      .replace(/(?<=[a-zà-ÿ])\d+$|(?<=[a-zà-ÿ])\s+(?:\d{2}|[aeo])$/, '')
      .trim()
  );
}

const PARTICULAS = new Set(['da', 'de', 'do', 'das', 'dos', 'e', 'a', 'o', 'em']);
/** Palavras que todo comprador tem no nome: não servem para dizer que são o mesmo. */
const PALAVRAS_DE_FUNDO =
  /^(?:fundos?|fidc|investimentos?|direitos?|creditori[oa]s?|creditos?|responsabilidade|limitada?|nao|padronizados?|np|ltda|sa|s|cia|companhia|securitizadora|judiciais|ativos|participativ[oa]s|invest)$/;

function palavras(nome: string): string[] {
  const todas = semAcento(nome)
    .replace(/\bs[./ ]?a\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((p) => p && !PARTICULAS.has(p));
  return [...new Set(todas)];
}

/** Uma letra trocada, a mais, a menos ou fora de ordem ("aria" e "Maria", "Slva" e "Silva"). */
function quaseIgual(a: string, b: string): boolean {
  if (Math.max(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [ra, rb] = [a.slice(i), b.slice(i)];
  return (
    ra.slice(1) === rb.slice(1) ||
    ra.slice(1) === rb ||
    ra === rb.slice(1) ||
    (ra[0] === rb[1] && ra[1] === rb[0] && ra.slice(2) === rb.slice(2))
  );
}

/**
 * De 0 (outra pessoa) a 1 (nome igual). Exige que o nome mais curto caiba no
 * mais longo, com no máximo uma palavra escrita diferente: "Ana Modelo Lima"
 * e "Ana Maria de Lima" dividem duas palavras e não são a mesma pessoa.
 */
function semelhanca(a: string, b: string): number {
  const [curto, longo] = [palavras(a), palavras(b)].sort((x, y) => x.length - y.length);
  if (curto.length === 0 || (curto.length === 1 && longo.length > 1)) return 0;
  const faltam = curto.filter((p) => !longo.includes(p));
  if (faltam.length > 1) return 0;
  if (faltam.length === 1) {
    const parecida = longo.some((p) => !curto.includes(p) && quaseIgual(p, faltam[0]));
    if (!parecida && curto.length < 4) return 0;
  }
  return (curto.length - faltam.length / 2) / longo.length;
}

/** O mesmo comprador escrito de outro jeito ("FIDC Alfa Brasil"). */
function mesmoComprador(a: string, b: string): boolean {
  const [pa, pb] = [palavras(a), palavras(b)];
  let [x, y] = [pa, pb].map((ps) => ps.filter((p) => !PALAVRAS_DE_FUNDO.test(p)));
  if (x.length === 0 || y.length === 0) [x, y] = [pa, pb];
  const comuns = x.filter((p) => y.includes(p) || y.some((q) => quaseIgual(p, q))).length;
  return comuns > 0 && comuns / Math.min(x.length, y.length) >= 0.75;
}

/**
 * O mesmo fundo sai escrito de muitos jeitos. Acerta a grafia e tira o que é só
 * regime legal, para a mesma empresa ter um nome só na lista.
 */
const grafiaDoComprador = (nome: string) =>
  nome
    .replace(/\bFundos? de (?:de )?Investimentos? em Direitos Credit[óo]rios\b/gi, (m) =>
      m === m.toUpperCase()
        ? 'FUNDO DE INVESTIMENTO EM DIREITOS CREDITÓRIOS'
        : 'Fundo de Investimento em Direitos Creditórios',
    )
    .replace(/[\s,-]*\b(?:de\s+)?Responsabilidade I?limitada\b/gi, '')
    .replace(/\s+N[ãa]o[- ]Padronizados?\b(?:\s+NP\b)?/gi, '')
    .replace(/\bS\s?[/.]\s?A\b\.?/g, 'S.A.')
    .replace(/\bLtda\b\.?/gi, nome === nome.toUpperCase() ? 'LTDA.' : 'Ltda.')
    .trim();

/** Nome começa com maiúscula: "crédito em sede de Precatórios" não é ninguém. */
const ehNome = (s: string) => /^[A-ZÀ-Ú0-9]/.test(s) && s.length <= 300;

const EH_FUNDO =
  /\bFIDC|fundos? de invest|securitizadora|direitos credit[óo]rios|\bprecat[óo]rios?\b/i;
const EH_ADVOCACIA = /\badvoca(?:cia|dos)\b|\bconsultores jur[íi]dicos\b/i;

// --- Uma publicação ------------------------------------------------------------

type Estado = 'pedida' | 'registrada' | 'negada' | 'desfeita';
type Negocio = {
  data: string;
  vendedor: string | null;
  comprador: string;
  percentual: number | null;
  /** O próprio texto diz que é a parte dos honorários. */
  honorarios: boolean;
  estado: Estado;
};

type Parte = { papel: string; nome: string };

type Lida = {
  data: string;
  /** Às vezes o Diário publica só o cabeçalho. */
  vazia: boolean;
  /** Publicação de uma vara, sem o cabeçalho do setor de precatórios. */
  deFora: boolean;
  partes: Parte[];
  /** Quem recebe, segundo o corpo do texto. */
  credores: string[];
  advogados: string[];
  negocios: Negocio[];
  /** Pediram para registrar uma venda. `de` só quando o texto diz de quem é. */
  pedido: { de: string | null; honorarios: boolean; novo: boolean } | null;
  /** Desistiram do registro, ou esclareceram que não há venda. */
  desistiu: string | null;
  /** "Torno sem efeito a decisão". */
  anulou: boolean;
  /** "Retifico a decisão no tocante ao percentual cedido, qual seja, 70%". */
  percentualCerto: number | null;
  /** O Tribunal decidiu (a favor ou contra) um pedido de venda. */
  decidiu: boolean;
  /** Todos os parágrafos que falam de venda, entendidos ou não. */
  falamDeVenda: string[];
  /** Frase que fala de venda e nenhuma regra entendeu. */
  semExplicacao: string | null;
  avisos: { aviso: Aviso; trecho: string }[];
  /** Valor preso por ordem do Tribunal. */
  preso: string | null;
  /** "Registro da sucessão do crédito", sem ser venda para empresa. */
  sucessao: string | null;
  /** Acordo com o Estado, compensação de dívida ou cancelamento. */
  outroDestino: string | null;
  trecho: string | null;
};

const ROTULOS =
  'Credor(?:a|es|as)?|Cedentes?|Cession[áa]ri[oa]?s?|Devedor(?:a|es|as)?|Herdeir[oa]s?|Requerentes?|Requerid[oa]s?|Terceir[oa]s?(?: I(?:nteressad[oa]s?)?)?|Interessad[oa]s?|Intssad[oa]s?|Esp[óo]lio|Inventariante|Advogad[oa]s?|Procurador(?:a|es|as)?';

function separar(texto: string): { cabecalho: string; corpo: string } {
  const m = /Precat[óo]rio\s*-\s*(.*?)(?:\s-\s'|$)/i.exec(texto);
  if (m && m[1].length < 4000)
    return { cabecalho: m[1], corpo: texto.slice(m.index + m[0].length) };
  return { cabecalho: texto.slice(0, 900), corpo: texto };
}

function lerPartes(cabecalho: string): Parte[] {
  const re = new RegExp(
    `(?:^|\\s-\\s|\\s)(${ROTULOS})\\s*:\\s*(.+?)(?=\\s+-\\s+[A-ZÀ-Ú][\\wÀ-ÿ ]{2,24}:|$)`,
    'gi',
  );
  // "Fulana - Sociedade Individual" é um nome só; "Alagoas - mantenham-se" já é o texto.
  const nome = (s: string) => limparNome(s.split(/\s+-\s+(?=[a-zà-ú])/)[0]).slice(0, 200);
  return [...cabecalho.matchAll(re)]
    .map((m) => ({ papel: semAcento(m[1]).slice(0, 7), nome: nome(m[2]) }))
    .filter((p) => p.nome);
}

/** Os parágrafos numerados ("01.", "02."). O número sai. */
function paragrafos(corpo: string): string[] {
  const semRodape = corpo.replace(/^(.*)'\s+-\s+(?:Des\.|Advs?:).*$/, '$1');
  return semRodape
    .split(
      /(?:^|(?<=[.,;:\]…”"'?!)]\s)|(?<=(?:DECISÃO|DESPACHO)\s))\d{1,2}\s?\.\s?(?=[A-ZÀ-Úa-zà-ú.,“"])/,
    )
    .map((p) => p.trim())
    .filter(Boolean);
}

/**
 * O Tribunal pergunta de quem é a conta dos honorários e aconselha: "caso deseje a mudança de
 * titularidade, pode fazê-lo por meio de cessão". Ninguém pediu venda. Só sai o texto exato:
 * uma palavra a mais e o parágrafo continua contando.
 */
const CONSELHO =
  /^Ressalvo que, caso deseje a mudan[çc]a de titularidade, pode faz[êe]-lo por meio de cess[ãa]o de cr[ée]dito\. Nest[ae] caso, [ée] necess[áa]rio que esteja em conformidade com o regulamentado pela Resolu[çc][ãa]o CNJ n[ºo°] 303\/2019, bem como nos termos da Resolu[çc][ãa]o n[ºo°] 21\/2023, deste Tribunal de Justi[çc]a\.?$/i;
const CONSELHO_FIM =
  /^Assim, dever[áa] apresentar o instrumento comprobat[óo]rio da cess[ãa]o de cr[ée]dito formalizado por escritura p[úu]blica, sob pena de indeferimento\.?$/i;

const semConselho = (ps: string[]) =>
  ps.filter(
    (p, i) => !CONSELHO.test(p) && !(i > 0 && CONSELHO.test(ps[i - 1]) && CONSELHO_FIM.test(p)),
  );

const FALA_DE_VENDA =
  /\bcess(?:[ãa]o|[õo]es)\b(?! de uso)|\bcedentes?\b|\bcession[áa]ri|\bced(?:eu|eram|id[oa]s?)\b|\bFIDC\b|\bfundos? de investimento|securitizadora|aliena[çc][ãa]o do cr[ée]dito|(?:compra e )?venda d[oe] (?:cr[ée]dito|precat[óo]rio)|\bceder\b|sub-?rog|direitos credit[óo]rios|\badquir(?:iu|iram|entes?)\b|aquisi[çc][ãa]o d[aeo]s? (?:cr[ée]dito|direito|precat)|transfer[êe]ncia d[aeo]s? (?:titularidade|cr[ée]dito|direito|precat)|substitui[çc][ãa]o d[aeo] (?:polo ativo|credor|titular)|\bnov[oa] (?:credor|titular)|\b(?:vend|alien)(?:eu|ou|eram|aram)\b|aliena[çc][ãa]o d[eo] (?:precat|cr[ée]dito)|transferi(?:u|ram|d[oa]) [^.]{0,30}(?:cr[ée]dito|direito|precat)/i;

/** Leis citadas e frases de sempre, que aparecem sem haver venda nenhuma. */
const FRASE_DE_SEMPRE =
  /(?:em caso de|eventual|eventuais|havendo|se houver|na hip[óo]tese de|vedad[ao]s?|veda(?:-se)?|n[ãa]o (?:h[áa]|houve|existe|consta|se trata de)|inexist[êe]ncia de|sem)\s+(?:a\s+|o\s+)?(?:registro de\s+)?(?:nova\s+|qualquer\s+)?(?:cess|cedente|cession)|^\s*(?:Art\. ?)?4[2-5]\. (?:O benefici[áa]rio|Ap[óo]s a apresenta)|poder[áa] ceder|regulamentou a cess[ãa]o|cess[ãa]o do cr[ée]dito inscrito em precat[óo]rios?, a Resolu|(?:somente|s[óo]) (?:ser[áa] registrada|produzir[áa] efeitos)|apenas ser[áa] liberado ao cession[áa]rio|registrar a cess[ãa]o e a penhora/i;

/** "Não há cessão anterior, razão pela qual defiro o registro da cessão": não é só frase de sempre. */
const MANDA_REGISTRAR =
  /\b(?:defiro|homolog(?:o|ad[ao])|registrem?-se|anote-se|determin(?:o|ando)|registrou|anotou|averb\w+|proceda-se|juntou|apresentou|firmad[oa])\b/i;

/** Frase por frase: a lei citada não pode esconder a venda contada logo depois dela. */
const falaDeVenda = (p: string) =>
  p
    .split(/(?<=[a-zà-ÿ)\]"”][.;])\s+(?=[A-ZÀ-Ú§])/)
    .some(
      (frase) =>
        FALA_DE_VENDA.test(frase) && (!FRASE_DE_SEMPRE.test(frase) || MANDA_REGISTRAR.test(frase)),
    );

/** "80%" ou, quando o sinal falta, "100 (cem por cento)". "0,80 (oitenta por cento)" não. */
const PERCENTUAL =
  '(\\d{1,3}(?:[.,]\\d{1,4})?)\\s*(?:%|(?<=\\s[1-9]\\d{0,2}\\s*)(?=\\([^()%]{3,80}por cento\\)))';

/** Quem compra: "Às fls. 28/30, o FUNDO X, informou" → "FUNDO X". */
function quemInformou(antes: string): string {
  return limparNome(
    antes
      .replace(
        /^.*?\bfls?\.?\s*[\dºª/.,\s–-]*(?:(?:e|a|c\/c|ss)\.?\s+(?:fls?\.?\s*)?(?=\d)[\dºª/.,\s–-]*)*/i,
        '',
      )
      .replace(
        /^(?:em (?:sequ[êe]ncia|seguida)|na sequ[êe]ncia|ademais|outrossim|por sua vez|ainda)\s*,?/i,
        '',
      ),
  );
}

/** Corta o nome onde a frase continua. */
function ateOFimDoNome(s: string): string {
  return limparNome(
    s.split(
      /\s+\((?!principal|pessoa)|;|,?\s+(?:o que (?:foi|restou)|consoante|conforme|mediante|bem como|em favor de|e como cession|no percentual|na propor[çc][ãa]o|por meio d|nos termos|fazendo constar|foi (?:homolog|registr|defer)|, ?ora ceden|primeiramente|respectivamente)|,? ora cedente|\.\s+(?=[A-ZÀ-Ú]{1}[a-zà-ú]*,? )(?<!\b(?:S\.A|Ltda|Cia)\.\s)/i,
    )[0],
  );
}

/** "80%, preservados os honorários": a venda não é dos honorários. */
const RESSALVA_DE_HONORARIOS =
  /(?:\b(?:ressalv|preserv|resguard|exclu|excet|descont|deduz|abat)\w*|\bsalvo|\b(?:com|[àa]) exce[çc][ãa]o d|\bsem preju[íi]zo d|\bn[ãa]o (?:inclu|abrang)\w*)[^.;]{0,40}?honor[áa]rios/gi;

type Relato = Omit<Negocio, 'data' | 'estado'> & { jaDeferido: boolean };

/** "o FUNDO informou acerca da celebração do Termo de Cessão, correspondente a 80%..." */
function lerRelato(p: string): Relato[] {
  const verbo =
    /\b(?:foi |foram )?(?:inform(?:ou|aram|ada)|comunic(?:ou|aram|ada)|notici(?:ou|aram))\b(?=.{0,60}(?:celebra|formaliza|sucess|cess[ãa]o|escritura))/i.exec(
      p,
    );
  if (!verbo || !/cess(?:[ãa]o|[õo]es)/i.test(p)) return [];
  const passiva = /^foi|^foram/i.test(verbo[0]);
  const informou = passiva ? '' : quemInformou(p.slice(0, verbo.index));
  const resto = p.slice(verbo.index);
  const jaDeferido =
    /o que (?:foi|restou) (?:deferid|homologad|registrad)|(?:consoante|conforme) (?:a )?decis[ãa]o de fl/i.test(
      resto,
    );

  // Um parágrafo pode trazer duas vendas: "80% ..., bem como de 20% ...".
  const inicios = [
    ...resto.matchAll(
      new RegExp(
        `(?:correspondentes?|bem como|assim como|e)\\s+(?:o\\s+)?(?:correspondente\\s+)?(?:a|de)?\\s*${PERCENTUAL}`,
        'gi',
      ),
    ),
  ].filter((m, i) => i === 0 || /^(?:bem|assim|e)\b/i.test(m[0]));
  const pedacos = inicios.length
    ? inicios.map((m, i) => ({ pct: numero(m[1]), t: resto.slice(m.index, inicios[i + 1]?.index) }))
    : [{ pct: null, t: resto }];

  return pedacos.flatMap(({ pct, t }) => {
    const cedente =
      /\bcedentes?\s*,?\s*(?:a princ[íi]pio\s*,|(?:é|s[ãa]o)\s)?\s*(.+)$/i.exec(
        t.replace(/,?\s+ora cedentes?\b.*$/i, ''),
      ) ?? /precat[óo]rio\s+(?:d[aeo]s?)\s+(.+?),?\s+ora cedentes?/i.exec(t);
    const vendedor = cedente ? ateOFimDoNome(cedente[1]) || null : null;
    const antesDoNome = cedente ? t.slice(0, t.indexOf(cedente[1])) : t.slice(0, 220);
    // Sem o nome de quem vendeu, mais da metade não passa por "só o advogado".
    const honorarios =
      /honor[áa]rios/i.test(antesDoNome.replace(RESSALVA_DE_HONORARIOS, '')) &&
      !(vendedor === null && (pct ?? 0) > 50);
    const doTotal = new RegExp(`equivalentes?\\s+[àa]\\s+${PERCENTUAL}`, 'i').exec(t);
    // "50% do destaque de honorários" não é 50% do precatório; "30% do valor do
    // presente precatório, correspondente ao destaque" é.
    const inteiro =
      (pct ?? 100) <= 50 &&
      /^[^%]*%\s*(?:\([^)]*\)\s*)?do valor d[oe] (?:presente )?precat/i.test(t);
    const percentual = doTotal ? numero(doTotal[1]) : honorarios && !inteiro ? null : pct;
    const base = { percentual, honorarios, jaDeferido };

    const cessionario = /como cession[áa]ri[oa]s?\s+(.+)$/i.exec(t);
    const primeiro =
      /(?:primeiramente\s*,?\s*(?:para|em favor d[aeo])|em favor d[aeo])\s+(.+?)(?=\s+\(fls|\.\s+E,|\s+e,?\s+(?:posterior|sucessiv)|,|$)/i.exec(
        t,
      );
    const comprador = primeiro
      ? limparNome(primeiro[1])
      : cessionario
        ? ateOFimDoNome(cessionario[1])
        : informou;
    if (!comprador) return [];
    const vendas: Relato[] = [{ ...base, vendedor, comprador }];
    // "primeiramente, para A. E, sucessivamente de A para B": B comprou de A.
    if (primeiro && informou && !mesmoComprador(informou, comprador)) {
      vendas.push({ ...base, honorarios: false, vendedor: comprador, comprador: informou });
    }
    return vendas;
  });
}

type Exame = {
  vendedor: string;
  comprador: string | null;
  percentual: number | null;
  honorarios: boolean;
  jaDecidido: boolean;
};

/** "verifica-se que o credor FULANO cedeu 100% de sua parte do crédito para FUNDO, mediante..." */
function lerExame(p: string): Exame[] {
  const m =
    /(?:verifica-se que|constat[oa](?:-se)? que|que|^)\s+((?:[oa]s?\s+)?(?:ent[ãa]o\s+)?(?:credor\w*|escrit[óo]rio|sociedade|advogad[oa])?.{3,200}?),?\s+(?:a\s+)?(?:cedeu|cederam)\b(.*)$/i.exec(
      p,
    );
  if (!m) return [];
  const honorarios = /honor[áa]rios/i.test(m[1]);
  const vendedor = limparNome(
    m[1].replace(
      /^(?:[oa]s?\s+)?credor\w*\s+(?:d[eo]s?\s+(?:destaque\s+d[eo]s?\s+)?honor[áa]rios(?:\s+advocat[íi]cios)?(?:\s+contratuais)?|origin[áa]ri[oa]s?|principal|titular)\s+/i,
      '',
    ),
  );
  const comprador =
    /cr[ée]ditos?(?:\s+n[eo]\w*\s+(?:presente\s+)?precat[óo]rio)?\s*(?:\([^()]*(?:\([^()]*\)[^()]*)*\)\s*)?(?:para|aos?|[àa])\s+(.+?)(?=,?\s+(?:mediante|consoante|conforme|nos termos|at[ée] ent[ãa]o)|\.?$)/i.exec(
      m[2],
    );
  const doTotal = new RegExp(
    `(?:corresponde\\w*|equival\\w*)\\s+[àa]\\s+${PERCENTUAL}[^.]{0,60}precat`,
    'i',
  ).exec(m[2]);
  return [
    {
      vendedor,
      comprador: comprador ? limparNome(comprador[1]) : null,
      percentual: doTotal ? numero(doTotal[1]) : null,
      honorarios,
      jaDecidido: /decis[ãa]o de fl/i.test(m[2]),
    },
  ];
}

/**
 * "requisitado o registro da sucessão de crédito homologada nos autos de origem
 * de FULANO para EMPRESA, no percentual de 80%": venda aceita na vara. Se quem
 * recebe é pessoa, "sucessão" pode ser herança e não entra aqui.
 */
function lerVendaDaOrigem(p: string): Relato[] {
  const m =
    /\b(sucess|cess)[ãa]o\s+d[eo]s?\s+cr[ée]ditos?\s+homologad[ao]\s+(?:nos autos|no processo|na vara|no ju[íi]zo) de origem,?\s+de\s+(.+?)\s+para\s+(.+?)(?=,?\s+n[oa] (?:percentual|propor)|,?\s+em conformidade|,?\s+conforme|\.?$)/i.exec(
      p,
    );
  if (!m) return [];
  const comprador = limparNome(m[3]);
  if (/^sucess/i.test(m[1]) && !EH_EMPRESA.test(comprador)) return [];
  const pct = new RegExp(`percentual de\\s*${PERCENTUAL}`, 'i').exec(p);
  return [
    {
      vendedor: limparNome(m[2]),
      comprador,
      percentual: pct ? numero(pct[1]) : null,
      honorarios: false,
      jaDeferido: true,
    },
  ];
}

/** "registre a cessão dos créditos de A para B, e sucessivamente de B para C, fazendo constar" */
function lerOrdem(inteiro: string): { vendedor: string; comprador: string }[] {
  // "DEFIRO a venda para B, ao passo que INDEFIRO a de A": da frase que nega, vale
  // só o que vem do DEFIRO até ela. "Quanto à venda de A, INDEFIRO" sai inteira.
  const p = /\bDEFIRO\b/.test(inteiro)
    ? inteiro
        .split(/(?<=[.;])\s+(?=[A-ZÀ-Ú])/)
        .map((f) =>
          /\bINDEFIRO\b/.test(f)
            ? (/\bDEFIRO\b.*?(?=,?\s*(?:(?:ao passo que|enquanto|mas|e|por[ée]m|contudo),?\s+)?\bINDEFIRO\b)/.exec(
                f,
              )?.[0] ?? '')
            : f,
        )
        .join(' ')
    : inteiro;
  if (/\bn[ãa]o h[áa] cess|desist[êe]ncia|\bINDEFIRO\b/i.test(p)) return [];
  if (!/registr|\bdefir|deferid|homolog/i.test(p)) return [];
  // "registre a cessão de A para B; registre a cessão de C para D": são duas.
  return p.split(/;\s+(?=[^;]{0,40}\bcess[ãa]o\b)/).flatMap(lerPares);
}

function lerPares(p: string): { vendedor: string; comprador: string }[] {
  const m =
    /cess(?:[ãa]o|[õo]es)\s+(?:de\s+\d[\d.,]*\s*%\s*(?:\([^)]*\)\s*)?)?(?:d[aeo]s?\s+(?:respectivos?\s+)?cr[ée]ditos?\s+)?d[aeo]s?\s+(.{1,600}?\s+para\s+.{1,2000}?)(?=,?\s+(?:(?:fazendo )?constar\b|inscritas? em|conforme|consoante|nos termos|no percentual|foi|foram|que foi)\b|[.;]?\s*$)/i.exec(
      p,
    );
  if (!m) return [];
  const pares: { vendedor: string; comprador: string }[] = [];
  const lados = m[1].split(/\s+para\s+(?:para\s+)?/i);
  let vendedor = lados[0];
  lados.slice(1).forEach((lado, i) => {
    const proximo =
      i < lados.length - 2
        ? /^(.*?)\s*[,;]?\s+(?:e|bem como|assim como)\s*,?\s*(?:(?:sucessivamente|posteriormente|em seguida)\s*,?\s*)?d[aeo]s?\s+(.+)$/i.exec(
            lado,
          )
        : null;
    pares.push({ vendedor: limparNome(vendedor), comprador: limparNome(proximo?.[1] ?? lado) });
    if (proximo) vendedor = proximo[2];
  });
  return pares.filter((x) => ehNome(x.vendedor) && ehNome(x.comprador));
}

/** "A e B" vendendo juntos viram dois. "Alfa e Beta Advocacia" continua um. */
function separarVendedores(nome: string): string[] {
  if (EH_ADVOCACIA.test(nome) || EH_FUNDO.test(nome) || /\b(?:ltda|s\.?\/?a)\b/i.test(nome))
    return [nome];
  return nome
    .split(/\s*,\s*|\s+e\s+(?=[A-ZÀ-Ú][\wÀ-ÿ]+\s)/)
    .map(limparNome)
    .filter(Boolean);
}

/** O aviso que abre cada pedido de venda. Os despachos seguintes falam do mesmo pedido. */
const PEDIDO_NOVO =
  /pleito de homologa[çc][ãa]o d[ea] (?:nova )?cess|peti[çc][ãa]o de cess[ãa]o de cr[ée]dito protocolada/i;
const PEDIDO =
  /pleito de homologa[çc][ãa]o d[ea] (?:nova )?cess|peti[çc][ãa]o de cess[ãa]o|noticiada a (?:formaliza|celebra)|(?:instrumento|documenta[çc][ãa]o|comprovante)[^.]{0,60}\bda (?:respectiva )?cess[ãa]o|juntada do instrumento de cess|cess[ãa]o de cr[ée]dito o pleito|(?:cedentes?\s*(?:e|,)[^.]{0,80}cession[áa]ri\w+)[^.]{0,40}(?:para|esclare)|registrada a cess[ãa]o do cr[ée]dito a ser destacado|antes da an[áa]lise do pedido|cession[áa]ri[oa][^.]{0,160}apresentar documento/i;

function lerPedido(ps: string[]): Lida['pedido'] {
  const p = ps.find((x) => PEDIDO.test(x));
  if (!p) return null;
  const de =
    /relativ[oa]\s+(?:ao?s?|[àa])\s+cedentes?\s+(?:titular do destaque de honor[áa]rios contratuais\s+)?([^,."(]{4,120})/i.exec(
      p,
    ) ?? /credores\s+cedentes?\s+([A-ZÀ-Ú][^,."(]{4,120}?)\s+e\s+cession/.exec(p);
  return {
    novo: PEDIDO_NOVO.test(p),
    de: de ? limparNome(de[1]) : null,
    honorarios:
      /cr[ée]dito a ser destacado|cedente titular do destaque|destaque de honor[áa]rios advocat[íi]cios contratuais foi deferido/i.test(
        p,
      ),
  };
}

// --- Avisos ----------------------------------------------------------------------

const PAGO =
  /precat[óo]rio\s+(?:j[áa]\s+)?(?:(?:foi|est[áa]|encontra-se)\s+)?(?:devidamente\s+|integralmente\s+|totalmente\s+)*(?:pago|quitado|liquidado)\b|quita[çc][ãa]o\s+(?:integral\s+|total\s+)?d[eo]\s+(?:presente\s+)?(?:precat[óo]rio|cr[ée]dito)|pagamento\s+(?:integral\s+|total\s+)?(?:d[eo]\s+(?:presente\s+)?precat[óo]rio\s+)?(?:j[áa]\s+)?(?:foi\s+)?(?:efetuado|realizado|efetivado)|alvar[áa]s?\s+(?:j[áa]\s+|foi\s+|foram\s+)*(?:expedid|levantad|pag)[oa]s?|visando a libera[çc][ãa]o dos? pagamentos? do presente precat|baixa definitiva|arquivamento definitivo|extin[çt][^.]{0,40}pelo pagamento/i;
/** Fala de um pagamento que ainda vai vir. */
const PAGO_NO_FUTURO =
  /(?:at[ée]|ap[óo]s|quando|enquanto|se|caso|para)\s+(?:que\s+)?(?:a\s+|o\s+|haja\s+|houver\s+|seja\s+|for\s+|efetuad[oa]\s+)?(?:quita|pagamento|alvar|precat[óo]rio (?:for|ser|seja))/i;
const PENHORA =
  /(?:defiro|determin[oa]|averb\w+|registr\w+|anot\w+|houve|existe|consta|termo de|auto de|mandado de|comunic\w+|notici\w+|solicit\w+|ordem de|of[íi]cio)[^.]{0,120}\b(?:penhora|arresto|sequestro)\b|\bpenhora no rosto dos autos/i;
const SEM_PENHORA =
  /(?:n[ãa]o (?:h[áa]|houve|existe|consta)[^.]{0,30}|sem|eventual|em caso de|havendo|inexist\w+(?: de)?|vedad[ao] a|libera\w+ da|levantamento da|baixa da|desconstitui\w+ (?:d?a )?)\s*(?:qualquer\s+)?(?:registro de\s+)?(?:penhora|arresto|sequestro)/i;
const FALECIMENTO =
  /\besp[óo]lio\b|\bfalecimento d|\bfalecid[oa]\b|\b[óo]bito d|\bherdeir[oa]s?\b|\binventaria(?:nte|d[oa])\b/i;
/** O crédito passou para outro nome: por herança ou por venda. O Tribunal usa a mesma palavra. */
const SUCESSAO = /sucess[ãa]o d[eo]s? (?:cr[ée]ditos?|credor(?:es)?)\b/i;
const EH_EMPRESA =
  /\b(?:ltda|eireli|s\.?\/?a|servi[çc]os|neg[óo]cios|consultoria|investimentos?|participa[çc][õo]es|capital|securitizadora|fidc|fundos?|banco)\b/i;
const PRESO =
  /Certid[ãa]o do Valor L[íi]quido Dispon[íi]vel|bloqueio (?:total|integral|parcial) do (?:presente )?precat[óo]rio|(?:mantenham?-se|manter|mantid[oa]s?|ser[áa] mantido|sejam?)\s+(?:os valores\s+)?caucionad/i;
const OUTRO_DESTINO =
  /\bacordo direto\b|c[âa]mara de concilia[çc][ãa]o|compensa[çc][ãa]o(?! da mora)[^.]{0,60}(?:precat|d[íi]vida ativa|d[ée]bitos? tribut|tributos)|cancelamento d[eo] (?:presente\s+|referido\s+)?precat|precat[óo]rio (?:foi |est[áa] )?cancelado/i;

function lerAvisos(partes: Parte[], ps: string[]): Pick<Lida, 'avisos' | 'preso' | 'outroDestino'> {
  const avisos: Lida['avisos'] = [];
  const pago = ps.find((p) => PAGO.test(p) && !PAGO_NO_FUTURO.test(p));
  if (pago) avisos.push({ aviso: 'pago', trecho: pago });
  const penhora = ps.find((p) => {
    // A lei que manda "registrar a cessão e a penhora" não diz que há uma.
    const semLei = p.replace(/registrar a cess[ãa]o e a penhora/gi, '');
    return PENHORA.test(semLei) && !SEM_PENHORA.test(semLei);
  });
  if (penhora) avisos.push({ aviso: 'penhora', trecho: penhora });
  const falecido = ps.find((p) => FALECIMENTO.test(p));
  const naParte = partes.find((x) => x.papel.startsWith('herdei') || /esp[óo]lio/i.test(x.nome));
  if (falecido || naParte) avisos.push({ aviso: 'falecimento', trecho: falecido ?? naParte!.nome });
  return {
    avisos,
    preso: ps.find((p) => PRESO.test(p)) ?? null,
    outroDestino: ps.find((p) => OUTRO_DESTINO.test(p)) ?? null,
  };
}

// --- Lê uma publicação inteira ------------------------------------------------------

function lerUma(pub: PublicacaoLida): Lida {
  const texto = limparTexto(pub.texto ?? '');
  const { cabecalho, corpo } = separar(texto);
  const partes = lerPartes(cabecalho);
  const ps = semConselho(paragrafos(corpo));
  const data = pub.dataDisponibilizacao;

  const relatos = ps.flatMap((p) => [...lerRelato(p), ...lerVendaDaOrigem(p)]);
  const exames = ps.flatMap(lerExame);
  const ordens = ps.flatMap(lerOrdem);
  const negou = ps.some((p) => /\bINDEFIRO\b/.test(p) && /cess[ãa]o/i.test(p));
  const deferiu =
    ordens.length > 0 ||
    ps.some(
      (p) =>
        /cess(?:[ãa]o|[õo]es)/i.test(p) &&
        !FRASE_DE_SEMPRE.test(p) &&
        (/\bDEFIRO\b[^.]{0,120}.*\bregistre|\bhomologo\b/i.test(p) ||
          /cess[ãa]o (?:j[áa] )?foi (?:devidamente )?(?:homologad|registrad|deferid)|foi (?:registrad|homologad|deferid)a[^.]{0,40} a cess[ãa]o|(?:cumpra-se a decis[ãa]o de|determinando o) registro da cess[ãa]o/i.test(
            p,
          )),
    );

  const credores = ps.flatMap((p) => [
    ...[...p.matchAll(/expedida em favor d[aeo]s?\s+(.+?)\s+contra\s/gi)].map((m) => m[1]),
    ...[
      ...p.matchAll(
        /figuram?,?\s+como\s+parte\s+credora(?:\s+origin[áa]ria)?\s*,?\s*(.+?)\s*,?\s+(?:e\s*,?\s*)?como\s+devedor/gi,
      ),
    ].map((m) => m[1]),
    // "O precatório de nº X tem por credor principal Fulana": é de outro precatório.
    ...[
      ...p
        .replace(/^.*\bo precat[óo]rio de n[ºo°].*$/i, '')
        .matchAll(/credora? principal\s+([A-ZÀ-Ú].+?)(?=,|\s+para\s|\s+corresp|\.)/g),
    ].map((m) => m[1]),
  ]);

  const negocios: Negocio[] = [];
  const usados = new Set<Relato>();
  const daqui = [
    ...partes.filter((p) => /^credor|^cedente/.test(p.papel)).map((p) => p.nome),
    ...credores,
  ];
  for (const { vendedor, comprador } of ordens) {
    const relatados = relatos.filter((r) => r.vendedor && mesmoVendedor(vendedor, r.vendedor));
    // Às vezes o relato sai com o nome de outro processo. O comprador é o mesmo e
    // a ordem manda: vale o nome da ordem. Se o nome é o do credor, não é engano.
    const trocado =
      relatados.length === 0 && ordens.length === 1 && relatos.length === 1
        ? relatos.find(
            (r) =>
              !r.jaDeferido &&
              mesmoComprador(r.comprador, comprador) &&
              !daqui.some((c) => r.vendedor && semelhanca(c, r.vendedor) > 0),
          )
        : undefined;
    // Ou a ordem sai com vendedor e comprador invertidos.
    const invertido = relatos.find(
      (r) =>
        r.vendedor &&
        mesmoComprador(r.vendedor, comprador) &&
        mesmoComprador(r.comprador, vendedor),
    );
    if (invertido) {
      usados.add(invertido);
      negocios.push({ ...invertido, data, estado: 'registrada' });
      continue;
    }
    // Ou é a ordem que sai com o nome de outro processo, e o relato diz o credor.
    const [unico] = relatos;
    if (
      relatados.length === 0 &&
      ordens.length === 1 &&
      relatos.length === 1 &&
      unico.vendedor &&
      mesmoComprador(unico.comprador, comprador) &&
      daqui.some((c) => semelhanca(c, unico.vendedor!) > 0) &&
      !daqui.some((c) => semelhanca(c, vendedor) > 0)
    ) {
      usados.add(unico);
      negocios.push({ ...unico, data, estado: 'registrada' });
      continue;
    }
    if (trocado) usados.add(trocado);
    const achados = relatados.length
      ? relatados
      : [trocado ?? exames.find((e) => mesmoVendedor(vendedor, e.vendedor))];
    for (const achado of achados) {
      negocios.push({
        data,
        vendedor: achado && achado !== trocado ? achado.vendedor : vendedor,
        comprador,
        percentual: achado?.percentual ?? null,
        honorarios: achado?.honorarios ?? false,
        estado: 'registrada',
      });
    }
    // "A e B para C", com relato só da venda do A: a do B também foi registrada.
    const faltam = separarVendedores(vendedor).filter(
      (nome) => !achados.some((x) => !x || x === trocado || mesmoVendedor(nome, x.vendedor)),
    );
    for (const nome of faltam) {
      negocios.push({
        data,
        vendedor: nome,
        comprador,
        percentual: null,
        honorarios: false,
        estado: 'registrada',
      });
    }
    relatados.forEach((r) => usados.add(r));
  }
  const estado: Estado = negou
    ? 'negada'
    : deferiu && ordens.length === 0
      ? 'registrada'
      : 'pedida';
  for (const r of relatos) {
    if (usados.has(r)) continue;
    negocios.push({
      data,
      vendedor: r.vendedor,
      comprador: r.comprador,
      percentual: r.percentual,
      honorarios: r.honorarios,
      estado: r.jaDeferido ? 'registrada' : estado,
    });
  }
  if (relatos.length === 0 && ordens.length === 0) {
    for (const e of exames) {
      negocios.push({
        data,
        vendedor: e.vendedor,
        comprador: e.comprador ?? '',
        percentual: e.percentual,
        honorarios: e.honorarios,
        estado: e.jaDecidido ? 'registrada' : estado,
      });
    }
  }

  const desistiu =
    ps.find((p) =>
      /desist[êe]ncia[^.]{0,60}(?:registro|homologa[çc][ãa]o)[^.]{0,20}cess|esclarec\w+ que n[ãa]o h[áa] cess/i.test(
        p,
      ),
    ) ?? null;
  const decidiu = deferiu || negou;
  const retificado = new RegExp(
    `retific[^.]{0,60}(?:\\.[^.]{0,40})?percentual[^%]{0,60}?${PERCENTUAL}`,
    'i',
  ).exec(corpo)?.[1];
  const anulou = ps.some((p) => /sem efeito a (?:r\. ?)?decis[ãa]o/i.test(p));
  const pedido = negocios.length === 0 && !decidiu && !desistiu ? lerPedido(ps) : null;
  const entendida = negocios.length > 0 || pedido !== null || desistiu !== null;
  const semExplicacao = entendida ? null : (ps.find(falaDeVenda) ?? null);

  const advogados = [
    ...ps.flatMap((p) => [
      ...(/honor[áa]rios[^.]{0,60}em favor d[aeo]s?\s+(.+?)(?=,? em conformidade|,? conforme|,? nos termos|\.\s|$)/i
        .exec(p)?.[1]
        .split(/\s*\([^)]*%[^)]*\)\s*(?:,|e)?\s*/) ?? []),
      ...[
        ...p.matchAll(/contrato de honor[áa]rios advocat[íi]cios com\s+(.+?)(?=,|\s+nos termos)/gi),
      ].map((m) => m[1]),
    ]),
    ...(/'?\s-\sAdvs?:\s(.+)$/.exec(corpo)?.[1].split(/\s*\(OAB[^)]*\)\s*(?:-\s*)?|\s+-\s+/) ?? []),
  ];

  const decisivo = ps.find((p) => /\b(?:IN)?DEFIRO\b/.test(p) && /cess/i.test(p));
  const contou = ps.find((p) => lerRelato(p).length > 0) ?? ps.find((p) => lerExame(p).length > 0);
  const trecho =
    [contou, decisivo ?? (contou ? undefined : ps.find(falaDeVenda))]
      .filter(Boolean)
      .join(' (...) ') || null;

  return {
    data,
    vazia: ps.length === 0,
    deFora: ps.length > 0 && !/Precat[óo]rio\s*-/i.test(texto),
    partes,
    credores: credores.map(limparNome).filter(Boolean),
    advogados: advogados.map(limparNome).filter(Boolean),
    negocios,
    pedido,
    desistiu,
    anulou,
    percentualCerto: retificado ? numero(retificado) : null,
    decidiu,
    falamDeVenda: ps.filter(falaDeVenda),
    sucessao: ps.find((p) => SUCESSAO.test(p) && lerVendaDaOrigem(p).length === 0) ?? null,
    semExplicacao,
    ...lerAvisos(partes, ps),
    trecho,
  };
}

// --- Junta as publicações -------------------------------------------------------------

type Vendido = Negocio & { quem: QuemVendeu; revenda: boolean };

/** "ALFA (50%) e BETA (30%)" são duas vendas. */
function separarCompradores(v: Vendido): Vendido[] {
  const partes = [
    ...v.comprador.matchAll(
      new RegExp(`(.{1,300}?)\\s*\\(${PERCENTUAL}\\)(?:\\s*,|\\s+e\\s)?\\s*`, 'g'),
    ),
  ].map((m) => ({ ...v, comprador: m[1], percentual: numero(m[2]) }));
  return partes.length > 1 && somar(partes) === v.percentual ? partes : [v];
}

/** O cabeçalho às vezes traz o nome do comprador mais inteiro que o texto. */
function nomeCompleto(nome: string, lidas: Lida[]): string {
  return lidas
    .flatMap((l) => l.partes)
    .filter((p) => /^cession|^terceir|^int/.test(p.papel) && mesmoComprador(p.nome, nome))
    .reduce((m, p) => (palavras(p.nome).length > palavras(m).length ? p.nome : m), nome);
}

const vale = (n: Negocio) => n.estado === 'pedida' || n.estado === 'registrada';

const mesmoVendedor = (a: string | null, b: string | null) =>
  a === null || b === null
    ? a === b
    : semelhanca(a, b) > 0 || (EH_FUNDO.test(a) && EH_FUNDO.test(b) && mesmoComprador(a, b));

const maisCompleto = (a: string, b: string) => (b.length > a.length ? b : a);

/** Quando o Tribunal refaz ou retifica uma decisão, a anterior muda. */
function corrigir(lidas: Lida[]): void {
  lidas.forEach((l, i) => {
    const anterior = lidas.slice(0, i).findLast((x) => x.decidiu)?.negocios ?? [];
    if (l.anulou && l.decidiu) anterior.forEach((n) => (n.estado = 'desfeita'));
    if (l.percentualCerto !== null && anterior.length === 1) {
      anterior[0].percentual = l.percentualCerto;
    }
  });
}

/** A mesma venda contada em várias publicações é uma só; a decisão vale mais que o pedido. */
function juntar(negocios: Negocio[]): Negocio[] {
  const unicos: Negocio[] = [];
  for (const n of negocios) {
    const igual = unicos.find(
      (u) =>
        mesmoVendedor(u.vendedor, n.vendedor) &&
        (u.percentual === n.percentual || u.percentual === null || n.percentual === null) &&
        (!u.comprador || !n.comprador || mesmoComprador(u.comprador, n.comprador)),
    );
    if (!igual) {
      unicos.push({ ...n });
      continue;
    }
    if (n.estado !== igual.estado && igual.estado !== 'registrada') {
      igual.estado = n.estado;
      igual.data = n.data;
    }
    igual.percentual ??= n.percentual;
    igual.honorarios ||= n.honorarios;
    igual.comprador = maisCompleto(igual.comprador, n.comprador);
  }
  return unicos;
}

/**
 * O que só o cabeçalho conta: "Cedente: A - Cessionári: B" (ou "Terceiro I: B").
 * Vale a última publicação. Aparece já no pedido, antes da decisão, então com
 * pedido em aberto é 'pedida'. Quem já tem venda no texto não entra de novo.
 */
function doCabecalho(lidas: Lida[], negocios: Negocio[], donos: Donos): Negocio[] {
  const { data, partes } = lidas.at(-1)!;
  const nomes = (papel: string) =>
    partes.filter((p) => p.papel.startsWith(papel)).map((p) => p.nome);
  const [vendedores, compradores] = [nomes('cedente'), nomes('cession')];
  const aberto = pedidosAbertos(lidas).length > 0;
  const base = { data, percentual: null, honorarios: false };
  const achados: Negocio[] = compradores.length
    ? vendedores.map((vendedor, i) => ({
        ...base,
        vendedor,
        comprador: compradores[Math.min(i, compradores.length - 1)],
        estado: aberto ? 'pedida' : 'registrada',
      }))
    : [];
  const novos = achados.filter((a) => !negocios.some((n) => mesmoVendedor(n.vendedor, a.vendedor)));
  if (novos.length > 0 || !aberto) return novos;
  // O terceiro costuma ser quem comprou, mas às vezes é o próprio advogado.
  const conhecidos = [...donos.credores, ...donos.advogados];
  return [...nomes('terceir'), ...nomes('int')]
    .filter(
      (t) =>
        !negocios.some((n) => mesmoComprador(n.comprador, t)) &&
        !conhecidos.some((c) => semelhanca(c, t) > 0),
    )
    .map((comprador) => ({ ...base, vendedor: null, comprador, estado: 'pedida' }));
}

/**
 * Pedidos que ninguém decidiu. Uma decisão resolve um pedido, mesmo que conte
 * duas vendas: na dúvida o outro continua aberto, porque pode ser o do credor.
 * Uma desistência também tira um só. E o Tribunal repetir uma venda que já estava
 * registrada (a do advogado, de novo) não responde a pedido nenhum.
 */
function pedidosAbertos(lidas: Lida[]): Lida[] {
  let abertos: Lida[] = [];
  const registradas: Negocio[] = [];
  for (const l of lidas) {
    const repetida =
      l.negocios.length > 0 &&
      l.negocios.every((n) =>
        registradas.some(
          (r) => mesmoVendedor(r.vendedor, n.vendedor) && mesmoComprador(r.comprador, n.comprador),
        ),
      );
    if (l.desistiu || (l.decidiu && !repetida))
      abertos = abertos.filter((x) => x.pedido!.novo).slice(1);
    else if (l.pedido) abertos.push(l);
    registradas.push(...l.negocios.filter((n) => n.estado === 'registrada'));
  }
  return abertos;
}

type Donos = {
  /** Quem recebe, pelo cabeçalho. Sem "Credor:" no cabeçalho, pelo texto. */
  credores: string[];
  /** Quem só o corpo do texto chama de parte credora. */
  noTexto: string[];
  advogados: string[];
  devedores: string[];
};

function acharDonos(lidas: Lida[]): Donos {
  const nasPartes = (papel: string) =>
    lidas.flatMap((l) => l.partes.filter((p) => p.papel.startsWith(papel)).map((p) => p.nome));
  const noTexto = lidas.flatMap((l) => l.credores);
  const titulos = [
    nasPartes('credor'),
    noTexto,
    nasPartes('requere'),
    nasPartes('cedente').slice(0, 1),
  ];
  return {
    credores: [...(titulos.find((t) => t.length > 0) ?? []), ...nasPartes('herdei')],
    noTexto,
    advogados: lidas.flatMap((l) => l.advogados),
    devedores: [...nasPartes('devedor'), ...nasPartes('requeri')],
  };
}

/**
 * Quem o cabeçalho chama de credor hoje e quem ele chamava antes. O nome mudar
 * sem o Tribunal ter refeito a decisão pode ser uma venda que ninguém contou.
 */
function trocaDeCredor(lidas: Lida[]): { antes: string; agora: string; refeita: boolean } | null {
  const comCredor = lidas
    .map((l) => ({
      nomes: l.partes.filter((p) => p.papel.startsWith('credor')).map((p) => p.nome),
      refeita: l.anulou,
    }))
    .filter((l) => l.nomes.length > 0);
  if (comCredor.length < 2) return null;
  const [antes, agora] = [comCredor[0], comCredor.at(-1)!];
  if (agora.nomes.some((a) => antes.nomes.some((b) => semelhanca(a, b) > 0))) return null;
  return { antes: antes.nomes[0], agora: agora.nomes[0], refeita: agora.refeita };
}

const ehODevedor = (nome: string, donos: Donos) =>
  donos.devedores.some((d) => semelhanca(d, nome) > 0.9);

/** Mais da metade do precatório só pode ser a parte do credor: a do advogado é bem menor. */
const parteGrande = (n: Pick<Negocio, 'percentual' | 'honorarios'>) =>
  !n.honorarios && (n.percentual ?? 0) > 50;

function quemVendeu(
  negocio: Pick<Negocio, 'vendedor' | 'honorarios' | 'percentual'>,
  donos: Donos,
): QuemVendeu {
  const { vendedor, honorarios } = negocio;
  if (!vendedor) return honorarios ? 'advogado' : 'nao_diz';
  // O Tribunal às vezes escreve o nome do Estado no lugar de quem vendeu.
  if (ehODevedor(vendedor, donos))
    return honorarios ? 'advogado' : parteGrande(negocio) ? 'credor' : 'nao_diz';
  // Credor e advogados vendendo juntos: a parte do credor foi.
  const juntos = vendedor.split(/\s*,\s*|\s+e\s+(?=[A-ZÀ-Ú])/);
  if (juntos.length > 1 && donos.credores.some((c) => juntos.some((j) => semelhanca(c, j) > 0.7)))
    return 'credor';
  const nomes = [vendedor, ...separarVendedores(vendedor)];
  const maior = (lista: string[]) =>
    Math.max(0, ...lista.flatMap((x) => nomes.map((n) => semelhanca(x, n))));
  const [credor, noTexto, advogado] = [donos.credores, donos.noTexto, donos.advogados].map(maior);
  if (credor > 0 && credor >= advogado) return 'credor';
  // O cabeçalho diz que ele é o advogado; o texto diz que é o credor.
  if (noTexto > 0 && advogado > 0 && !honorarios) return 'nao_diz';
  if (honorarios || advogado > 0 || EH_ADVOCACIA.test(vendedor))
    return parteGrande(negocio) ? 'nao_diz' : 'advogado';
  return noTexto > 0 ? 'credor' : 'outro';
}

/** Soma até 100. Null quando nenhuma das vendas diz a porcentagem. */
function somar(vendas: Vendido[]): number | null {
  const pcts = vendas.flatMap((v) => (v.percentual === null ? [] : [v.percentual]));
  if (pcts.length === 0) return null;
  const soma = (ns: number[]) => Math.round(ns.reduce((a, b) => a + b, 0) * 100) / 100;
  // 80% para um e 80% para outro é a mesma parte vendida de novo, não 160%.
  return Math.min(100, soma(pcts) > 100 ? soma([...new Set(pcts)]) : soma(pcts));
}

function cortar(t: string): string {
  if (t.length <= 600) return t;
  return `${t.slice(0, 599).replace(/\s+\S*$/, '')}…`;
}

/** A venda existe e não dá para dizer que foi do credor nem do advogado. */
function porqueConferir({ vendedor, quem }: Vendido, donos: Donos): string {
  if (!vendedor) return 'O texto fala de uma venda e não diz quem vendeu.';
  if (ehODevedor(vendedor, donos)) return 'O texto traz o nome do devedor no lugar de quem vendeu.';
  if (quem === 'outro')
    return `Quem vendeu foi ${vendedor}, que não aparece como credor nem como advogado.`;
  if (donos.noTexto.some((c) => semelhanca(c, vendedor) > 0))
    return `Quem vendeu foi ${vendedor}, que aparece como credor e também como advogado.`;
  return `${vendedor} parece ser o advogado, mas vendeu mais da metade. Veja se era a parte do credor.`;
}

/** O credor como quem vende, sem o nome. "Os credores ficaram silentes" não entra. */
const CREDOR_CEDEU =
  /\b(?:parte credora|credora? principal|credora?)\s+(?:tamb[ée]m\s+)?(?:cedeu|vendeu|alienou|transferiu)\b|cess[ãa]o\s+(?:d[aeo]s?\s+cr[ée]ditos?\s+)?d[ao]\s+(?:parte credora|credora?(?: principal)?|cr[ée]dito principal)\b/i;

type Decisao = { situacao: Situacao; motivo: string | null; trecho?: string | null; em?: string };

function decidir(lidas: Lida[], vendas: Vendido[], donos: Donos): Decisao {
  const ultima = lidas.at(-1)!;
  const doCredor = vendas.filter((v) => v.quem === 'credor');
  const noTexto = (data: string) =>
    lidas.find((l) => l.data === data && l.negocios.length > 0) ?? ultima;
  const mostra = (v: Vendido) => ({ trecho: noTexto(v.data).trecho, em: v.data });

  const vendida = doCredor.find((v) => v.estado === 'registrada');
  if (vendida) {
    const motivo = ehODevedor(vendida.vendedor ?? '', donos)
      ? 'O Diário escreveu o nome do devedor no lugar de quem vendeu. Pela porcentagem, foi o credor.'
      : null;
    return { situacao: 'credor_vendeu', motivo, ...mostra(vendida) };
  }
  if (donos.credores.some((c) => EH_FUNDO.test(c))) {
    return {
      situacao: 'credor_vendeu',
      motivo: 'Quem recebe já é um fundo ou empresa que compra precatório.',
    };
  }

  const pedida = doCredor.find((v) => v.estado === 'pedida');
  if (pedida) return { situacao: 'em_analise', motivo: null, ...mostra(pedida) };
  const negada = doCredor[0];
  if (negada) {
    const trocou = vendas.some((v) => v.quem === 'advogado' && v.estado === 'registrada');
    return {
      situacao: 'conferir',
      motivo:
        negada.estado !== 'desfeita'
          ? 'O Tribunal negou o registro da venda do credor. Veja se ela foi desfeita.'
          : trocou
            ? 'O Tribunal registrou a venda do credor, voltou atrás e registrou a do advogado. Confirme que o credor não vendeu.'
            : 'O Tribunal registrou a venda do credor e depois voltou atrás. Veja por quê.',
      ...mostra(negada),
    };
  }

  // Pedido sem nome que ninguém decidiu depois: pode ser a parte do credor.
  const abertos = pedidosAbertos(lidas);
  const doAdvogado = ({ pedido: p }: Lida) =>
    quemVendeu({ vendedor: p!.de, honorarios: p!.honorarios, percentual: null }, donos) ===
    'advogado';
  const aberto = abertos.filter((l) => !doAdvogado(l));
  if (aberto.length > 0) {
    const l = aberto.at(-1)!;
    // Só quando nenhum pedido traz o próprio credor como quem vende.
    const doCredorNao = !lidas.some((x) =>
      donos.credores.some((c) => x.pedido?.de && semelhanca(c, x.pedido.de) > 0),
    );
    return {
      situacao: 'em_analise',
      motivo:
        doCredorNao && lidas.some((x) => x.pedido?.honorarios)
          ? 'O Tribunal só falou da parte do advogado. O credor pode não ter vendido: vale perguntar.'
          : null,
      trecho: l.trecho,
      em: l.data,
    };
  }

  const estranha = vendas.find((v) => (v.quem === 'outro' && !v.revenda) || v.quem === 'nao_diz');
  if (estranha) {
    return {
      situacao: 'conferir',
      motivo: porqueConferir(estranha, donos),
      ...mostra(estranha),
    };
  }
  const confusa = lidas.findLast((l) => l.semExplicacao);
  if (confusa) {
    return {
      situacao: 'conferir',
      motivo: 'O texto fala de venda de um jeito fora do padrão.',
      trecho: confusa.semExplicacao,
      em: confusa.data,
    };
  }
  const largada = lidas.findLast((l) => l.desistiu);
  if (largada && vendas.length === 0) {
    return {
      situacao: 'conferir',
      motivo: /n[ãa]o h[áa] cess/i.test(largada.desistiu!)
        ? 'Perguntaram de uma venda e a resposta foi que ela não existe. Confirme com o credor.'
        : 'Falaram de uma venda e depois disseram que ela não vale. Veja por quê.',
      trecho: largada.desistiu,
      em: largada.data,
    };
  }

  for (const l of [...lidas].reverse()) {
    const a = l.avisos.find((x) => x.aviso !== 'falecimento');
    if (a) {
      return {
        situacao: 'conferir',
        motivo:
          a.aviso === 'pago'
            ? 'O texto fala de pagamento. Veja se ainda há o que receber.'
            : 'O texto fala de penhora. Veja se ela prende este crédito.',
        trecho: a.trecho,
        em: l.data,
      };
    }
    if (l.preso) {
      return {
        situacao: 'conferir',
        motivo: 'O Tribunal mandou segurar valor deste precatório. Veja por quê.',
        trecho: l.preso,
        em: l.data,
      };
    }
  }
  const outro = lidas.findLast((l) => l.outroDestino);
  if (outro) {
    return {
      situacao: 'conferir',
      motivo:
        'O texto fala de acordo, compensação ou cancelamento. Veja se ainda há o que comprar.',
      trecho: outro.outroDestino,
      em: outro.data,
    };
  }
  // Fundo no cabeçalho sem nenhuma palavra sobre venda no texto.
  const terceiro = lidas
    .flatMap((l) => l.partes)
    .find(
      (p) =>
        /^cession|^terceir|^int/.test(p.papel) &&
        !vendas.some((v) => mesmoComprador(v.comprador, p.nome)) &&
        ![...donos.credores, ...donos.advogados].some((c) => semelhanca(c, p.nome) > 0),
    );
  if (terceiro) {
    return {
      situacao: 'conferir',
      motivo: `${terceiro.nome} aparece no processo e o texto não diz por quê. Pode ter comprado.`,
    };
  }
  const passou = lidas.findLast((l) => l.sucessao);
  if (passou && !lidas.some((l) => l.avisos.some((a) => a.aviso === 'falecimento'))) {
    return {
      situacao: 'conferir',
      motivo: 'O crédito passou ou vai passar para outro nome. Veja se é herança ou venda.',
      trecho: passou.sucessao,
      em: passou.data,
    };
  }
  // Quando sai sem o texto, às vezes o Diário publica de novo, inteira, no mesmo dia.
  if (lidas.some((l) => l.vazia && !lidas.some((o) => o.data === l.data && !o.vazia))) {
    return {
      situacao: 'conferir',
      motivo: 'Uma publicação saiu sem o texto. Veja no site do Tribunal.',
    };
  }
  if (lidas.some((l) => l.deFora)) {
    return {
      situacao: 'conferir',
      motivo: 'A publicação é de uma vara e não fala do precatório. Veja no site do Tribunal.',
    };
  }
  const troca = trocaDeCredor(lidas);
  if (troca && !troca.refeita) {
    return {
      situacao: 'conferir',
      motivo: `Quem recebe mudou de ${troca.antes} para ${troca.agora} e o texto não diz por quê.`,
    };
  }
  // Rede de segurança: o credor numa frase de venda que as regras não ligaram a ele.
  for (const l of lidas) {
    const citado = l.falamDeVenda.find((p) => {
      if (CREDOR_CEDEU.test(p)) return true;
      const nomes = palavras(p);
      return donos.credores.some(
        (c) =>
          palavras(c).length > 1 &&
          palavras(c).every((x) => nomes.some((n) => n === x || quaseIgual(n, x))),
      );
    });
    if (citado) {
      return {
        situacao: 'conferir',
        motivo: 'O credor aparece numa frase sobre venda. Veja se ele também vendeu.',
        trecho: citado,
        em: l.data,
      };
    }
  }
  if (vendas.length > 0) {
    const valeu = vendas.find(vale);
    return {
      situacao: 'so_advogado',
      motivo: valeu ? null : 'O advogado vendeu a parte dele e o Tribunal não registrou.',
      ...mostra(valeu ?? vendas[0]),
    };
  }
  if (abertos.length > 0) {
    const l = abertos.at(-1)!;
    return {
      situacao: 'so_advogado',
      motivo: 'O advogado pediu o registro da venda da parte dele. Ainda sem decisão.',
      trecho: l.trecho,
      em: l.data,
    };
  }
  return { situacao: 'livre', motivo: doisNomes(donos) };
}

/** "Josepha Baptista" e "Josefa Batista", "Luiz" e "Luis": o mesmo som. */
const som = (p: string) =>
  p
    .replace(/ph/g, 'f')
    .replace(/th|ct|pt/g, 't')
    .replace(/y/g, 'i')
    .replace(/z/g, 's')
    .replace(/w/g, 'v')
    .replace(/(.)\1/g, '$1');

/** Os dois nomes podem ser da mesma pessoa? Na dúvida, sim: o aviso é para nomes bem diferentes. */
function podeSerAMesma(a: string, b: string): boolean {
  const junto = (t: string) => semAcento(t).replace(/[^a-z]/g, '');
  if (junto(a) === junto(b)) return true;
  const letras = (t: string) => [...t].sort().join('');
  const casa = (x: string, y: string) =>
    x === y ||
    quaseIgual(x, y) ||
    letras(x) === letras(y) ||
    ((x.length === 1 || y.length === 1) && x[0] === y[0]);
  const [curto, longo] = [a, b]
    .map((t) => palavras(t).map(som))
    .sort((x, y) => x.length - y.length);
  const faltam = curto.filter((x) => !longo.some((y) => casa(x, y))).length;
  // "Benedito Modelo Exemplo" e "Ciro Modelo Exemplo" são duas pessoas.
  return faltam === 0 || (faltam === 1 && curto.length > 3 && casa(curto[0], longo[0]));
}

/** O cabeçalho chama uma pessoa de credora e a decisão chama outra: dá para ligar para a errada. */
function doisNomes({ credores, noTexto }: Donos): string | null {
  // No lugar do nome às vezes sai "*" ou uma data.
  const nomes = noTexto.filter((t) => palavras(t).length > 1 && !/\d/.test(t));
  if (credores.length === 0 || nomes.length === 0) return null;
  if (credores.some((c) => nomes.some((t) => podeSerAMesma(c, t)))) return null;
  return `O Diário traz dois nomes de credor: ${credores[0]} e ${nomes.at(-1)}. Confirme quem é antes de ligar.`;
}

export function lerPublicacoes(publicacoes: PublicacaoLida[]): Leitura {
  const lidas = [...publicacoes]
    .sort((a, b) => a.dataDisponibilizacao.localeCompare(b.dataDisponibilizacao))
    .map(lerUma);
  if (lidas.length === 0) {
    return {
      situacao: 'sem_publicacao',
      motivo: null,
      credor: null,
      devedor: null,
      vendas: [],
      pctCredor: null,
      pctOutros: null,
      avisos: [],
      publicacoes: 0,
      ultimaPublicacao: null,
      trecho: null,
      trechoEm: null,
    };
  }

  const donos = acharDonos(lidas);
  // "PLENÁRIO - Fulana de Tal" no cabeçalho: o texto traz só o nome dela.
  const agora = trocaDeCredor(lidas)?.agora;
  const noCabecalho = (agora && !EH_FUNDO.test(agora) ? agora : donos.credores[0]) ?? null;
  const credor = donos.noTexto.find((t) => noCabecalho?.endsWith(` - ${t}`)) ?? noCabecalho;
  corrigir(lidas);
  const negocios = juntar(lidas.flatMap((l) => l.negocios));
  negocios.push(...doCabecalho(lidas, negocios, donos));
  const todas: Vendido[] = negocios.flatMap((n, i) => {
    const quem = quemVendeu(n, donos);
    const revenda =
      quem !== 'credor' &&
      negocios.some(
        (o, j) => j !== i && n.vendedor !== null && mesmoComprador(o.comprador, n.vendedor),
      );
    const comprador = grafiaDoComprador(nomeCompleto(n.comprador, lidas));
    return separarCompradores({ ...n, comprador, quem: revenda ? 'outro' : quem, revenda });
  });
  // Nome de outro processo no lugar do vendedor: mesma parte, mesmo comprador.
  const engano = (v: Vendido) =>
    v.quem === 'outro' &&
    !v.revenda &&
    todas.some(
      (c) =>
        c.quem === 'credor' &&
        c.percentual === v.percentual &&
        mesmoComprador(c.comprador, v.comprador),
    );
  const vendas = todas.filter((v) => !engano(v));

  const { situacao, motivo, trecho, em } = decidir(lidas, vendas, donos);
  const pctAdvogado = somar(vendas.filter((v) => vale(v) && v.quem === 'advogado')) ?? 0;
  const valem = vendas.filter((v) => vale(v) && !v.revenda);
  const pctCredor = somar(valem.filter((v) => v.quem === 'credor'));
  // O da última publicação: a primeira às vezes sai com o nome do procurador.
  const devedor = lidas.flatMap((l) => l.partes).findLast((p) => /^devedor|^requeri/.test(p.papel));
  return {
    situacao,
    motivo,
    credor,
    devedor: devedor?.nome ?? null,
    vendas: (situacao === 'conferir' ? vendas : vendas.filter(vale)).map(
      ({ data, comprador, percentual, quem, vendedor }) => ({
        data,
        comprador,
        percentual,
        quem,
        vendedor,
      }),
    ),
    // "100% do precatório, preservados os honorários" não leva a parte do advogado.
    pctCredor: pctCredor === null ? null : Math.min(pctCredor, 100 - pctAdvogado),
    pctOutros: somar(valem.filter((v) => v.quem === 'advogado' || v.quem === 'outro')),
    avisos: [...new Set(lidas.flatMap((l) => l.avisos.map((a) => a.aviso)))],
    publicacoes: lidas.length,
    ultimaPublicacao: lidas.at(-1)!.data,
    trecho: trecho ? cortar(trecho) : null,
    trechoEm: trecho && em ? em : null,
  };
}

/** 80 → "80%", 79.5 → "79,5%". */
const porcento = (n: number) => `${String(n).replace('.', ',')}%`;
const dia = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

function contarVenda({ percentual, comprador, data }: Venda): string {
  const parte = percentual === null ? 'a parte dele' : porcento(percentual);
  return `${parte} para ${comprador || 'alguém que o texto não diz'} em ${dia(data)}`;
}

/** Uma frase para o Banco: "Credor vendeu 80% para FUNDO ALFA FIDC em 12/03/2026." */
export function resumoDaVenda(l: Leitura): string {
  const contar = (quem: QuemVendeu) =>
    l.vendas
      .filter((v) => v.quem === quem)
      .map(contarVenda)
      .join(' e ');

  switch (l.situacao) {
    case 'credor_vendeu': {
      const vendas = contar('credor');
      return vendas
        ? `Credor vendeu ${vendas}.`
        : (l.motivo ?? SITUACAO_TEXTO.credor_vendeu.explica);
    }
    case 'so_advogado': {
      const vendas = contar('advogado');
      return vendas
        ? `Advogado vendeu ${vendas}. Sem sinal de venda do credor.`
        : 'O advogado pediu para registrar a venda da parte dele. Sem sinal de venda do credor.';
    }
    case 'em_analise':
      return `Pediram ao Tribunal para registrar uma venda${l.trechoEm ? ` em ${dia(l.trechoEm)}` : ''}. Ainda sem decisão.`;
    default:
      return l.motivo ?? SITUACAO_TEXTO[l.situacao].explica;
  }
}
