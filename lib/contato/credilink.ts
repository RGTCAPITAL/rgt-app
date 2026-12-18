/**
 * Leitura da resposta da Credilink — API REST "Pesquisa completa"
 * (consulta.confirmeonline.com.br/IntegracaoRest/.../completo).
 *
 * Formato conferido em ~150 respostas reais em 18/12/2026 (o manual de 16/12
 * errava em vários pontos):
 *
 *   { code, code_message, service, credilink_webservice }
 *   - code "200" = achou; "016" = CPF/CNPJ inválido; "399" = menor de idade
 *     (LGPD); "" = não achou. Sem pessoa, `credilink_webservice` vem como o
 *     TEXTO "{}", não como objeto.
 *   - Nome, CPF, nascimento e situação na Receita ficam em
 *     `credilink_webservice.consulta_ccf619` (não na raiz, como o manual dava a
 *     entender). `data_nascimento` vem dd/mm/aa (ano com 2 dígitos!); a data
 *     completa está em `dt_nascimento`.
 *   - CPF vem como número OU texto, e sem os zeros à esquerda: `cpf` do
 *     ccf619, `cpfcnpj` dos telefones (8 e 10 dígitos vistos) e `nu_cpf` do
 *     óbito (9 dígitos). Sempre comparar com padStart(11).
 *   - Na busca por nome, o ccf619 pode trazer um CNPJ (14 dígitos): achou uma
 *     empresa com o mesmo nome, não a pessoa.
 *   - Telefones: lista de objetos em `<bloco>.telefone`. `whatsapp` = 1/0
 *     (número) ou "" (não sabe); `statustelefone` = número 0, 1, 2, 3 ou 5 —
 *     0 é frequente e quer dizer "sem nota", o telefone vale do mesmo jeito.
 *     `numero` é o número do ENDEREÇO, não do telefone. `atualizacao` é
 *     "CAT"/"SAT" (sentido não documentado), não é data.
 *   - `comercial` = telefones de empresas ligadas ao trabalho da pessoa (o
 *     `cpfcnpj` é sempre um CNPJ): não é número do credor.
 *   - E-mails: uma string só, separada por vírgula, ou null.
 *   - Óbito: `obito.registro` (certidão) e/ou `statusReceita` "TITULAR
 *     FALECIDO". Os dois vieram juntos no único falecido da amostra.
 *
 * O que já está confirmado com a Credilink:
 * - `statustelefone` = estrelas de 1 a 5 (a nota que aparece no site);
 * - o produto de óbito NÃO está no contrato da RGT: resposta sem óbito é
 *   "não verificado", nunca "vivo" (`obitoContratado` muda isso no dia que
 *   contratarem).
 */

import {
  cpfDe,
  lerSimNao,
  normalizarData,
  normalizarEmail,
  normalizarTelefone,
  textoOuNull,
  tipoPeloNumero,
} from './normalizar';
import type { Obito, Parente, ResultadoFonte, Telefone } from './tipos';

type Bruto = Record<string, unknown>;

export type OpcoesCredilink = {
  /** CPF consultado (só dígitos), pra saber se um telefone é do credor ou de outra pessoa. */
  cpf: string;
  /** true quando o produto de óbito estiver no contrato: aí "sem registro" passa a significar "não consta". */
  obitoContratado?: boolean;
};

/** Motivo do "não encontrado" por código de retorno. */
const MOTIVO_CODIGO: Record<string, string> = {
  '016': 'CPF inválido',
  '399': 'menor de idade (a Credilink não mostra, LGPD)',
  '009': 'registro bloqueado pela Credilink (pessoa exposta)',
};

/**
 * Situações da Receita que são, na prática, "a pessoa morreu". "BAIXADA" não
 * existe pra CPF na Receita; nas respostas reais só apareceu em CNPJ (que nem
 * chega aqui), mas se vier num CPF tratamos como óbito, por segurança.
 */
const SITUACAO_FALECIDO = /FALECID|OBITO|ÓBITO|BAIXAD/i;

/** Item ou lista de itens: o XML convertido manda objeto quando só há um. */
function lista(v: unknown): Bruto[] {
  if (Array.isArray(v)) return v.filter((x): x is Bruto => !!x && typeof x === 'object');
  if (v && typeof v === 'object') return [v as Bruto];
  return [];
}

/** `{ telefone: [...] }` → itens. */
function telefonesDe(bloco: unknown): Bruto[] {
  return bloco && typeof bloco === 'object' ? lista((bloco as Bruto).telefone) : [];
}

const objeto = (v: unknown): Bruto =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Bruto) : {};

/** `numero` fica de fora de propósito: na resposta real é o número da casa. */
function numeroDe(item: Bruto): string | null {
  for (const campo of ['telefone', 'numero_telefone']) {
    const n = normalizarTelefone(String(item[campo] ?? ''));
    if (n) return n;
  }
  return null;
}

/** 1 a 5; 0 (frequente) e o resto = sem nota. */
function estrelasDe(v: unknown): number | null {
  const n = Number(String(v ?? '').trim());
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

/**
 * Corpo da consulta: `credilink_webservice`, que vem como objeto quando acha e
 * como o texto "{}" quando não acha. Fallback pra raiz.
 */
function corpo(r: Bruto): Bruto {
  let ws = r.credilink_webservice;
  if (typeof ws === 'string') {
    try {
      ws = JSON.parse(ws);
    } catch {
      ws = null;
    }
  }
  if ('credilink_webservice' in r) return objeto(ws);
  return r;
}

function naoEncontrado(motivo: string, extra: Partial<ResultadoFonte> = {}): ResultadoFonte {
  return {
    fonte: 'credilink',
    encontrado: false,
    motivo,
    cpf: null,
    nome: null,
    situacaoReceita: null,
    dataNascimento: null,
    obito: 'nao_verificado',
    obitoData: null,
    telefones: [],
    emails: [],
    parentes: [],
    ...extra,
  };
}

export function lerCredilink(resposta: unknown, opcoes: OpcoesCredilink): ResultadoFonte {
  const r = objeto(resposta);
  const code = String(r.code ?? '').trim();
  const c = corpo(r);
  const ccf = objeto(c.consulta_ccf619);
  const cpfConsultado = cpfDe(opcoes.cpf);

  if (code && code !== '200') {
    return naoEncontrado(
      MOTIVO_CODIGO[code] ?? textoOuNull(r.code_message) ?? `erro da Credilink (${code})`,
    );
  }

  // Nome, CPF e nascimento: no ccf619; a raiz do corpo fica de reserva.
  const docBruto = String(ccf.cpf ?? c.cpf ?? '').replace(/\D/g, '');
  const nome =
    textoOuNull(ccf.nome_completo) ?? textoOuNull(c.nome_completo) ?? textoOuNull(c.nome);
  if (docBruto.length > 11) {
    return naoEncontrado('achou uma empresa (CNPJ) com esse nome, não a pessoa', { nome });
  }
  const cpf = cpfDe(docBruto);
  if (cpf && cpfConsultado && cpf !== cpfConsultado) {
    return naoEncontrado('a Credilink devolveu outro CPF', { cpf, nome });
  }
  // De quem é "o credor": o CPF consultado; na falta dele, o que veio.
  const cpfCredor = cpfConsultado ?? cpf;

  const telefones: Telefone[] = [];
  const add = (item: Bruto, padraoDoCredor: boolean, deQuem: string | null) => {
    const numero = numeroDe(item);
    if (!numero) return;
    const doc = String(item.cpfcnpj ?? '').replace(/\D/g, '');
    const doCredor = doc ? !!cpfCredor && cpfDe(doc) === cpfCredor : padraoDoCredor;
    telefones.push({
      numero,
      tipo: tipoPeloNumero(numero),
      whatsapp: lerSimNao(item.whatsapp),
      estrelas: estrelasDe(item.statustelefone),
      operadora: textoOuNull(item.operadora),
      doCredor,
      deQuem: doCredor ? null : (textoOuNull(item.grau_parentesco) ?? deQuem),
    });
  };

  for (const t of telefonesDe(c.consulta_telefone_proprietario)) add(t, true, null);
  for (const t of telefonesDe(c.parentes)) add(t, false, 'Parente');
  for (const t of telefonesDe(c.outros_contatos)) add(t, false, 'Outro contato');
  for (const t of telefonesDe(c.comercial)) add(t, false, 'Trabalho');
  // vizinhos e moradores ficam de fora: ligar pro vizinho do credor não é contato do credor.
  // consulta_telefone_referencia também: o manual diz que são números que NÃO são da pessoa.

  const emails = new Set<string>();
  const brutoEmails = objeto(c.consulta_emails_proprietario).emails;
  for (const e of (Array.isArray(brutoEmails) ? brutoEmails : [brutoEmails]).flatMap((x) =>
    String(x ?? '').split(/[;,\s]+/),
  )) {
    const ok = normalizarEmail(e);
    if (ok) emails.add(ok);
  }

  const parentes: Parente[] = [];
  for (const p of telefonesDe(c.parentes)) {
    const nomeParente = textoOuNull(p.nome);
    if (nomeParente && !parentes.some((x) => x.nome === nomeParente)) {
      parentes.push({
        nome: nomeParente,
        grau: textoOuNull(p.grau_parentesco),
        obito: 'nao_verificado',
      });
    }
  }

  const situacaoReceita = textoOuNull(ccf.statusReceita) ?? textoOuNull(c.statusReceita);
  const registros = lista(objeto(c.obito).registro).filter((o) => {
    const doc = cpfDe(o.nu_cpf);
    return textoOuNull(o.dt_obito) && (!doc || !cpfCredor || doc === cpfCredor);
  });
  const falecidoReceita = !!situacaoReceita && SITUACAO_FALECIDO.test(situacaoReceita);
  const obito: Obito =
    registros.length || falecidoReceita ? 'sim' : opcoes.obitoContratado ? 'nao' : 'nao_verificado';

  const encontrado = !!nome || !!cpf || telefones.length > 0 || emails.size > 0;
  if (!encontrado) return naoEncontrado('não encontrado');

  return {
    fonte: 'credilink',
    encontrado: true,
    motivo: null,
    cpf,
    nome,
    situacaoReceita,
    dataNascimento:
      normalizarData(String(ccf.dt_nascimento ?? '')) ??
      normalizarData(String(ccf.data_nascimento ?? c.data_nascimento ?? '')),
    obito,
    obitoData: registros.length ? normalizarData(String(registros[0].dt_obito ?? '')) : null,
    telefones,
    emails: [...emails],
    parentes,
  };
}
