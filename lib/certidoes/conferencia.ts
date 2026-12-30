import { juntarNomes, rascunhoRestricao, respondida, type SituacaoCertidao } from './situacao';
import {
  CONSULTAS,
  DOCUMENTOS_DA_CONSULTA,
  NOME_CONSULTA,
  mesmoLugar,
  type ConsultaFeita,
  type Uf,
} from './tipos';

/**
 * As certidões que só uma pessoa lê. A plataforma sabe que o arquivo existe, não
 * o que está escrito nele: um Serasa com dívida passava como "em ordem". Antes
 * de mandar para a decisão da compra, quem envia diz onde apareceu dívida ou
 * processo, e a resposta vai junto no parecer fiscal.
 *
 * Entra todo arquivo que não veio com uma resposta que a plataforma leu, venha de
 * onde vier. O que já estava lá quando o órgão respondeu não entra: vale a
 * resposta, que é mais nova. Um Serasa puxado sozinho que só devolve o PDF continua precisando de
 * alguém que leia. Se um dia a resposta vier em campos, ele vira uma CONSULTA.
 *
 * Puro: a tela, o servidor e o resumo do Renato usam as mesmas regras.
 */

/** As certidões da DD Fiscal e as linhas de Documentos de cada uma. */
const CERTIDOES: readonly { chave: string; nome: string; tipos: readonly string[] }[] = [
  ...CONSULTAS.map((c) => ({
    chave: c,
    nome: NOME_CONSULTA[c],
    tipos: DOCUMENTOS_DA_CONSULTA[c],
  })),
  ...(
    [
      ['certidao_civel_tj_estadual', 'Cível do TJ'],
      ['certidao_fiscal_tj', 'Execução fiscal do TJ'],
      ['certidao_criminal_tj', 'Criminal do TJ'],
      ['serasa', 'Serasa'],
      ['diversos_certidoes', 'Documentos diversos'],
    ] as const
  ).map(([tipo, nome]) => ({ chave: tipo, nome, tipos: [tipo] })),
];

export type ParaConferir = {
  chave: string;
  nome: string;
  /** Os arquivos que a pessoa tem que abrir. */
  arquivos: string[];
  /** Quando chegou o mais novo deles. */
  chegou: string;
  /** O que a plataforma estranhou no papel. Vazio quando algum arquivo serve. */
  avisos: string[];
};

/** O que a pessoa respondeu. `comProblema` vazio = nada consta em nenhuma. */
export type Conferencia = {
  /** Os arquivos que estavam na tela: um que chegou depois não foi conferido. */
  arquivos: string[];
  comProblema: string[];
};

/** A resposta que chegou do navegador, só se tiver o formato certo. */
export function conferenciaRecebida(v: unknown): Conferencia | null {
  const { arquivos, comProblema } = (v ?? {}) as Partial<Conferencia>;
  return Array.isArray(arquivos) && Array.isArray(comProblema) ? { arquivos, comProblema } : null;
}

type Arquivo = { id: string; tipo: string; uploaded_at: string };

export function certidoesParaConferir(
  arquivos: readonly Arquivo[],
  consultas: readonly ConsultaFeita[],
  /** Onde o credor mora: a resposta de outro estado não vale por esta. */
  uf: Uf | null,
  /** O que a plataforma viu no papel de cada arquivo (sem linha = não conferiu). */
  papeis: Readonly<Record<string, { avisos: string[] }>> = {},
): ParaConferir[] {
  const dosOrgaos = new Set(consultas.flatMap((c) => c.documento_ids));
  return CERTIDOES.flatMap(({ chave, nome, tipos }) => {
    const respostas = consultas.filter(
      (c) =>
        c.consulta === chave && c.status === 'pronta' && (!uf || mesmoLugar(c.consulta, c.uf, uf)),
    );
    const daqui = arquivos.filter(
      (a) =>
        tipos.includes(a.tipo) &&
        !dosOrgaos.has(a.id) &&
        respostas.every((c) => porHora(a.uploaded_at, respondida(c)) > 0),
    );
    if (!daqui.length) return [];
    const chegou = daqui.map((a) => a.uploaded_at).sort(porHora)[daqui.length - 1];
    // O arquivo errado que ficou ao lado do certo não atrapalha.
    const avisos = tipos.flatMap((t) => {
      const ruins = daqui.filter((a) => a.tipo === t).map((a) => papeis[a.id]?.avisos ?? []);
      return ruins.every((x) => x.length > 0) ? ruins.flat() : [];
    });
    return [
      { chave, nome, arquivos: daqui.map((a) => a.id), chegou, avisos: [...new Set(avisos)] },
    ];
  });
}

const porHora = (a: string, b: string) => Date.parse(a) - Date.parse(b);
const nomes = (l: readonly ParaConferir[]) => juntarNomes(l.map((c) => c.nome));

/**
 * A resposta ainda vale: tudo o que está na lista estava na tela, e o que foi
 * marcado continua na lista. Sem isso, "nada consta" sairia para a que sobrou.
 */
export const respostaValeAinda = (lista: readonly ParaConferir[], r: Conferencia): boolean =>
  lista.every((c) => c.arquivos.every((id) => r.arquivos.includes(id))) &&
  r.comProblema.every((chave) => lista.some((c) => c.chave === chave));

/** O que está na caixa, sem as linhas em branco e sem as que a plataforma escreveu. */
function linhasDaPessoa(texto: string, situacao: readonly SituacaoCertidao[]): string[] {
  const nossas = new Set(rascunhoRestricao(situacao).split('\n'));
  return texto
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !nossas.has(l));
}

/** "Serasa: deve no banco", "- serasa - deve", "Serasa com dívida no banco". */
const contou = (linha: string, nome: string) =>
  new RegExp(`^[-•*\\s]*${nome}\\s*(?:[:–-]\\s*\\S|\\s\\S+\\s+\\S)`, 'i').test(linha);

/** "Serasa: " na caixa, sem nada escrito depois. */
function emBranco(linhas: readonly string[], nome: string): boolean {
  if (linhas.some((l) => contou(l, nome))) return false;
  return linhas.some((l, i) => {
    const depois = linhas[i + 1];
    return l === `${nome}:` && (!depois || CERTIDOES.some((c) => depois.startsWith(`${c.nome}:`)));
  });
}

/**
 * Marcou uma certidão: abre a linha dela na caixa, para a pessoa contar o que
 * apareceu ali. Desmarcou: tira a linha, se ainda estiver em branco.
 */
export function pedirExplicacao(
  texto: string,
  lista: readonly ParaConferir[],
  r: Conferencia | null,
  situacao: readonly SituacaoCertidao[],
): string {
  const ruins = lista.filter((c) => r?.comProblema.includes(c.chave));
  const sobra = CERTIDOES.filter((c) => !ruins.some((x) => x.chave === c.chave));
  const fica = texto
    .split('\n')
    .filter((l) => !sobra.some((c) => l.trim() === `${c.nome}:`))
    .join('\n');
  const jaEstao = linhasDaPessoa(fica, situacao);
  const novas = ruins
    .filter((c) => !jaEstao.some((l) => l === `${c.nome}:` || contou(l, c.nome)))
    .map((c) => `${c.nome}: `);
  if (!novas.length) return fica;
  return [fica.replace(/\n+$/, ''), ...novas].filter(Boolean).join('\n');
}

/** Por que a operação ainda não pode ir para a análise (null = pode). */
export function travaDaConferencia(
  lista: readonly ParaConferir[],
  r: Conferencia | null,
  comRestricao: boolean,
  texto: string,
  situacao: readonly SituacaoCertidao[],
): string | null {
  if (!lista.length) return null;
  if (!r) return 'Abra os arquivos e responda onde apareceu dívida ou processo.';
  if (!respostaValeAinda(lista, r)) return 'Os arquivos mudaram. Abra e responda de novo.';
  const ruins = lista.filter((c) => r.comProblema.includes(c.chave));
  const estranhas = lista.filter((c) => c.avisos.length > 0);
  if (estranhas.length && !linhasDaPessoa(texto, situacao).length)
    return `Escreva o que você conferiu em ${nomes(estranhas)}.`;
  if (!ruins.length) return null;
  if (!comRestricao)
    return `Apareceu dívida ou processo em ${nomes(ruins)}. Marque "Com restrição" e conte o que é.`;
  const linhas = linhasDaPessoa(texto, situacao);
  const faltam = linhas.length ? ruins.filter((c) => emBranco(linhas, c.nome)) : ruins;
  return faltam.length ? `Conte o que apareceu em ${nomes(faltam)}.` : null;
}

/** Começa toda frase sobre isto: é por aqui que ela é achada ou tirada do texto. */
const INICIO = 'Conferência dos arquivos:';

/** A resposta por escrito, para o parecer fiscal ("" = não havia o que conferir). */
export function linhaDaConferencia(lista: readonly ParaConferir[], r: Conferencia): string {
  if (!lista.length) return '';
  const ruins = lista.filter((c) => r.comProblema.includes(c.chave));
  const limpas = lista.filter((c) => !ruins.includes(c));
  const partes = [
    ruins.length && `apareceu dívida ou processo em ${nomes(ruins)}`,
    limpas.length && `nada consta em ${nomes(limpas)}`,
  ].filter(Boolean);
  return `${INICIO} ${partes.join('; ')}.`;
}

/**
 * Tira a conferência do texto: o que o parceiro externo lê e o que a pessoa digita.
 * O ponto de "R$ 4.300" e o de "S.A." não são o fim da frase.
 */
export const semConferencia = (texto: string): string =>
  texto
    .replace(new RegExp(`\\s*${INICIO}.*?((?<!\\b[A-ZÀ-Ú])\\.(?=\\s+[A-ZÀ-Ú]|\\s*$)|$)`, 'gm'), '')
    .trim();

/**
 * As frases do bloco Fiscal no resumo do Renato, e se alguma certidão ficou sem
 * ninguém dizer o que há nela, ou se o papel tem algo estranho (ele não pode ver
 * "em ordem").
 */
export function conferenciaNoResumo(
  lista: readonly ParaConferir[],
  parecer: { texto: string; data: string },
): { linhas: string[]; falta: boolean } {
  const feita = parecer.texto.match(new RegExp(`${INICIO}.*`))?.[0].replace(/\.$/, '') ?? null;
  const faltam = feita ? lista.filter((c) => porHora(c.chegou, parecer.data) > 0) : lista;
  const aviso = !faltam.length
    ? null
    : feita
      ? `${INICIO} chegou depois da análise fiscal e ninguém conferiu: ${nomes(faltam)}`
      : `${INICIO} ninguém disse se tem dívida ou processo em ${nomes(faltam)}`;
  const estranhas = lista.filter((c) => c.avisos.length > 0);
  return {
    linhas: [
      feita,
      aviso,
      ...estranhas.map((c) => `${c.nome}: ${c.avisos.join(' ').replace(/\.$/, '')}`),
    ].filter((l) => l !== null),
    falta: faltam.length > 0 || estranhas.length > 0,
  };
}
