import { cpfValido } from '@/lib/contato/normalizar';
import { nomeParaCredilink } from '@/lib/contato/nomes';
import { somarDias } from '@/lib/datas';
import { dataIso, semDocumento } from './interpretar';
import type { ResultadoCertidao } from './tipos';

/**
 * Lê o texto do papel (o PDF da certidão) e diz o que não bate: de quem é, de que
 * órgão, até quando vale e o que ele mesmo diz que deixou de fora. Com regras, sem
 * IA: é de graça e nada sai da plataforma.
 *
 * Por quê: a plataforma só lia os campos que o fornecedor manda. No teste de 29 e
 * 30/12/2026 três lugares mandaram "nada consta" com um papel que não olhava tudo,
 * e o papel anexado à mão ninguém conferia de quem era. As regras foram medidas em
 * 55 papéis de verdade, de 26 lugares.
 *
 * Só levanta a mão. Nunca diz que está tudo certo: quem libera é uma pessoa. Puro.
 */

export type Papel = {
  /** false = é foto ou não tem texto: ninguém conferiu nada. */
  lido: boolean;
  /** Frases para a tela, sem CPF. Vazio = nada a apontar. */
  avisos: string[];
  /** Até quando vale, se o papel diz (yyyy-mm-dd). */
  validaAte: string | null;
};

export const NAO_LIDO: Papel = { lido: false, avisos: [], validaAte: null };

/** O que a tela mostra: os avisos do papel mais o da validade, que muda com o dia. */
export function avisosNoDia(
  p: Papel,
  hojeIso: string,
  /** Dia em que a certidão precisa estar valendo: hoje, ou o do cartório. */
  diaIso: string,
): string[] {
  if (!p.validaAte || p.validaAte >= diaIso) return p.avisos;
  const dia = p.validaAte.split('-').reverse().join('/');
  return [
    ...p.avisos,
    p.validaAte < hojeIso ? `Venceu em ${dia}.` : `Vence em ${dia}, antes do cartório.`,
  ];
}

/** Um papel de verdade passa de 700 letras. Menos que isto é foto com carimbo. */
const MIN_LETRAS = 200;

/**
 * Quem emite o papel de cada linha de Documentos. Só entra o que dá para ter
 * certeza: o Serasa muda de formato e fica só com a conferência de quem é.
 */
type Regra = {
  re: RegExp;
  /** Se aparecer, é papel de outro órgão que também fala do mesmo assunto. */
  nunca?: RegExp;
  nome: string;
};
const TJ: Regra = { re: /TRIBUNAL DE JUSTICA/, nome: 'do Tribunal de Justiça' };
const TRF: Regra = {
  re: /JUSTICA FEDERAL|TRIBUNAL REGIONAL FEDERAL/,
  nome: 'da Justiça Federal',
};
const ORGAO: Readonly<Record<string, Regra>> = {
  certidao_civel_tj_estadual: TJ,
  certidao_fiscal_tj: TJ,
  certidao_criminal_tj: TJ,
  certidao_civel_federal_1_grau: TRF,
  certidao_civel_federal_2_grau: TRF,
  certidao_criminal_federal: TRF,
  certidao_trabalhista: {
    re: /JUSTICA DO TRABALHO|DEBITOS TRABALHISTAS/,
    nome: 'da Justiça do Trabalho',
  },
  // "Receita Federal" sozinho não serve: BA, AP e PB citam a Receita no rodapé.
  cnd_tributos_federais: { re: /DIVIDA ATIVA DA UNIAO/, nome: 'da Receita Federal' },
  // Alguns estados chamam a Secretaria da Fazenda de Economia, Finanças ou Receita.
  cnd_tributos_estaduais: {
    re: /FAZENDA|RECEITA ESTADUAL|TRIBUTOS ESTADUAIS/,
    nunca: /DIVIDA ATIVA DA UNIAO|TRIBUNAL DE JUSTICA/,
    nome: 'da Secretaria da Fazenda do estado',
  },
};

/** O assunto, onde o mesmo órgão emite mais de uma e é fácil trocar a linha. */
const ASSUNTO: Readonly<Record<string, Regra>> = {
  certidao_civel_tj_estadual: { re: /CIVE(L|IS)/, nome: 'processo cível' },
  certidao_fiscal_tj: { re: /FISCA(L|IS)/, nome: 'execução fiscal' },
  certidao_criminal_tj: { re: /CRIMINA(L|IS)/, nome: 'processo criminal' },
  certidao_civel_federal_1_grau: { re: /CIVE(L|IS)/, nome: 'processo cível' },
  certidao_civel_federal_2_grau: { re: /CIVE(L|IS)/, nome: 'processo cível' },
  certidao_criminal_federal: { re: /CRIMINA(L|IS)/, nome: 'processo criminal' },
};

/** As linhas de Documentos em que o papel é conferido. */
export const TIPOS_QUE_LE: ReadonlySet<string> = new Set([...Object.keys(ORGAO), 'serasa']);

/** O papel dizendo que não olhou tudo. */
const RE_LIMITE =
  /\b(NAO (SE )?(ABRANGE|COMPREENDE|INCLUI|CONTEMPLA|ALCANCA|ENGLOBA)M?|EXCETUAD[OA]S?|EXCETO|NAO SE DESTINA)\b/g;
/**
 * Frases de praxe, que não escondem nada de quem compra: saíram nos papéis de MT,
 * PB, RR e do TJ da Bahia. Frase nova não entra aqui sem alguém ler o papel.
 */
const DE_PRAXE = [
  /^NAO ALCANCA O CUMPRIMENTO DE OBRIGACOES CUJO CONTROLE AINDA NAO ESTEJA INFORMATIZADO/,
  /^NAO COMPREENDE DEBITOS CUJA EXIGIBILIDADE ESTEJA SUSPENSA/,
  /^NAO ABRANGE DEBITOS AINDA NAO PROCESSADOS/,
  /^EXCETO (INVENTARIO|FALENCIA)/,
];
const MAX_FRASE = 110;

const RE_NEGATIVA =
  /NADA CONSTA|NAO CONSTA|NAO FORAM? (IDENTIFICAD|ENCONTRAD|LOCALIZAD)|NAO (EXISTE|HA|POSSUI) (DEBITO|DIVIDA|PENDENCIA|PROCESSO|ANOTACO|REGISTRO)|INEXIST|SITUACAO REGULAR|(CERTIDAO|CRIMINAL|CIVEL) NEGATIVA/;
const RE_POSITIVA = /\bCERTIDAO( [A-Z]+){0,4} POSITIVA\b/;

const DATA = /(\d{2}\/\d{2}\/\d{4})/.source;
const MESES =
  'JANEIRO|FEVEREIRO|MARCO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO';
const RE_VALE_ATE = new RegExp(`\\bVALID(?:A|O|ADE)\\b([^.]{0,40}?)${DATA}`, 'g');
const RE_VALE_DIAS = /\bVALID(?:A|O|ADE)\b[^.]{0,30}?\b(\d{2,3}) ?(?:\([A-Z ]+\) ?)?DIAS/;
/** "Válida por 30 dias a partir de 29/12": essa data é a do começo. */
const RE_DO_COMECO = /PARTIR|CONTA(R|D)|EMI(SS|T)|EXPEDI/;
const RE_EMITIDA = new RegExp(`\\b(?:EMI(?:TID[AO]|SSAO)|EXPED(?:ID[AO]|ICAO))\\b\\D{0,40}${DATA}`);
/** "Maceió, 30 de dezembro de 2026". A data de uma lei vem com "de" antes do dia. */
const RE_POR_EXTENSO = new RegExp(`, (\\d{1,2})[º°O]? DE (${MESES}) DE (\\d{4})`);

/**
 * O mesmo texto em duas formas do mesmo tamanho: a de ler e a de procurar (sem
 * acento, maiúscula). Achou numa, corta na outra.
 */
function preparar(texto: string): { visivel: string; plano: string } {
  const visivel = texto.normalize('NFC').replace(/\s+/g, ' ').trim();
  const plano = visivel
    .split('')
    .map((c) => c.normalize('NFD').charAt(0).toUpperCase().charAt(0))
    .join('');
  return { visivel, plano };
}

export function conferirPapel(p: {
  texto: string;
  /** A linha de Documentos em que ele está. */
  tipo: string;
  cpf: string | null;
  nome: string;
  /** Já se sabe o que este lugar deixa de fora (`FALTA_OUTRA`): não repete. */
  faltaConhecida?: boolean;
}): Papel {
  const { visivel, plano } = preparar(p.texto);
  if (plano.length < MIN_LETRAS) return NAO_LIDO;

  const avisos: (string | null)[] = [deQuem(plano, p.cpf, p.nome)];
  const orgao = ORGAO[p.tipo];
  if (orgao) {
    const assunto = ASSUNTO[p.tipo];
    avisos.push(
      p.faltaConhecida
        ? null
        : !orgao.re.test(plano) || orgao.nunca?.test(plano)
          ? `Este papel não parece ser ${orgao.nome}.`
          : assunto && !assunto.re.test(plano)
            ? `Este papel não fala de ${assunto.nome}.`
            : null,
      ...(p.faltaConhecida ? [] : oQueFicouDeFora(visivel, plano)),
      RE_POSITIVA.test(plano) || !RE_NEGATIVA.test(plano)
        ? 'O papel não diz “nada consta”. Abra e leia.'
        : null,
    );
  }
  return {
    lido: true,
    avisos: avisos.filter((a) => a !== null),
    validaAte: orgao ? valeAte(plano) : null,
  };
}

/**
 * Junta o papel com o que o fornecedor respondeu. O papel só piora a resposta: a
 * limpa vira "conferir", com o motivo. A pendência já basta e fica como está.
 */
export function juntarPapel<
  T extends { resultado: ResultadoCertidao; resumo: string; validaAte: string | null },
>(leitura: T, papel: Papel): T {
  if (!papel.lido || leitura.resultado === 'pendencia') return leitura;
  const datas = [leitura.validaAte, papel.validaAte].filter((d) => d !== null).sort();
  const avisos = [...papel.avisos];
  if (datas.length === 2 && datas[0] !== datas[1])
    avisos.push('O papel e a resposta do órgão trazem validades diferentes.');
  if (!avisos.length) return leitura;
  return {
    ...leitura,
    resultado: 'conferir',
    resumo: [leitura.resumo, ...avisos].join(' '),
    validaAte: datas[0] ?? null,
  };
}

/** null = é do credor. */
function deQuem(plano: string, cpfCru: string | null, nome: string): string | null {
  const cpf = (cpfCru ?? '').replace(/\D/g, '');
  // Os números podem vir com ponto, traço ou espaço no meio.
  if (
    cpf.length === 11 &&
    new RegExp(`(?<!\\d)${cpf.split('').join('[ .-]{0,3}')}(?!\\d)`).test(plano)
  )
    return null;
  const doCredor = nomeParaCredilink(nome);
  const temNome = doCredor.length > 0 && plano.replace(/[^A-Z]+/g, ' ').includes(doCredor);
  const outro = [...plano.matchAll(/(?<!\d)\d{3}\.\d{3}\.\d{3} ?- ?\d{2}(?!\d)/g)].some((m) =>
    cpfValido(m[0].replace(/\D/g, '')),
  );
  // Sem o CPF do credor no cadastro não dá para dizer que o do papel é outro.
  if (outro && cpf.length === 11)
    return temNome
      ? 'O nome é o do credor, mas o CPF do papel é outro.'
      : 'Este papel é de outra pessoa: o CPF não é o do credor.';
  return temNome ? null : 'O papel não mostra o CPF nem o nome do credor.';
}

function oQueFicouDeFora(visivel: string, plano: string): string[] {
  const frases: string[] = [];
  for (const m of plano.matchAll(RE_LIMITE)) {
    const resto = plano.slice(m.index);
    if (DE_PRAXE.some((re) => re.test(resto))) continue;
    const fim = resto.search(/;|\.(?=\s|$)/);
    const longa = fim < 0 || fim > MAX_FRASE;
    const corte = longa ? resto.lastIndexOf(' ', MAX_FRASE) : fim;
    const frase = semDocumento(visivel.slice(m.index, m.index + corte)).trim();
    frases.push(`O papel avisa: “${frase}${longa ? '…' : ''}”.`);
  }
  // Mais de duas é o mesmo recado repetido: a pessoa vai abrir o papel.
  return [...new Set(frases)].slice(0, 2);
}

function valeAte(plano: string): string | null {
  for (const m of plano.matchAll(RE_VALE_ATE)) {
    if (RE_DO_COMECO.test(m[1])) continue;
    const dia = dataIso(m[2]);
    if (dia) return dia;
  }
  const dias = Number(RE_VALE_DIAS.exec(plano)?.[1]);
  if (!dias) return null;
  const emitida = dataIso(RE_EMITIDA.exec(plano)?.[1]) ?? porExtenso(plano);
  return emitida && somarDias(emitida, dias);
}

function porExtenso(plano: string): string | null {
  const m = RE_POR_EXTENSO.exec(plano);
  if (!m) return null;
  const mes = MESES.split('|').indexOf(m[2]) + 1;
  return dataIso(`${m[1].padStart(2, '0')}/${String(mes).padStart(2, '0')}/${m[3]}`);
}
