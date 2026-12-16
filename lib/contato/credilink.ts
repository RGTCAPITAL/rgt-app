/**
 * Leitura da resposta da Credilink — API REST "Pesquisa completa"
 * (consulta.confirmeonline.com.br/IntegracaoRest/.../completo).
 *
 * ⚠️ Formato tirado do manual (PDF enviado pela consultora em 16/12/2026),
 * ainda sem resposta real: conferir na homologação (sexta, 19/12) e ajustar.
 * Por isso a leitura é tolerante: lista que vem como objeto único, campo de
 * número com nomes diferentes, vazio como "".
 *
 * O que já está confirmado com a Credilink:
 * - `statustelefone` = estrelas de 1 a 5 (a nota que aparece no site);
 * - o produto de óbito NÃO está no contrato da RGT: resposta sem óbito é
 *   "não verificado", nunca "vivo" (`obitoContratado` muda isso no dia que
 *   contratarem).
 */

import {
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

const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');

function numeroDe(item: Bruto): string | null {
  for (const campo of ['telefone', 'numero_telefone', 'numero']) {
    const n = normalizarTelefone(String(item[campo] ?? ''));
    if (n) return n;
  }
  return null;
}

function estrelasDe(v: unknown): number | null {
  const n = Number(String(v ?? '').trim());
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

/** Corpo da consulta: dentro de `credilink_webservice`, com fallback pra raiz. */
function corpo(r: Bruto): Bruto {
  const ws = r.credilink_webservice;
  return ws && typeof ws === 'object' ? (ws as Bruto) : r;
}

export function lerCredilink(resposta: unknown, opcoes: OpcoesCredilink): ResultadoFonte {
  const r = (resposta ?? {}) as Bruto;
  const c = corpo(r);
  const cpf = digitos(opcoes.cpf);

  const telefones: Telefone[] = [];
  const add = (item: Bruto, padraoDoCredor: boolean, deQuem: string | null) => {
    const numero = numeroDe(item);
    if (!numero) return;
    const doc = digitos(item.cpfcnpj);
    const doCredor = doc ? doc === cpf : padraoDoCredor;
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
  for (const t of telefonesDe(c.comercial)) add(t, true, null);
  for (const t of telefonesDe(c.outros_contatos)) add(t, false, 'Outro contato');
  for (const t of telefonesDe(c.parentes)) add(t, false, 'Parente');
  // vizinhos e moradores ficam de fora: ligar pro vizinho do credor não é contato do credor.

  const emails = new Set<string>();
  const brutoEmails = (c.consulta_emails_proprietario as Bruto | undefined)?.emails;
  for (const e of (Array.isArray(brutoEmails) ? brutoEmails : [brutoEmails]).flatMap((x) =>
    String(x ?? '').split(/[;,\s]+/),
  )) {
    const ok = normalizarEmail(e);
    if (ok) emails.add(ok);
  }

  const parentes: Parente[] = [];
  for (const p of telefonesDe(c.parentes)) {
    const nome = textoOuNull(p.nome);
    if (nome && !parentes.some((x) => x.nome === nome)) {
      parentes.push({ nome, grau: textoOuNull(p.grau_parentesco), obito: 'nao_verificado' });
    }
  }

  const registros = lista((c.obito as Bruto | undefined)?.registro).filter((o) => {
    const doc = digitos(o.nu_cpf);
    return textoOuNull(o.dt_obito) && (!doc || doc === cpf);
  });
  const obito: Obito = registros.length ? 'sim' : opcoes.obitoContratado ? 'nao' : 'nao_verificado';

  const nome = textoOuNull(c.nome_completo) ?? textoOuNull(c.nome);
  const encontrado =
    String(r.code ?? '200') === '200' && (!!nome || telefones.length > 0 || emails.size > 0);

  return {
    fonte: 'credilink',
    encontrado,
    nome,
    dataNascimento: normalizarData(String(c.data_nascimento ?? '')),
    obito: encontrado ? obito : 'nao_verificado',
    obitoData: registros.length ? normalizarData(String(registros[0].dt_obito ?? '')) : null,
    telefones: encontrado ? telefones : [],
    emails: encontrado ? [...emails] : [],
    parentes: encontrado ? parentes : [],
  };
}
