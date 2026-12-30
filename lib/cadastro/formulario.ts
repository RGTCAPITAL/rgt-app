import type { DadosCedente } from '@/app/(dashboard)/operacoes/[id]/documentos/actions';
import type {
  Aviso,
  Campo,
  Campos,
  ContaOferecida,
  Origem,
  Parte,
  Pergunta,
  Proposta,
  Sugestao,
} from './juntar';
import type { EnderecoDoBanco } from '@/lib/contato/dados-para-cadastro';
import { BLOCOS, oQueGravar } from './mudancas';
import type { Falha } from './situacao';

/**
 * O formulário "Informações do cedente" quando a IA ajuda a preencher. Puro: o
 * que a proposta põe na tela, o que leva "Confira" e o que cada botão faz. A
 * proposta chega segundos depois do clique, e o que a pessoa escreveu nesse meio
 * tempo nunca é trocado.
 */

export type Tela = {
  d: DadosCedente;
  confira: Campo[];
  origens: Partial<Record<Parte | 'conta', Origem[]>>;
  /** O que a IA, ou um botão dela, escreveu: a nota de origem só vale enquanto algo disso estiver na tela. */
  pelaIa: Campos;
  paisSemRotulo: boolean;
  sugestoes: Sugestao[];
  contas: ContaOferecida[];
  pergunta: Pergunta | null;
  /** Perguntas já respondidas: "Ainda não sei" também é resposta. */
  respondidas: string[];
  avisos: Aviso[];
  falhas: Falha[];
  /** O formulário com que a última proposta foi montada, já com ela dentro. */
  comparado: DadosCedente;
  /** A IA, ou um botão dela, pôs na tela algo que ainda não foi salvo. */
  trouxe: boolean;
  /** Campos que a pessoa estava usando quando a proposta chegou: esperam ela sair. */
  resto: Campo[];
  /** O que dizer quando a proposta não preencheu nada. "avisos" = só há avisos para ver. */
  resultado: 'nada' | 'avisos' | 'achados' | null;
};

export const telaInicial = (d: DadosCedente): Tela => ({
  d,
  confira: [],
  origens: {},
  pelaIa: {},
  paisSemRotulo: false,
  sugestoes: [],
  contas: [],
  pergunta: null,
  respondidas: [],
  avisos: [],
  falhas: [],
  comparado: d,
  trouxe: false,
  resto: [],
  resultado: null,
});

const [ENDERECO, CONTA] = BLOCOS as readonly (readonly Campo[])[];

/** Só entram juntos: o órgão de um RG não serve para o número de outro. */
const GRUPOS: readonly (readonly Campo[])[] = [
  ['rg', 'rg_orgao'],
  ['naturalidade', 'naturalidade_uf'],
  ['nome_pai', 'nome_mae'],
  ENDERECO,
  CONTA,
];
const grupoDe = (campo: Campo) => GRUPOS.find((g) => g.includes(campo)) ?? [campo];

function parteDe(campo: Campo): Parte | 'conta' {
  if (campo === 'estado_civil') return 'estado_civil';
  if (campo === 'nome_pai' || campo === 'nome_mae') return 'filiacao';
  if (ENDERECO.includes(campo)) return 'endereco';
  return CONTA.includes(campo) ? 'conta' : 'identificacao';
}

const chavesDe = (campos: Campos) => Object.keys(campos) as Campo[];
const mesmo = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const chaveDa = (p: Pergunta) => `${p.origem.documentoId} ${p.texto}`;

const somar = (antes: Origem[] = [], novas: Origem[] = []) => [
  ...antes,
  ...novas.filter((n) => !antes.some((a) => a.documentoId === n.documentoId)),
];

/** Salvar gravaria alguma coisa? */
export const haMudanca = (d: DadosCedente, antes: DadosCedente) =>
  Object.values(oQueGravar(d, antes)).some((linha) => Object.keys(linha).length > 0);

/**
 * O banco mudou com a tela aberta: campo em que a pessoa não mexeu passa a
 * mostrar o valor novo. Sem isto, salvar desfaria o que outra pessoa gravou.
 *
 * @param gravado  o que está no banco agora. O que `agora` tem a mais é sugestão do
 *                 CRM: o telefone errado que a pessoa apagou não volta.
 */
export function acompanhar(
  d: DadosCedente,
  antes: DadosCedente,
  agora: DadosCedente,
  gravado: DadosCedente,
): DadosCedente {
  const texto = (de: DadosCedente, k: keyof DadosCedente) => String(de[k]).trim();
  const mexeu = (k: keyof DadosCedente) => texto(d, k) !== texto(antes, k);
  const novos = (Object.keys(agora) as (keyof DadosCedente)[]).filter(
    (k) =>
      (texto(d, k) || texto(gravado, k)) && !(BLOCOS.find((b) => b.includes(k)) ?? [k]).some(mexeu),
  );
  return { ...d, ...Object.fromEntries(novos.map((k) => [k, agora[k]])) };
}

/** A pessoa mexeu num campo: já conferiu. */
export function digitar<K extends keyof DadosCedente>(
  t: Tela,
  campo: K,
  valor: DadosCedente[K],
): Tela {
  const escolheu = campo === 'estado_civil' && t.pergunta;
  const d = { ...t.d, [campo]: valor };
  const parte = parteDe(campo as Campo);
  // Reescreveu tudo o que a IA pôs nesta parte: a nota "a IA leu…" não vale mais.
  const sobrou = chavesDe(t.pelaIa).some(
    (k) => parteDe(k) === parte && d[k] && d[k] === t.pelaIa[k],
  );
  return {
    ...t,
    d,
    confira: t.confira.filter((c) => c !== campo),
    origens: sobrou ? t.origens : { ...t.origens, [parte]: undefined },
    paisSemRotulo: t.paisSemRotulo && campo !== 'nome_pai' && campo !== 'nome_mae',
    // Escolher na lista também responde.
    pergunta: escolheu ? null : t.pergunta,
    respondidas: escolheu ? [...t.respondidas, chaveDa(escolheu)] : t.respondidas,
    resultado: null,
  };
}

/**
 * A proposta chegou.
 *
 * @param base     o formulário que foi mandado na pergunta. Campo que mudou de lá
 *                 para cá não é tocado.
 * @param foco     o campo em que a pessoa está agora: pode estar começando a digitar.
 * @param soResto  a pergunta foi só pelo que tinha esperado: o que a pessoa limpou
 *                 nesse meio tempo fica limpo. Numa leitura nova, vale tudo.
 */
export function aplicar(
  t: Tela,
  { proposta: p, falhas }: { proposta: Proposta; falhas: Falha[] },
  base: DadosCedente,
  foco: Campo | null,
  soResto = false,
): Tela {
  const parado = (campo: Campo) => grupoDe(campo).every((k) => k !== foco && t.d[k] === base[k]);

  const propostos = chavesDe(p.campos).filter((k) => !soResto || t.resto.includes(k));
  const entram = propostos.filter((k) => parado(k) && !t.d[k].trim());
  const esperam = [
    ...propostos.filter((k) => !parado(k)),
    ...(p.pergunta && !parado('estado_civil') ? (['estado_civil'] as const) : []),
  ];

  const novos: Campos = Object.fromEntries(entram.map((k) => [k, p.campos[k]]));
  const d = { ...t.d, ...novos };
  // Dúvida num campo que não entrou: a UF que já estava na tela, com a cidade nova.
  const ficou = (k: Campo) => !(k in p.campos) && entram.some((e) => grupoDe(e).includes(k));
  const duvidas = p.confira.filter((k) => entram.includes(k) || ficou(k));
  const origens = { ...t.origens };
  for (const parte of new Set(entram.map(parteDe)))
    if (parte !== 'conta' && p.origens[parte])
      origens[parte] = somar(origens[parte], p.origens[parte]);

  const nova: Tela = {
    ...t,
    d,
    origens,
    pelaIa: { ...t.pelaIa, ...novos },
    confira: [...t.confira.filter((k) => !entram.includes(k) && !duvidas.includes(k)), ...duvidas],
    paisSemRotulo: entram.includes('nome_pai') ? p.paisSemRotulo : t.paisSemRotulo,
    // O outro valor de um campo que a IA preencheu só vem na primeira vez: fica o que já estava.
    sugestoes: [
      ...p.sugestoes,
      ...t.sugestoes.filter((a) => !p.sugestoes.some((n) => n.onde === a.onde)),
    ],
    // A conta escolhida continua na lista, marcada: dá para trocar.
    contas: [
      ...t.contas.filter((c) => contaEmUso(d, c) && !p.contas.some((n) => n.texto === c.texto)),
      ...p.contas,
    ],
    pergunta:
      p.pergunta && parado('estado_civil') && !t.respondidas.includes(chaveDa(p.pergunta))
        ? p.pergunta
        : null,
    avisos: p.avisos,
    falhas,
    comparado: { ...base, ...p.campos },
    trouxe: t.trouxe || entram.length > 0,
    resto: [...new Set(esperam.flatMap(grupoDe))],
  };
  const calada = entram.length > 0 || esperam.length > 0;
  return { ...nova, resultado: calada ? null : oQueHa(nova) };
}

/** Um clique da pessoa numa oferta da IA. Aqui pode trocar o que estava escrito. */
function usar(t: Tela, campos: Campos, confira: Campo[], origem: Origem | undefined): Tela {
  const mexidos = chavesDe(campos);
  const parte = parteDe(mexidos[0]);
  // Endereço e conta são trocados inteiros: a origem de antes não vale mais.
  const inteiro = parte === 'endereco' || parte === 'conta';
  return {
    ...t,
    d: { ...t.d, ...campos },
    pelaIa: { ...t.pelaIa, ...campos },
    confira: [...t.confira.filter((k) => !mexidos.includes(k) && !confira.includes(k)), ...confira],
    paisSemRotulo: t.paisSemRotulo && parte !== 'filiacao',
    origens: {
      ...t.origens,
      [parte]: origem && somar(inteiro ? [] : t.origens[parte], [origem]),
    },
    trouxe: true,
    resultado: null,
  };
}

export function usarSugestao(t: Tela, s: Sugestao): Tela {
  // Trocou só o número do RG: o órgão que ficou é o do outro papel.
  const sobrou = grupoDe(chavesDe(s.campos)[0]).filter(
    (k) => (k === 'rg_orgao' || k === 'naturalidade_uf') && !(k in s.campos) && t.d[k].trim(),
  );
  return {
    ...usar(t, s.campos, [...s.confira, ...sobrou], s.origem),
    sugestoes: t.sugestoes.filter((o) => o !== s),
  };
}

export const usarConta = (t: Tela, c: ContaOferecida): Tela =>
  usar(t, c.campos, c.confira, c.origem);

export function usarEndereco(t: Tela, a: Aviso): Tela {
  const campos = enderecoDoAviso(t, a);
  if (!campos) return t;
  const nova = usar(
    t,
    campos,
    // O que a pessoa já tinha escrito igual não precisa conferir.
    (a.confira ?? []).filter((k) => k in campos || !a.campos![k]),
    a.origem,
  );
  return { ...nova, avisos: t.avisos.filter((o) => o !== a) };
}

/** Um dos endereços da busca de contato: troca inteiro, e o que a IA disse do outro não vale mais. */
export const usarEnderecoDoBanco = (t: Tela, e: EnderecoDoBanco): Tela => ({
  ...usar(t, e.campos, [], undefined),
  // Quem escolheu foi a pessoa, não a IA.
  pelaIa: Object.fromEntries(Object.entries(t.pelaIa).filter(([k]) => !(k in e.campos))),
});

export function responder(t: Tela, valor: Pergunta['opcoes'][number]['valor']): Tela {
  if (!t.pergunta) return t;
  const nova = {
    ...t,
    pergunta: null,
    respondidas: [...t.respondidas, chaveDa(t.pergunta)],
    resultado: null,
  };
  // "Ainda não sei" deixa o campo como estava.
  return valor ? usar(nova, { estado_civil: valor }, [], undefined) : nova;
}

export const trocarPais = (t: Tela): Tela => ({
  ...t,
  d: { ...t.d, nome_pai: t.d.nome_mae, nome_mae: t.d.nome_pai },
  pelaIa: { ...t.pelaIa, nome_pai: t.pelaIa.nome_mae, nome_mae: t.pelaIa.nome_pai },
  confira: t.confira.filter((k) => k !== 'nome_pai' && k !== 'nome_mae'),
  trouxe: true,
  resultado: null,
});

/** Salvou: está conferido. A conta que ninguém escolheu continua oferecida. */
export const salvo = (t: Tela): Tela => ({
  ...t,
  confira: [],
  paisSemRotulo: false,
  contas: t.contas.some((c) => contaEmUso(t.d, c)) ? [] : t.contas,
  trouxe: false,
  resultado: null,
});

/** Apagaram o arquivo: o que veio dele e ainda não foi usado sai da tela. */
export function semArquivos(t: Tela, apagados: readonly string[]): Tela {
  if (apagados.length === 0) return t;
  const fica = (id: string | null) => id === null || !apagados.includes(id);
  return {
    ...t,
    sugestoes: t.sugestoes.filter((s) => fica(s.origem.documentoId)),
    contas: t.contas.filter((c) => fica(c.origem.documentoId)),
    pergunta: t.pergunta && fica(t.pergunta.origem.documentoId) ? t.pergunta : null,
    avisos: t.avisos.filter((a) => fica(a.documentoId)),
    falhas: t.falhas.filter((f) => fica(f.documentoId)),
    resultado: null,
  };
}

// ---------------------------------------------------------------------------
// O que aparece agora
// ---------------------------------------------------------------------------

const naTela = (d: DadosCedente, campos: Campos) =>
  chavesDe(campos).every((k) => d[k].trim() === campos[k]);

export const contaEmUso = (d: DadosCedente, c: ContaOferecida) => naTela(d, c.campos);
export const enderecoEmUso = (d: DadosCedente, e: EnderecoDoBanco) => naTela(d, e.campos);

/** Some a sugestão que já é o que está escrito. */
export const sugestoesDe = (t: Tela, onde: Sugestao['onde']) =>
  t.sugestoes.filter((s) => s.onde === onde && !naTela(t.d, s.campos));

/** Escolhida a única conta, o quadro não tem mais o que oferecer. */
export const contasNaTela = (t: Tela) =>
  t.contas.every((c) => contaEmUso(t.d, c)) ? [] : t.contas;

/**
 * O que o "Sim, usar o endereço" preenche agora. null = a pessoa já começou outro
 * endereço, e a rua de um com o CEP do outro não é endereço de ninguém.
 */
export function enderecoDoAviso(t: Tela, a: Aviso): Campos | null {
  const { campos } = a;
  if (!campos) return null;
  const outro = ENDERECO.some((k) =>
    campos[k] ? t.d[k].trim() && !mesmo(t.d[k], campos[k]) : t.d[k] !== t.comparado[k],
  );
  const faltam = chavesDe(campos).filter((k) => !t.d[k].trim());
  return outro || faltam.length === 0
    ? null
    : Object.fromEntries(faltam.map((k) => [k, campos[k]]));
}

export const avisosNaTela = (t: Tela) =>
  t.avisos.filter((a) => !a.campos || enderecoDoAviso(t, a) !== null);

/** Só conta como achado o que a pessoa pode usar ou responder. */
function oQueHa(t: Tela): Tela['resultado'] {
  const avisos = avisosNaTela(t);
  if (
    t.pergunta ||
    contasNaTela(t).length > 0 ||
    avisos.some((a) => a.campos) ||
    t.sugestoes.some((s) => !naTela(t.d, s.campos))
  )
    return 'achados';
  return avisos.length + t.falhas.length > 0 ? 'avisos' : 'nada';
}

const NOME_DO_CAMPO: Record<Campo, string> = {
  rg: 'RG',
  rg_orgao: 'órgão expedidor',
  data_nascimento: 'data de nascimento',
  naturalidade: 'naturalidade',
  naturalidade_uf: 'UF de nascimento',
  nome_pai: 'nome do pai',
  nome_mae: 'nome da mãe',
  estado_civil: 'estado civil',
  cep: 'CEP',
  logradouro: 'rua',
  numero: 'número',
  complemento: 'complemento',
  bairro: 'bairro',
  cidade: 'cidade',
  uf: 'UF',
  banco: 'banco',
  agencia: 'agência',
  conta: 'conta',
  tipo_conta: 'tipo de conta',
  pix_tipo: 'tipo de chave Pix',
  pix_chave: 'chave Pix',
};

/** O "Confira" de uma oferta que ainda não foi usada, com o nome do que conferir. */
export function textoConfira(campos: Campos, confira: readonly Campo[] = []): string | null {
  const cheios = chavesDe(campos).filter((k) => campos[k]);
  const duvidas = cheios.filter((k) => confira.includes(k));
  if (duvidas.length === 0) return null;
  if (duvidas.length === cheios.length) return cheios.length === 1 ? 'Confira' : 'Confira tudo';
  return `Confira: ${duvidas.map((k) => NOME_DO_CAMPO[k]).join(', ')}`;
}

/** Os arquivos de que a proposta fala: um deles pode ter chegado por outra pessoa. */
export const arquivosDa = (p: Proposta, falhas: readonly Falha[]): string[] =>
  [
    ...Object.values(p.origens).flat(),
    ...p.sugestoes.map((s) => s.origem),
    ...p.contas.map((c) => c.origem),
    ...(p.pergunta ? [p.pergunta.origem] : []),
    ...p.avisos,
    ...falhas,
  ].flatMap((o) => o.documentoId ?? []);
