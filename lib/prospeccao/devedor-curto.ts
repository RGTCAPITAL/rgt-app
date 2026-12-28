/**
 * Nome curto do devedor pra linha do Banco de processos (redesign de
 * 16/12/2026). No banco o devedor vem como o Diário escreve: em maiúsculas,
 * sem acento e às vezes com lixo da extração no fim ("ESTADO DE BAHIA VARA").
 * Na tabela cabe uma linha só, então: sigla quando todo mundo conhece pela
 * sigla (INSS, Correios), nome do estado/município bem escrito, e no resto
 * o nome em caixa normal.
 */

/** Tira acento e padroniza espaços/caixa, só pra comparar. */
function chave(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}

const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'na', 'no']);

/** "MARIA DA SILVA" → "Maria da Silva". Sigla curta entre parênteses fica. */
export function caixaTitulo(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((p, i) => {
      if (i > 0 && MINUSCULAS.has(p)) return p;
      // "Fundo Alfa III": número romano fica em maiúscula.
      if (i > 0 && /^(ii|iii|iv|vi|vii|viii|ix)$/.test(p)) return p.toUpperCase();
      return p.replace(/(^|[-('/])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
    })
    .join(' ');
}

/** UF por nome sem acento → como escrever (com a preposição certa). */
const ESTADOS: [string, string][] = [
  ['RIO GRANDE DO NORTE', 'Estado do Rio Grande do Norte'],
  ['RIO GRANDE DO SUL', 'Estado do Rio Grande do Sul'],
  ['MATO GROSSO DO SUL', 'Estado de Mato Grosso do Sul'],
  ['MATO GROSSO', 'Estado de Mato Grosso'],
  ['RIO DE JANEIRO', 'Estado do Rio de Janeiro'],
  ['ESPIRITO SANTO', 'Estado do Espírito Santo'],
  ['SANTA CATARINA', 'Estado de Santa Catarina'],
  ['MINAS GERAIS', 'Estado de Minas Gerais'],
  ['SAO PAULO', 'Estado de São Paulo'],
  ['ALAGOAS', 'Estado de Alagoas'],
  ['PERNAMBUCO', 'Estado de Pernambuco'],
  ['BAHIA', 'Estado da Bahia'],
  ['SERGIPE', 'Estado de Sergipe'],
  ['PARAIBA', 'Estado da Paraíba'],
  ['CEARA', 'Estado do Ceará'],
  ['PIAUI', 'Estado do Piauí'],
  ['MARANHAO', 'Estado do Maranhão'],
  ['PARANA', 'Estado do Paraná'],
  ['PARA', 'Estado do Pará'],
  ['AMAZONAS', 'Estado do Amazonas'],
  ['AMAPA', 'Estado do Amapá'],
  ['RONDONIA', 'Estado de Rondônia'],
  ['RORAIMA', 'Estado de Roraima'],
  ['ACRE', 'Estado do Acre'],
  ['TOCANTINS', 'Estado do Tocantins'],
  ['GOIAS', 'Estado de Goiás'],
  ['DISTRITO FEDERAL', 'Distrito Federal'],
];

/** Municípios da praça da RGT que aparecem sem acento no Diário. */
const MUNICIPIOS: Record<string, string> = {
  MACEIO: 'Maceió',
  RECIFE: 'Recife',
  ARAPIRACA: 'Arapiraca',
  'JABOATAO DOS GUARARAPES': 'Jaboatão dos Guararapes',
  OLINDA: 'Olinda',
  CARUARU: 'Caruaru',
  PETROLINA: 'Petrolina',
  'SAO PAULO': 'São Paulo',
  'JOAO PESSOA': 'João Pessoa',
  'SAO MIGUEL DOS CAMPOS': 'São Miguel dos Campos',
  'PALMEIRA DOS INDIOS': 'Palmeira dos Índios',
  'UNIAO DOS PALMARES': 'União dos Palmares',
  PENEDO: 'Penedo',
};

/** Sigla conhecida no começo ("IPESP - INSTITUTO…") ou no fim ("… - INSS"). */
const RE_SIGLA_INICIO = /^([A-Z][A-Z0-9]{1,7}(?:-[A-Z]{2})?) - /;
const RE_SIGLA_FIM = / - ([A-Z]{2,8})$/;

export function devedorCurto(nome: string | null | undefined): string {
  const original = nome?.replace(/\s+/g, ' ').trim() ?? '';
  if (!original) return '';
  const k = chave(original);

  if (/\bINSS\b/.test(k) || k.startsWith('INSTITUTO NACIONAL DO SEGURO SOCIAL')) return 'INSS';
  if (/CORREIOS/.test(k) || /\bECT\b/.test(k)) return 'Correios (ECT)';
  if (/^UNIAO\b/.test(k) || k.startsWith('ADVOCACIA GERAL DA UNIAO') || k === 'FAZENDA NACIONAL')
    return 'União Federal';

  // "ESTADO DE X", "FAZENDA (PUBLICA) DO ESTADO DE X": o que vier depois do
  // nome do estado é lixo da extração (VARA, COMARCA, DECISAO…) e sai.
  const estado = k.match(/^(?:FAZENDA (?:PUBLICA )?(?:DO |DA )?)?ESTADO (?:DE |DO |DA )?(.+)$/);
  if (estado) {
    const resto = estado[1];
    const achado = ESTADOS.find(([uf]) => resto === uf || resto.startsWith(uf + ' '));
    if (achado) return achado[1];
  }

  const municipio = k.match(
    /^(?:MUNICIPIO|PREFEITURA MUNICIPAL|PREFEITURA) (?:DE |DO |DA |DOS )?(.+)$/,
  );
  if (municipio) {
    const cidade = municipio[1];
    return 'Município de ' + (MUNICIPIOS[cidade] ?? caixaTitulo(cidade));
  }

  const inicio = k.match(RE_SIGLA_INICIO);
  if (inicio) return inicio[1];
  const fim = k.match(RE_SIGLA_FIM);
  if (fim) return fim[1];

  return caixaTitulo(original);
}
