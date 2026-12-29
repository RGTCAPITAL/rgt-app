import type { DadosCedente } from '@/app/(dashboard)/operacoes/[id]/documentos/actions';
import { ehUf } from '@/lib/certidoes/tipos';
import { nomeParaCredilink } from '@/lib/contato/nomes';
import { cpfDe, cpfValido, idadeEm, normalizarData } from '@/lib/contato/normalizar';
import { fmtDataBR } from '@/lib/formatters';
import { maskCPF } from '@/lib/masks';
import type { LeituraIA, Linha, TipoAnotacao, TipoVisto } from './schema';

/**
 * Do que a IA leu ao que a tela propõe. Puro, e é aqui que mora a regra: de quem
 * é cada papel, o que preenche, o que leva "Confira", o que vira pergunta ou
 * aviso. Não grava nada. Na dúvida o campo fica vazio, porque dado de outra
 * pessoa no cadastro é pior que campo por preencher.
 */

const CAMPOS_PESSOA = [
  'rg',
  'rg_orgao',
  'data_nascimento',
  'naturalidade',
  'naturalidade_uf',
  'nome_pai',
  'nome_mae',
] as const satisfies readonly (keyof DadosCedente)[];
const CAMPOS_ENDERECO = [
  'cep',
  'logradouro',
  'numero',
  'complemento',
  'bairro',
  'cidade',
  'uf',
] as const satisfies readonly (keyof DadosCedente)[];
const CAMPOS_CONTA = [
  'banco',
  'agencia',
  'conta',
  'tipo_conta',
  'pix_tipo',
  'pix_chave',
] as const satisfies readonly (keyof DadosCedente)[];

type CampoPessoa = (typeof CAMPOS_PESSOA)[number];
type CampoEndereco = (typeof CAMPOS_ENDERECO)[number];
type CampoConta = (typeof CAMPOS_CONTA)[number];
/** Tudo o que esta função pode preencher. Nome e CPF não estão aqui de propósito. */
export type Campo = CampoPessoa | CampoEndereco | CampoConta | 'estado_civil';
export type Campos = Partial<Record<Campo, string>>;

/** As partes do formulário que dizem de onde vieram os dados. */
export type Parte = 'identificacao' | 'filiacao' | 'estado_civil' | 'endereco';

export type Leitura = {
  documentoId: string;
  linha: Linha;
  /** Veio de PDF que é figura (preparar-arquivo.ts). */
  escaneado: boolean;
  resultado: LeituraIA;
};

export type Entrada = {
  /** Na ordem de envio: do mais antigo para o mais novo. */
  leituras: readonly Leitura[];
  operacao: { nome: string; cpf: string | null };
  /** O que está no banco agora. */
  gravado: Campos;
  /** O que estava no banco quando a tela abriu: o que a pessoa apagou de lá para cá não volta. */
  aoAbrir?: Campos;
  /** O que está na tela agora. */
  formulario: Campos;
  /** AAAA-MM-DD, vem do servidor. */
  hoje: string;
};

export type Origem = { documentoId: string; texto: string };

export type Sugestao = {
  /** Embaixo de que campo aparece. O endereço é trocado inteiro. */
  onde: Campo | 'endereco';
  texto: string;
  /** Tudo o que o "Usar este" troca. */
  campos: Campos;
  /** Destes, os que levam "Confira": no quadro e, depois do clique, no campo. */
  confira: Campo[];
  origem: Origem;
};

export type ContaOferecida = {
  texto: string;
  /** Os seis dados entram juntos, só com o clique. */
  campos: Record<CampoConta, string>;
  /** Como na sugestão. */
  confira: Campo[];
  origem: Origem;
};

type EstadoCivil = 'solteiro' | 'casado' | 'divorciado' | 'viuvo' | 'uniao_estavel';

export type Pergunta = {
  texto: string;
  /** A última é sempre "Ainda não sei", com valor vazio: deixa o campo como está. */
  opcoes: { valor: EstadoCivil | ''; rotulo: string }[];
  /** A resposta que o papel indica. null = o papel não resolve. */
  sugerido: EstadoCivil | null;
  origem: Origem;
};

/** Na ordem em que aparecem na tela. */
const TIPOS_AVISO = [
  'outra_pessoa',
  'endereco_de_outra_pessoa',
  'conta_de_outra_pessoa',
  'sem_nome',
  'nao_leu',
] as const;

export type Aviso = {
  tipo: (typeof TIPOS_AVISO)[number];
  documentoId: string;
  texto: string;
  /** Só no endereço: o que o "Sim, usar o endereço" preenche. Nunca troca o que já está na tela. */
  campos?: Campos;
  /** Como na sugestão. */
  confira?: Campo[];
  /** Junto de `campos`: a nota de onde veio, depois do "Sim". */
  origem?: Origem;
};

export type Proposta = {
  campos: Campos;
  origens: Partial<Record<Parte, Origem[]>>;
  confira: Campo[];
  /** Pai e mãe vieram sem rótulo: a tela mostra "Trocar pai e mãe". */
  paisSemRotulo: boolean;
  sugestoes: Sugestao[];
  contas: ContaOferecida[];
  pergunta: Pergunta | null;
  avisos: Aviso[];
};

const credorDe = ({ nome, cpf }: Entrada['operacao']): Credor => ({
  nome,
  cpf: cpfValido(cpfDe(cpf) ?? '') ? cpfDe(cpf)! : '',
});

/** Os papéis que são do credor: pelo CPF, pelo nome ou, no verso, pela frente na mesma linha. */
export function papeisDoCredor(
  leituras: readonly Leitura[],
  operacao: Entrada['operacao'],
): Leitura[] {
  const credor = credorDe(operacao);
  const papeis = leituras.map((l, ordem) => identificar(l, ordem, credor));
  aceitarVersos(papeis);
  return papeis.filter((p) => p.resultado.legivel && (p.dono === 'credor' || p.versoAceito));
}

export function juntar(e: Entrada): Proposta {
  const credor = credorDe(e.operacao);
  const mesa: Mesa = {
    credor,
    hoje: e.hoje,
    papeis: e.leituras.map((l, ordem) => identificar(l, ordem, credor)),
    valores: {},
    proposta: {
      campos: {},
      origens: {},
      confira: [],
      paisSemRotulo: false,
      sugestoes: [],
      contas: [],
      pergunta: null,
      avisos: [],
    },
  };
  aceitarVersos(mesa.papeis);
  juntarComBanco(mesa, e);
  juntarPessoa(mesa);
  juntarEstadoCivil(mesa);
  juntarEndereco(mesa);
  juntarContas(mesa);
  avisar(mesa);

  const { proposta } = mesa;
  proposta.avisos = proposta.avisos
    // Frente e verso do mesmo papel dizem a mesma coisa.
    .filter((a, i, todos) => todos.findIndex((b) => b.texto === a.texto) === i)
    .sort((a, b) => TIPOS_AVISO.indexOf(a.tipo) - TIPOS_AVISO.indexOf(b.tipo));
  return proposta;
}

// ---------------------------------------------------------------------------
// Texto e número
// ---------------------------------------------------------------------------

const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const soLetraENumero = (s: string) => semAcento(s).replace(/[^a-z0-9]/g, '');

/** O valor como está no papel. Vazio se a IA marcou que não leu ou se o papel esconde ou diz que não tem. */
function limpo(v: string): string {
  const ruim =
    /[?*#•●[\]…]|__|\.{3}|\b(ilegivel|ignorad[oa]|nao (consta|informad[oa]|declarad[oa]))\b/;
  return ruim.test(semAcento(v)) ? '' : v.trim().replace(/\s+/g, ' ');
}

/** RG, agência, conta e chave o banco também esconde com X. Um X sozinho é dígito. */
const numeroLimpo = (v: string) => (/(?<![a-z])x{2,}(?![a-z])/i.test(v) ? '' : limpo(v));

/** O dígito depois do número: "-6", " - 6", "/6", "-X". */
const DIGITO = /\s*[-–/]\s*[\dx](?![a-z0-9ªº])/g;
const ESCONDIDO = '[*•●x]{2}';

/**
 * O número está inteiro no trecho que a própria IA citou? Número cortado não
 * serve: "12345" não vale quando o papel diz "12345-6", "12345-X" ou "9.12345".
 */
function noTrecho(valor: string, trecho: string): boolean {
  const c = [...soLetraENumero(valor)];
  if (c.length === 0) return false;
  // Só o ponto de milhar une: "56.789-0" é um número, e o "0055.013.00056789-0" da Caixa são três.
  const papel = semAcento(trecho).replace(/(?<![\d.])\d{1,3}(?:\.\d{3})+(?![\d.]*\d)/g, (n) =>
    n.replaceAll('.', ''),
  );
  return new RegExp(
    `(?<!\\d|${ESCONDIDO}[.-]?)${c.join('[^a-z0-9]*')}(?!\\d|[.-]?${ESCONDIDO}|${DIGITO.source})`,
  ).test(papel);
}

const palavras = (s: string) => (semAcento(s).match(/[a-z0-9]+/g) ?? []).join(' ');
/** O trecho traz este texto, palavra por palavra? Não liga para acento nem pontuação. */
const citado = (valor: string, trecho: string) =>
  ` ${palavras(trecho)} `.includes(` ${palavras(valor)} `);

/** As datas em números do trecho, em AAAA-MM-DD. */
const datasDo = (trecho: string): Set<string> =>
  new Set(
    [...trecho.matchAll(/(?<!\d)(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})(?!\d)/g)].map(
      ([, dia, mes, ano]) => `${ano}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`,
    ),
  );

const ABREVIADO: Record<string, string> = {
  r: 'rua',
  av: 'avenida',
  tv: 'travessa',
  trav: 'travessa',
  pc: 'praca',
  pca: 'praca',
  al: 'alameda',
  rod: 'rodovia',
  est: 'estrada',
};

/** O mesmo dado escrito de outro jeito: acento, ponto, "R." no lugar de "Rua", zero à esquerda. */
function igual(campo: Campo, a: string, b: string): boolean {
  const chave = (v: string) => {
    if (campo === 'logradouro')
      return soLetraENumero(semAcento(v).replace(/^[a-z]+/, (p) => ABREVIADO[p] ?? p));
    const c = soLetraENumero(v);
    return ['rg', 'numero', 'agencia', 'conta'].includes(campo) ? c.replace(/^0+(?=.)/, '') : c;
  };
  return chave(a) === chave(b);
}

/** O que falta no bloco e `novo` tem. null = os dois discordam em algum campo. */
function completar<K extends Campo>(bloco: readonly K[], atual: Campos, novo: Campos) {
  if (bloco.some((k) => atual[k] && novo[k] && !igual(k, atual[k], novo[k]))) return null;
  return bloco.filter((k) => !atual[k] && novo[k]);
}

// ---------------------------------------------------------------------------
// De quem é o papel
// ---------------------------------------------------------------------------

type Credor = { nome: string; cpf: string };
type Dono = 'credor' | 'outro_cpf' | 'outro_nome' | 'cpf_com_outro_nome' | 'sem_nome';

type Papel = Leitura & {
  ordem: number;
  /** "a CNH", "o comprovante do banco": com o artigo, para montar as frases. */
  nome: string;
  /** De quem é o documento ou a certidão. Endereço e conta têm titular próprio. */
  dono: Dono;
  /** De quem os dados podem ser usados: o credor ou, no verso sem nome, o titular. */
  ids: string[];
  nomes: string[];
  /** Não tem nome, mas o outro lado é do credor. */
  versoAceito: boolean;
};

/** CPF com 11 algarismos que fecham a conta, ou com "?" onde o papel esconde. Vazio = não lido. */
function cpfImpresso(v: string, trecho: string): string {
  const c = v.replace(/[\s./-]/g, '').replace(/\D/g, '?');
  if (c.includes('?')) return /\d/.test(c) ? c : '';
  return c.length === 11 && cpfValido(c) && noTrecho(c, trecho) ? c : '';
}

/** Os números visíveis batem? */
function cpfBate(impresso: string, cpf: string): boolean {
  if (impresso.length === cpf.length)
    return [...impresso].every((c, i) => c === '?' || c === cpf[i]);
  // Nem todo papel usa um asterisco por algarismo: confere os pedaços, na ordem.
  return new RegExp(`^${impresso.replace(/\?+/g, '\\d*')}$`).test(cpf);
}

/** Os CPFs inteiros que a IA devolveu ou citou, mesmo quando um não combina com o outro. */
const cpfsInteiros = (cpf: string, trecho: string): string[] =>
  [cpf, ...(trecho.match(/(?<!\d)\d{3}\.?\d{3}\.?\d{3}[-/]?\d{2}(?!\d)/g) ?? [])]
    .map((c) => c.replace(/\D/g, ''))
    .filter(cpfValido);

const nomeInteiro = (n: string) => nomeParaCredilink(n).replace(/ /g, '');
const mesmoNomeInteiro = (a: string, b: string) => nomeInteiro(a) === nomeInteiro(b);

const PARTICULAS = ['DE', 'DA', 'DO', 'DAS', 'DOS', 'E'];
const pedacos = (n: string) =>
  nomeParaCredilink(n)
    .split(' ')
    .filter((p) => p && !PARTICULAS.includes(p));

const SUFIXOS = ['JUNIOR', 'FILHO', 'NETO', 'SOBRINHO'];
/** "Júnior" não é sobrenome: é o que separa o filho do pai. */
function separarSufixo(nome: string) {
  const nomes = pedacos(nome).map((p) => (p === 'JR' ? 'JUNIOR' : p));
  const sufixo = nomes.length > 2 && SUFIXOS.includes(nomes.at(-1)!) ? nomes.pop()! : '';
  return { nomes, sufixo };
}

/** O banco abrevia o meio do nome: bastam o primeiro e o último, porque a pessoa vê antes de usar. */
function mesmasPontas(a: string, b: string): boolean {
  const [x, y] = [separarSufixo(a), separarSufixo(b)];
  if (x.sufixo !== y.sufixo || x.nomes.length < 2 || y.nomes.length < 2) return false;
  const [m, n] = [x.nomes.at(-1)!, y.nomes.at(-1)!];
  // Antes do "Júnior", o sobrenome fica no meio e também vem abreviado: "JOAO A JUNIOR".
  const inicial = x.sufixo !== '' && (m.length === 1 || n.length === 1) && m[0] === n[0];
  return x.nomes[0] === y.nomes[0] && (m === n || inicial);
}

/**
 * O nome impresso tem um nome do meio que o credor não tem? Maria José e Maria
 * Aparecida, do mesmo sobrenome, são duas pessoas. A inicial vale pelo nome.
 */
function meioDeOutro(impresso: string, credor: string): boolean {
  const meio = (n: string) => separarSufixo(n).nomes.slice(1, -1);
  const dele = meio(credor);
  return meio(impresso).some(
    (p) => !dele.some((c) => c === p || ((c.length === 1 || p.length === 1) && c[0] === p[0])),
  );
}

function compararDono(
  p: { nomes: string[]; cpf: string; trecho: string },
  credor: Credor,
  mesmoNome = mesmoNomeInteiro,
): Dono {
  const nomes = p.nomes.filter((n) => nomeInteiro(n));
  const cpf = cpfImpresso(p.cpf, p.trecho);
  if (credor.cpf && cpf) {
    if (!cpfBate(cpf, credor.cpf)) return 'outro_cpf';
    if (!cpf.includes('?')) {
      // Sobrenome muda com o casamento. Primeiro nome, não.
      const primeiro = pedacos(credor.nome)[0];
      return nomes.length === 0 || nomes.some((n) => pedacos(n)[0] === primeiro)
        ? 'credor'
        : 'cpf_com_outro_nome';
    }
  }
  // Fora do trecho, um CPF não prova que é o credor, mas basta para ver que é de outra pessoa.
  if (credor.cpf && cpfsInteiros(p.cpf, p.trecho).some((c) => c !== credor.cpf)) return 'outro_cpf';
  if (nomes.length === 0) return 'sem_nome';
  return nomes.some((n) => mesmoNome(n, credor.nome)) ? 'credor' : 'outro_nome';
}

const NOME_DO_PAPEL: Record<Exclude<TipoVisto, 'outro'>, string> = {
  rg: 'o RG',
  cnh: 'a CNH',
  carteira_nova: 'a carteira de identidade',
  carteira_oab: 'a carteira da OAB',
  certidao_nascimento: 'a certidão de nascimento',
  certidao_casamento: 'a certidão de casamento',
  conta_luz: 'a conta de luz',
  conta_agua: 'a conta de água',
  conta_telefone: 'a conta de telefone',
  comprovante_residencia: 'o comprovante de residência',
  comprovante_bancario: 'o comprovante do banco',
};
const NOME_DA_LINHA: Record<Linha, string> = {
  rg: 'o documento de identificação',
  certidao_nascimento: 'a certidão',
  certidao_casamento: 'a certidão',
  comprovante_residencia: 'o comprovante de residência',
  comprovante_bancario: 'o comprovante do banco',
};

const noComeco = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const dele = (nome: string) => (nome.startsWith('a ') ? 'dela' : 'dele');

const IDENTIDADES: readonly TipoVisto[] = ['rg', 'cnh', 'carteira_nova', 'carteira_oab'];
const CERTIDOES: readonly TipoVisto[] = ['certidao_nascimento', 'certidao_casamento'];
const RESIDENCIA: readonly TipoVisto[] = [
  'conta_luz',
  'conta_agua',
  'conta_telefone',
  'comprovante_residencia',
];

const ehCertidao = (p: Papel) => CERTIDOES.includes(p.resultado.tipo);
const ehPessoal = (p: Papel) => ehCertidao(p) || IDENTIDADES.includes(p.resultado.tipo);
/** Extrato serve de comprovante de residência quando é nessa linha que ele está. */
const temEndereco = (p: Papel) =>
  p.resultado.legivel &&
  !ehPessoal(p) &&
  (p.linha === 'comprovante_residencia' || RESIDENCIA.includes(p.resultado.tipo));
const temConta = (p: Papel) =>
  p.resultado.legivel &&
  !ehPessoal(p) &&
  (p.linha === 'comprovante_bancario' || p.resultado.tipo === 'comprovante_bancario');

/** As duas certidões ficam na mesma linha da tela. */
const linhaDaTela = (p: Papel) => (p.linha.startsWith('certidao') ? 'certidao' : p.linha);

function identificar(l: Leitura, ordem: number, credor: Credor): Papel {
  const { tipo, pessoas, itens } = l.resultado;
  const titulares = pessoas.filter((p) => p.papel !== 'outro');
  // Só "outro" na lista ainda é papel com nome: não pode passar por verso sem nome.
  const donos = (titulares.length > 0 ? titulares : pessoas).map((p) => {
    // Na carteira nova, a linha do RG também é linha de CPF.
    const doRg = itens.filter(
      (i) => tipo === 'carteira_nova' && i.campo === 'rg' && i.pessoa === p.id,
    );
    const trecho = [p.trecho, ...doRg.map((i) => i.trecho)].join(' ');
    return { ...p, dono: compararDono({ ...p, trecho }, credor) };
  });
  const tem = (d: Dono) => donos.some((p) => p.dono === d);
  const dono: Dono = tem('cpf_com_outro_nome')
    ? 'cpf_com_outro_nome'
    : tem('credor')
      ? 'credor'
      : tem('outro_nome')
        ? 'outro_nome'
        : tem('outro_cpf')
          ? 'outro_cpf'
          : 'sem_nome';
  const alheios = pessoas.filter((p) => p.papel === 'outro').map((p) => p.id);
  // Duas pessoas com o mesmo número: não dá para saber de qual delas é cada dado.
  const idRepetido = new Set(pessoas.map((p) => p.id)).size < pessoas.length;
  return {
    ...l,
    ordem,
    nome: tipo === 'outro' ? NOME_DA_LINHA[l.linha] : NOME_DO_PAPEL[tipo],
    dono,
    ids: idRepetido
      ? []
      : dono === 'sem_nome'
        ? itens.map((i) => i.pessoa).filter((id) => !alheios.includes(id))
        : donos.filter((p) => p.dono === 'credor').map((p) => p.id),
    nomes: donos.map((p) => p.nomes[0]?.trim() ?? '').filter(Boolean),
    versoAceito: false,
  };
}

/**
 * Verso sem nome só vale com a frente do credor na mesma linha. Havendo ali
 * papel de outra pessoa, não dá para saber de quem é o verso.
 */
function aceitarVersos(papeis: Papel[]): void {
  for (const p of papeis) {
    if (p.dono !== 'sem_nome' || !ehPessoal(p) || !p.resultado.legivel) continue;
    const vizinhos = papeis.filter(
      (v) => v !== p && ehPessoal(v) && v.resultado.legivel && linhaDaTela(v) === linhaDaTela(p),
    );
    p.versoAceito =
      vizinhos.some((v) => v.dono === 'credor') &&
      vizinhos.every((v) => v.dono === 'credor' || v.dono === 'sem_nome');
  }
}

/**
 * "a IA leu na CNH", "a IA leu na certidão de casamento de 2009". Com o nome inteiro:
 * só "certidão" confunde com as que a plataforma puxa sozinha (Mateo, 29/12/2026).
 */
function origemDe(p: Papel): Origem {
  const ano = p.resultado.ano_emissao;
  const de = ehCertidao(p) && /^\d{4}$/.test(ano) ? ` de ${ano}` : '';
  return { documentoId: p.documentoId, texto: `a IA leu n${p.nome}${de}` };
}

// ---------------------------------------------------------------------------
// O que vai para a tela
// ---------------------------------------------------------------------------

type Mesa = {
  credor: Credor;
  hoje: string;
  papeis: Papel[];
  /** O formulário como fica com a proposta. */
  valores: Campos;
  proposta: Proposta;
};

/** Estes só valem junto do outro: órgão de um RG não serve para o número de outro. */
const PRESO_A: Partial<Record<Campo, CampoPessoa>> = {
  rg_orgao: 'rg',
  naturalidade_uf: 'naturalidade',
};

function parteDe(campo: Campo): Parte {
  if (campo === 'estado_civil') return 'estado_civil';
  if (campo === 'nome_pai' || campo === 'nome_mae') return 'filiacao';
  return (CAMPOS_PESSOA as readonly Campo[]).includes(campo) ? 'identificacao' : 'endereco';
}

function preencher(mesa: Mesa, campo: Campo, valor: string, papel: Papel, confira: boolean): void {
  const { campos, origens, confira: duvidas } = mesa.proposta;
  campos[campo] = valor;
  mesa.valores[campo] = valor;
  if (confira) duvidas.push(campo);
  const parte = (origens[parteDe(campo)] ??= []);
  if (!parte.some((o) => o.documentoId === papel.documentoId)) parte.push(origemDe(papel));
}

/**
 * Campo vazio na tela que outra pessoa gravou no meio: entra o valor dela, e não o
 * da IA. Se o banco continua como a tela abriu, está vazio porque a pessoa apagou.
 */
function juntarComBanco({ valores, proposta }: Mesa, e: Entrada): void {
  const { formulario, gravado, aoAbrir = {} } = e;
  const banco: Campos = {};
  for (const k of [
    ...CAMPOS_PESSOA,
    'estado_civil',
    ...CAMPOS_ENDERECO,
    ...CAMPOS_CONTA,
  ] as const) {
    valores[k] = formulario[k]?.trim() ?? '';
    banco[k] = gravado[k]?.trim() ?? '';
  }
  const mudou = (campos: readonly Campo[]) =>
    campos.some((k) => banco[k] !== (aoAbrir[k]?.trim() ?? ''));
  const trazer = (k: Campo) => {
    if (valores[k] || !banco[k]) return;
    valores[k] = proposta.campos[k] = banco[k];
  };
  for (const k of [...CAMPOS_PESSOA, 'estado_civil'] as const) {
    const preso = PRESO_A[k];
    if (!mudou(preso ? [preso, k] : [k])) continue;
    if (!preso || igual(preso, valores[preso] ?? '', banco[preso] ?? '')) trazer(k);
  }
  for (const bloco of [CAMPOS_ENDERECO, CAMPOS_CONTA])
    if (mudou(bloco)) completar<Campo>(bloco, valores, banco)?.forEach(trazer);
}

// ---------------------------------------------------------------------------
// RG, nascimento, naturalidade e pais
// ---------------------------------------------------------------------------

type Achado = {
  campo: CampoPessoa;
  valor: string;
  confira: boolean;
  semRotulo: boolean;
  papel: Papel;
};

/** Os dados que o papel traz. `so` = só os destas pessoas. */
function lerItens(papel: Papel, mesa: Mesa, so?: readonly string[]): Achado[] {
  const { tipo } = papel.resultado;
  const itens = papel.resultado.itens.filter((i) => !so || so.includes(i.pessoa));
  const orgaoOab = itens.some((i) => i.campo === 'rg_orgao' && /\boab\b/i.test(i.valor));
  const achados: Achado[] = [];
  const pais: Achado[] = [];
  const achou = (
    campo: CampoPessoa,
    valor: string,
    i?: (typeof itens)[number],
    duvida = false,
  ): Achado => {
    const trecho = semAcento(i?.trecho ?? '');
    const semRotulo =
      (campo === 'nome_pai' && !/\b(pai|genitor)\b/.test(trecho)) ||
      (campo === 'nome_mae' && !/\b(mae|genitora)\b/.test(trecho));
    const numero = campo === 'rg' || campo === 'data_nascimento';
    return {
      campo,
      valor,
      semRotulo,
      confira:
        semRotulo ||
        duvida ||
        papel.versoAceito ||
        (i !== undefined && i.confianca !== 'alta') ||
        (numero && papel.escaneado),
      papel,
    };
  };

  for (const i of itens) {
    const trecho = semAcento(i.trecho);
    const valor = i.campo === 'rg' ? numeroLimpo(i.valor) : limpo(i.valor);
    if (!valor) continue;
    // A IA pode citar curto: texto que não está no trecho entra, mas com "Confira".
    const foraDoTrecho = !citado(valor, i.trecho);
    switch (i.campo) {
      case 'rg': {
        const outroNumero =
          orgaoOab ||
          /\b(oab|inscricao)\b/.test(trecho) ||
          (tipo === 'cnh' && /\b(registro|espelho)\b/.test(trecho)) ||
          (/\b(cpf|pis|pasep|nis|titulo|matricula)\b/.test(trecho) &&
            !/\b(rg|registro geral|identidade)\b/.test(trecho));
        if (tipo !== 'carteira_nova' && !outroNumero && noTrecho(valor, i.trecho))
          achados.push(achou('rg', valor, i, valor.replace(/\D/g, '') === mesa.credor.cpf));
        break;
      }
      case 'rg_orgao':
        if (!orgaoOab) achados.push(achou('rg_orgao', valor, i, foraDoTrecho));
        break;
      case 'data_nascimento': {
        const data = normalizarData(valor);
        // Data no futuro ou de menor de idade é erro de leitura.
        if (!data || idadeEm(data, mesa.hoje) < 18) break;
        const outraData = /\b(expedi|emiss|valid|habilit|registr|casament)/.test(trecho);
        if (outraData && !/\bnasc/.test(trecho)) break;
        const noPapel = datasDo(i.trecho);
        if (noPapel.size > 0 && !noPapel.has(data)) break;
        // Por extenso, ou com outra data ao lado, o trecho não confirma sozinho.
        achados.push(achou('data_nascimento', data, i, noPapel.size !== 1));
        break;
      }
      case 'naturalidade':
        achados.push(achou('naturalidade', valor, i, foraDoTrecho));
        break;
      case 'naturalidade_uf':
        if (ehUf(valor.toUpperCase()))
          achados.push(achou('naturalidade_uf', valor.toUpperCase(), i, foraDoTrecho));
        break;
      default:
        if (/\bavos?\b/.test(trecho)) break;
        if (i.campo === 'filiacao') pais.push(achou('nome_pai', valor, i));
        else achados.push(achou(i.campo, valor, i, foraDoTrecho));
    }
  }

  // Sem rótulo, a ordem do papel é pai e depois mãe. Com um nome só não dá para saber qual é,
  // nem quando a IA diz que sabe: o papel não disse.
  const ditos = achados.filter((a) => parteDe(a.campo) === 'filiacao');
  if (ditos.length === 0 && pais.length === 2) {
    achados.push({ ...pais[0], confira: true, semRotulo: true });
    achados.push({ ...pais[1], campo: 'nome_mae', confira: true, semRotulo: true });
  } else if (ditos.length === 1 && ditos[0].semRotulo) achados.splice(achados.indexOf(ditos[0]), 1);

  // Na carteira nova o RG é o próprio CPF: qualquer outro número está errado.
  if (tipo === 'carteira_nova') {
    const lidos = [
      ...papel.resultado.pessoas
        .filter((p) => !so || so.includes(p.id))
        .map((p) => cpfImpresso(p.cpf, p.trecho)),
      ...itens.filter((i) => i.campo === 'rg').map((i) => cpfImpresso(i.valor, i.trecho)),
    ];
    const cpf = lidos.find((c) => /^\d+$/.test(c) && (!mesa.credor.cpf || c === mesa.credor.cpf));
    if (cpf) achados.push(achou('rg', maskCPF(cpf)));
  }
  return achados;
}

/** Para pais e naturalidade vale a certidão. Para RG e nascimento, a identidade. */
const CERTIDAO_MANDA: readonly Campo[] = [
  'naturalidade',
  'naturalidade_uf',
  'nome_pai',
  'nome_mae',
];

function melhorPrimeiro(campo: Campo, achados: Achado[]): Achado[] {
  const manda = (a: Achado) => Number(ehCertidao(a.papel) !== CERTIDAO_MANDA.includes(campo));
  return achados.toSorted(
    (a, b) =>
      manda(a) - manda(b) ||
      Number(a.confira) - Number(b.confira) ||
      maisNovoPrimeiro(a.papel, b.papel),
  );
}

const maisNovoPrimeiro = (a: Papel, b: Papel) =>
  Number(b.resultado.ano_emissao || 0) - Number(a.resultado.ano_emissao || 0) || b.ordem - a.ordem;

function juntarPessoa(mesa: Mesa): void {
  const achados = mesa.papeis.filter(ehPessoal).flatMap((p) => {
    if (!p.resultado.legivel) return [];
    // No verso da certidão de casamento não dá para saber de qual dos dois é o dado.
    const verso = p.versoAceito && p.resultado.tipo !== 'certidao_casamento';
    return p.dono === 'credor' || verso ? lerItens(p, mesa, p.ids) : [];
  });
  destrocarPais(achados, mesa.valores);

  const { valores, proposta } = mesa;
  let paisSemRotulo = 0;
  const doPapel = (papel: Papel, campo: Campo) =>
    achados.find((a) => a.papel === papel && a.campo === campo);
  const sugerir = (a: Achado) => {
    const junto = achados.find((b) => b.papel === a.papel && PRESO_A[b.campo] === a.campo);
    const valor = a.campo === 'data_nascimento' ? fmtDataBR(a.valor) : a.valor;
    const emenda = a.campo === 'rg' ? ' ' : '/';
    proposta.sugestoes.push({
      onde: a.campo,
      texto: `No documento: ${valor}${junto ? emenda + junto.valor : ''}`,
      campos: { [a.campo]: a.valor, ...(junto && { [junto.campo]: junto.valor }) },
      confira: [a, junto].filter((x) => x?.confira).map((x) => x!.campo),
      origem: origemDe(a.papel),
    });
  };

  for (const campo of CAMPOS_PESSOA) {
    const preso = PRESO_A[campo];
    const servem = achados.filter((a) => {
      if (a.campo !== campo) return false;
      if (!preso) return true;
      const par = doPapel(a.papel, preso);
      return par !== undefined && igual(preso, par.valor, valores[preso] ?? '');
    });
    const [melhor, ...outros] = melhorPrimeiro(campo, servem);
    if (!melhor) continue;
    const atual = valores[campo];
    if (atual) {
      if (!igual(campo, atual, melhor.valor)) sugerir(melhor);
      continue;
    }
    const outro = outros.find((o) => !igual(campo, o.valor, melhor.valor));
    preencher(mesa, campo, melhor.valor, melhor.papel, melhor.confira || outro !== undefined);
    if (outro) sugerir(outro);
    if (melhor.semRotulo) paisSemRotulo++;
  }
  proposta.paisSemRotulo = paisSemRotulo === 2;
}

/** A tela ou outro papel diz quem é o pai ou a mãe: acerta a ordem do que veio sem rótulo. */
function destrocarPais(achados: Achado[], valores: Campos): void {
  const ditos = (campo: 'nome_pai' | 'nome_mae') => [
    valores[campo] ?? '',
    ...achados.filter((a) => a.campo === campo && !a.semRotulo).map((a) => a.valor),
  ];
  for (const pai of achados.filter((a) => a.campo === 'nome_pai' && a.semRotulo)) {
    const mae = achados.find((a) => a.papel === pai.papel && a.campo === 'nome_mae' && a.semRotulo);
    if (!mae) continue;
    const trocado =
      ditos('nome_pai').some((n) => igual('nome_pai', n, mae.valor)) ||
      ditos('nome_mae').some((n) => igual('nome_mae', n, pai.valor));
    if (trocado) [pai.valor, mae.valor] = [mae.valor, pai.valor];
  }
}

// ---------------------------------------------------------------------------
// Estado civil
// ---------------------------------------------------------------------------

const ROTULO_ESTADO: Record<EstadoCivil, string> = {
  solteiro: 'Solteiro',
  casado: 'Casado',
  divorciado: 'Divorciado',
  viuvo: 'Viúvo',
  uniao_estavel: 'União estável',
};

/** O que cada anotação diz e as respostas que cabem. A primeira é a que o papel indica. */
const ANOTACAO: Record<
  TipoAnotacao,
  { texto: string; indica: EstadoCivil | null; opcoes: EstadoCivil[] }
> = {
  divorcio: { texto: 'divórcio', indica: 'divorciado', opcoes: ['divorciado', 'casado'] },
  obito_conjuge: {
    texto: 'a morte do cônjuge',
    indica: 'viuvo',
    opcoes: ['viuvo', 'casado'],
  },
  // O sistema não tem "separado", e separação não é divórcio.
  separacao: { texto: 'separação', indica: null, opcoes: ['divorciado', 'casado'] },
  reconciliacao: {
    texto: 'reconciliação',
    indica: 'casado',
    opcoes: ['casado', 'divorciado'],
  },
  casamento: {
    texto: 'casamento',
    indica: 'casado',
    opcoes: ['casado', 'divorciado', 'viuvo'],
  },
  outra: { texto: 'uma anotação', indica: null, opcoes: ['casado', 'divorciado', 'viuvo'] },
};

function juntarEstadoCivil(mesa: Mesa): void {
  const atual = mesa.valores.estado_civil as EstadoCivil | '';
  if (atual === 'uniao_estavel') return;

  // Havendo certidão do credor, vale a anotação de qualquer folha da linha: a do divórcio
  // costuma vir sem nome, com o de solteira, só com o do cônjuge ou quase ilegível.
  const folhas = mesa.papeis.filter((p) => ehCertidao(p) || linhaDaTela(p) === 'certidao');
  const doCredor = folhas.filter((p) => ehCertidao(p) && p.dono === 'credor');
  if (doCredor.length === 0) return;
  const casamentos = doCredor.filter(
    (p) => p.resultado.legivel && p.resultado.tipo === 'certidao_casamento',
  );
  const naoLida = folhas.find((p) => !p.resultado.legivel || p.resultado.tipo === 'outro');

  const anotacoes = folhas.flatMap((papel) =>
    papel.resultado.anotacoes
      .filter(
        ({ tipo }) =>
          papel.resultado.tipo === 'certidao_casamento' ||
          // Na de nascimento, "outra" não fala de estado civil, e o casamento
          // anotado não acrescenta nada quando a certidão dele está aqui.
          (tipo !== 'outra' && !(tipo === 'casamento' && casamentos.length > 0)),
      )
      .map((a) => ({ tipo: a.tipo, data: normalizarData(a.data) ?? '', papel })),
  );
  const unicas = anotacoes
    .filter(
      (a, i) =>
        !anotacoes.some(
          (b, j) => j !== i && b.tipo === a.tipo && (b.data === a.data ? j < i : !a.data),
        ),
    )
    .sort((a, b) => a.data.localeCompare(b.data));

  const perguntar = (
    diz: string,
    sugerido: EstadoCivil | null,
    opcoes: readonly EstadoCivil[],
    papel: Papel,
  ) => {
    const todas = atual && !opcoes.includes(atual) ? [...opcoes, atual] : opcoes;
    mesa.proposta.pergunta = {
      texto: `${diz} Qual é o estado civil hoje?`,
      opcoes: [
        ...todas.map((valor) => ({ valor, rotulo: ROTULO_ESTADO[valor] })),
        { valor: '', rotulo: 'Ainda não sei' },
      ],
      sugerido,
      origem: origemDe(papel),
    };
  };

  const ultima = unicas.at(-1);
  if (!ultima) {
    if (casamentos.length === 0 || atual === 'casado') return;
    const papel = casamentos.toSorted(maisNovoPrimeiro)[0];
    // O estado civil impresso na certidão é o de antes do casamento: a IA nem o devolve.
    if (naoLida)
      perguntar('Não li todas as folhas da certidão.', null, ANOTACAO.outra.opcoes, naoLida);
    else if (!atual) preencher(mesa, 'estado_civil', 'casado', papel, true);
    else perguntar('A certidão mostra casamento.', 'casado', ['casado'], papel);
    return;
  }

  // Uma certidão limpa e outra anotada podem ser de dois casamentos.
  const discordam =
    casamentos.some((p) => p.resultado.anotacoes.length === 0) &&
    unicas.some((a) => a.papel.dono === 'credor');
  const { texto, indica, opcoes } = ANOTACAO[ultima.tipo];
  const ordemCerta = unicas.length === 1 || unicas.every((a) => a.data);
  if (atual && atual === indica && ordemCerta && !discordam) return;

  if (discordam)
    perguntar('As certidões não dizem a mesma coisa.', null, ANOTACAO.outra.opcoes, ultima.papel);
  else if (unicas.length > 1)
    perguntar('A certidão tem mais de uma anotação.', null, ANOTACAO.outra.opcoes, ultima.papel);
  else perguntar(`A certidão mostra ${texto}.`, indica, opcoes, ultima.papel);
}

// ---------------------------------------------------------------------------
// Endereço
// ---------------------------------------------------------------------------

type Endereco = {
  papel: Papel;
  campos: Record<CampoEndereco, string>;
  titular: string;
  dono: Dono;
  confira: CampoEndereco[];
};

function lerEnderecos(papel: Papel, credor: Credor): Endereco[] {
  const doCliente = papel.resultado.enderecos.filter((e) => e.de !== 'empresa');
  const imoveis = doCliente.filter((e) => e.de === 'imovel');
  return (imoveis.length > 0 ? imoveis : doCliente)
    .map((e) => {
      const cep = e.cep.replace(/\D/g, '');
      const uf = e.uf.trim().toUpperCase();
      const campos = {
        cep:
          cep.length === 8 && noTrecho(cep, e.trecho) ? `${cep.slice(0, 5)}-${cep.slice(5)}` : '',
        logradouro: limpo(e.logradouro),
        numero: limpo(e.numero),
        complemento: limpo(e.complemento),
        bairro: limpo(e.bairro),
        cidade: limpo(e.cidade),
        uf: ehUf(uf) ? uf : '',
      };
      return {
        papel,
        campos,
        titular: e.titular.trim(),
        dono: compararDono({ nomes: [e.titular], cpf: e.titular_cpf, trecho: e.trecho }, credor),
        confira: CAMPOS_ENDERECO.filter(
          (k) =>
            campos[k] &&
            (e.confianca !== 'alta' ||
              (k === 'cep' ? papel.escaneado : !citado(campos[k], e.trecho))),
        ),
      };
    })
    .filter((e) => e.campos.cep || e.campos.logradouro);
}

function enderecoEmLinha(c: Campos): string {
  const cidade = [c.cidade, c.uf].filter(Boolean).join('/');
  return [c.logradouro, c.numero, c.complemento, c.bairro, cidade, c.cep]
    .filter(Boolean)
    .join(', ');
}

function juntarEndereco(mesa: Mesa): void {
  const { valores, proposta } = mesa;
  const lidos = mesa.papeis
    .filter(temEndereco)
    .toSorted(maisNovoPrimeiro)
    .flatMap((p) => lerEnderecos(p, mesa.credor));
  // Cidade de um papel sem a UF, com uma UF já na tela: ela pode ser do endereço
  // antigo, e é ela que diz de que estado saem as certidões.
  const ufEmDuvida = (e: Endereco, entram: readonly Campo[]): Campo[] =>
    entram.includes('cidade') && !e.campos.uf && valores.uf ? ['uf'] : [];
  const sugerir = (e: Endereco) =>
    proposta.sugestoes.push({
      onde: 'endereco',
      texto: `No documento: ${enderecoEmLinha(e.campos)}`,
      campos: e.campos,
      confira: [...e.confira, ...ufEmDuvida(e, CAMPOS_ENDERECO)],
      origem: origemDe(e.papel),
    });

  // Vem de um papel só: o CEP de uma conta com a rua de outra não é endereço de ninguém.
  const [melhor, ...outros] = lidos.filter((e) => e.dono === 'credor');
  if (melhor) {
    const faltam = completar(CAMPOS_ENDERECO, valores, melhor.campos);
    if (!faltam) sugerir(melhor);
    else if (faltam.length > 0) {
      const outro = outros.find((o) => !completar(CAMPOS_ENDERECO, melhor.campos, o.campos));
      for (const k of faltam) {
        const difere =
          outro !== undefined &&
          outro.campos[k] !== '' &&
          !igual(k, melhor.campos[k], outro.campos[k]);
        preencher(mesa, k, melhor.campos[k], melhor.papel, melhor.confira.includes(k) || difere);
      }
      proposta.confira.push(...ufEmDuvida(melhor, faltam));
      if (outro) sugerir(outro);
    }
  }

  for (const e of lidos) {
    if (e.dono === 'credor' || !CAMPOS_ENDERECO.some((k) => e.campos[k] && !valores[k])) continue;
    const { nome, documentoId } = e.papel;
    if (e.dono === 'outro_nome' || e.dono === 'sem_nome') {
      // Já há outro endereço na tela, ou só falta o complemento: não há o que perguntar.
      const faltam = completar(CAMPOS_ENDERECO, valores, e.campos);
      if (!faltam?.some((k) => k !== 'complemento')) continue;
      const deQuem =
        e.dono === 'sem_nome' ? 'não mostra de quem é' : `está no nome de ${e.titular}`;
      proposta.avisos.push({
        tipo: 'endereco_de_outra_pessoa',
        documentoId,
        texto: `${noComeco(nome)} ${deQuem}: ${enderecoEmLinha(e.campos)}. O credor mora neste endereço?`,
        campos: Object.fromEntries(faltam.map((k) => [k, e.campos[k]])),
        confira: [...e.confira.filter((k) => faltam.includes(k)), ...ufEmDuvida(e, faltam)],
        origem: origemDe(e.papel),
      });
    } else
      proposta.avisos.push({
        tipo: 'outra_pessoa',
        documentoId,
        texto: naoUsei(nome, e.dono, [e.titular]),
      });
  }
}

function naoUsei(nome: string, dono: Dono, nomes: readonly string[]): string {
  const motivo =
    dono === 'outro_cpf'
      ? 'tem outro CPF'
      : dono === 'cpf_com_outro_nome'
        ? `tem o CPF do credor, mas está no nome de ${nomes.join(' e ')}`
        : `está no nome de ${nomes.join(' e ')}`;
  return `${noComeco(nome)} ${motivo}. Não usei nada ${dele(nome)}.`;
}

// ---------------------------------------------------------------------------
// Conta do banco
// ---------------------------------------------------------------------------

type ContaLida = LeituraIA['contas'][number];

function lerConta(c: ContaLida, credor: Credor): Record<CampoConta, string> {
  const campos: Record<CampoConta, string> = {
    banco: limpo(c.banco),
    agencia: '',
    conta: '',
    tipo_conta: c.tipo_conta === 'nao_consta' ? '' : c.tipo_conta,
    pix_tipo: '',
    pix_chave: '',
  };
  const [agencia, conta, chave] = [c.agencia, c.conta, c.pix_chave].map(numeroLimpo);
  // Agência sem o dígito é a mesma agência. Conta sem o dígito não é conta.
  if (noTrecho(agencia, c.trecho) || noTrecho(agencia, semAcento(c.trecho).replace(DIGITO, '')))
    campos.agencia = agencia;
  if (noTrecho(conta, c.trecho)) campos.conta = conta;
  // Chave de CPF que não é o do credor é a chave de outra pessoa, mesmo que a IA não diga o tipo.
  const numeros = chave.replace(/\D/g, '');
  const chaveAlheia =
    credor.cpf !== '' && numeros !== credor.cpf && (c.pix_tipo === 'cpf' || cpfValido(numeros));
  if (noTrecho(chave, c.trecho) && !chaveAlheia) {
    campos.pix_chave = chave;
    campos.pix_tipo = c.pix_tipo === 'nao_consta' ? '' : c.pix_tipo;
  }
  return campos;
}

/** "Banco Exemplo" e "BANCO EXEMPLO S.A." são o mesmo. */
function mesmoBanco(a: string, b: string): boolean {
  const [x, y] = [soLetraENumero(a), soLetraENumero(b)];
  return x.includes(y) || y.includes(x);
}

/** A mesma conta em dois papéis, ou a que já está na tela. */
function mesmaConta(a: Campos, b: Campos): boolean {
  if (a.conta && b.conta)
    return (
      igual('conta', a.conta, b.conta) &&
      (!a.agencia || !b.agencia || igual('agencia', a.agencia, b.agencia)) &&
      (!a.banco || !b.banco || mesmoBanco(a.banco, b.banco))
    );
  return Boolean(a.pix_chave && b.pix_chave && igual('pix_chave', a.pix_chave, b.pix_chave));
}

type ContaDoPapel = {
  papel: Papel;
  bloco: ContaLida;
  campos: Record<CampoConta, string>;
  dono: Dono | 'empresa' | 'incerto';
};

function donoDaConta({ titular, titular_cpf: cpf, trecho }: ContaLida, credor: Credor): Dono {
  const dono = compararDono({ nomes: [titular], cpf, trecho }, credor, mesmasPontas);
  if (dono !== 'credor') return dono;
  const cpfConfirma =
    credor.cpf !== '' && (cpfImpresso(cpf, trecho) !== '' || cpfsInteiros(cpf, trecho).length > 0);
  // "Sant'Ana" e "SANTANA" são o mesmo nome: inteiro igual não tem nome do meio de outro.
  const meioDiz = !mesmoNomeInteiro(titular, credor.nome) && meioDeOutro(titular, credor.nome);
  return !cpfConfirma && meioDiz ? 'outro_nome' : dono;
}

/** O nome é o do credor, mas a conta é dele? A IA pode ter trocado o titular do bloco. */
function conferirTitular(c: ContaDoPapel, todas: ContaDoPapel[], credor: Credor) {
  const { titular, titular_cpf, trecho } = c.bloco;
  if (titular_cpf.replace(/\D/g, '').length === 14) return 'empresa';
  const peloCpf = credor.cpf !== '' && cpfImpresso(titular_cpf, trecho) === credor.cpf;
  const tambemDeOutro = todas.some(
    (o) =>
      o.papel === c.papel &&
      o.dono !== 'credor' &&
      (['conta', 'pix_chave'] as const).some(
        (k) => c.campos[k] && igual(k, c.campos[k], o.bloco[k]),
      ),
  );
  return (peloCpf || citado(titular, trecho)) && !tambemDeOutro ? 'credor' : 'incerto';
}

function juntarContas(mesa: Mesa): void {
  const { credor, valores, proposta } = mesa;
  const blocos = mesa.papeis.filter(temConta).flatMap((papel) =>
    papel.resultado.contas.map((bloco): ContaDoPapel => ({
      papel,
      bloco,
      campos: lerConta(bloco, credor),
      dono: donoDaConta(bloco, credor),
    })),
  );
  const lidas = blocos.map((c) =>
    c.dono === 'credor' ? { ...c, dono: conferirTitular(c, blocos, credor) } : c,
  );

  for (const { papel, bloco, campos, dono } of lidas) {
    if (dono !== 'credor' || !(campos.conta || campos.pix_chave)) continue;
    if (mesmaConta(campos, valores)) continue;
    const nova: ContaOferecida = {
      texto: textoDaConta(campos, bloco.titular.trim()),
      campos,
      confira: CAMPOS_CONTA.filter(
        (k) =>
          campos[k] &&
          (bloco.confianca !== 'alta' ||
            (k === 'banco' && !citado(campos.banco, bloco.trecho)) ||
            (papel.escaneado && ['agencia', 'conta', 'pix_chave'].includes(k))),
      ),
      origem: origemDe(papel),
    };
    const i = proposta.contas.findIndex((o) => mesmaConta(o.campos, campos));
    const cheios = (o: ContaOferecida) => Object.values(o.campos).filter(Boolean).length;
    // A mesma conta em dois papéis: fica o bloco mais completo, sem juntar um no outro.
    if (i < 0) proposta.contas.push(nova);
    else if (cheios(nova) > cheios(proposta.contas[i])) proposta.contas[i] = nova;
  }

  if (proposta.contas.length > 0 || valores.conta || valores.pix_chave) return;
  for (const { papel, bloco, dono } of lidas) {
    if (dono === 'credor') continue;
    const peca = 'Peça um comprovante no nome do credor.';
    const { documentoId, nome } = papel;
    const titular = bloco.titular.trim();
    // Com um titular incerto no papel, dizer de quem é a outra conta também seria chute.
    if (lidas.some((o) => o.papel === papel && o.dono === 'incerto'))
      proposta.avisos.push({
        tipo: 'sem_nome',
        documentoId,
        texto: `Não deu para saber de quem é esta conta. ${peca}`,
      });
    else if (dono === 'sem_nome')
      proposta.avisos.push({
        tipo: 'sem_nome',
        documentoId,
        texto: `${noComeco(nome)} não mostra o nome do titular. ${peca}`,
      });
    else if (dono === 'empresa')
      proposta.avisos.push({
        tipo: 'conta_de_outra_pessoa',
        documentoId,
        texto: `Esta conta é de empresa. ${peca}`,
      });
    else
      proposta.avisos.push({
        tipo: 'conta_de_outra_pessoa',
        documentoId,
        // Mesmo nome com outro CPF é homônimo: dizer só o nome não explicaria nada.
        texto:
          dono === 'outro_cpf' && (!titular || mesmasPontas(titular, credor.nome))
            ? `Esta conta tem outro CPF. ${peca}`
            : `Esta conta está no nome de ${titular}. ${peca}`,
      });
  }
}

function textoDaConta(c: Record<CampoConta, string>, titular: string): string {
  const tipo = { corrente: ' (corrente)', poupanca: ' (poupança)', pagamento: ' (pagamento)' };
  const partes = [
    c.banco,
    c.agencia && `agência ${c.agencia}`,
    c.conta && `conta ${c.conta}${tipo[c.tipo_conta as keyof typeof tipo] ?? ''}`,
    c.pix_chave && `Pix ${c.pix_chave}`,
    titular && `em nome de ${titular}`,
  ];
  return `No comprovante: ${partes.filter(Boolean).join(', ')}`;
}

// ---------------------------------------------------------------------------
// Avisos
// ---------------------------------------------------------------------------

/** Os campos que cada linha da tela costuma preencher. */
const CAMPOS_DA_LINHA: Record<string, readonly Campo[]> = {
  rg: CAMPOS_PESSOA,
  certidao: ['data_nascimento', 'naturalidade', 'nome_pai', 'nome_mae'],
  comprovante_residencia: ['cep', 'logradouro', 'numero', 'bairro', 'cidade', 'uf'],
  comprovante_bancario: ['conta'],
};

/** Aviso só existe quando algum campo ficou vazio por causa daquele papel. */
function avisar(mesa: Mesa): void {
  const { valores, proposta, papeis } = mesa;
  for (const p of papeis) {
    const { tipo, legivel, lado } = p.resultado;
    const { documentoId, nome } = p;

    if (ehPessoal(p) && legivel) {
      if (p.dono === 'credor' || p.versoAceito) continue;
      // Sem nenhum dado lido, o papel ainda ocupa o lugar do documento certo.
      const perdeu =
        lerItens(p, mesa).some((a) => !valores[a.campo]) ||
        (p.resultado.itens.length === 0 &&
          p.dono !== 'sem_nome' &&
          CAMPOS_DA_LINHA[linhaDaTela(p)].some((k) => !valores[k])) ||
        (tipo === 'certidao_casamento' && !valores.estado_civil && !proposta.pergunta);
      if (!perdeu) continue;
      if (p.dono === 'sem_nome')
        proposta.avisos.push({
          tipo: 'sem_nome',
          documentoId,
          texto: `${noComeco(nome)} não mostra de quem é. Envie junto o lado que tem o nome.`,
        });
      else
        proposta.avisos.push({
          tipo: 'outra_pessoa',
          documentoId,
          texto: naoUsei(nome, p.dono, p.nomes),
        });
      continue;
    }

    const leu =
      (temEndereco(p) && lerEnderecos(p, mesa.credor).length > 0) ||
      (temConta(p) &&
        p.resultado.contas.some((c) => {
          const { conta, pix_chave } = lerConta(c, mesa.credor);
          return conta || pix_chave;
        }));
    if (leu) continue;
    const linha = linhaDaTela(p);
    const falta =
      CAMPOS_DA_LINHA[linha].some((k) => !valores[k]) &&
      !(linha === 'comprovante_bancario' && proposta.contas.length > 0);
    // A foto boa do mesmo lado resolve. A da frente não resolve o verso.
    const refeita = papeis.some(
      (v) =>
        v !== p &&
        linhaDaTela(v) === linha &&
        v.resultado.legivel &&
        v.resultado.tipo !== 'outro' &&
        (v.resultado.lado === 'os_dois' || v.resultado.lado === lado),
    );
    if (!falta || refeita) continue;
    proposta.avisos.push({
      tipo: 'nao_leu',
      documentoId,
      texto:
        legivel && tipo === 'outro'
          ? `Não reconheci o arquivo enviado como ${NOME_DA_LINHA[p.linha].slice(2)}. Confira se é o certo.`
          : `Não deu para ler ${nome}. Envie outra foto, de perto e sem reflexo.`,
    });
  }
}
