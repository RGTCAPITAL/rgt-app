/**
 * Leitura da resposta da Direct Data — "Cadastro - Pessoa Física - Plus"
 * (R$ 0,36 por consulta, cobrada também quando o CPF não é encontrado).
 *
 * Formato conferido numa resposta real em 16/12/2026:
 * { metaDados: { resultado: "Sucesso", ... }, retorno: { telefones, emails, obito,
 *   situacaoCadastral, parentescos, ... } }
 *
 * O óbito vem de duas formas e qualquer uma vale: a flag `obito` e a situação
 * na Receita ("Titular Falecido"). Foi a Receita que pegou o credor falecido
 * que a Credilink marcou como "sem óbito".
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

export const DIRECTDATA_ENDPOINT_PLUS = 'https://apiv3.directd.com.br/api/CadastroPessoaFisicaPlus';
export const DIRECTDATA_PRECO_PLUS = 0.36;

type Bruto = Record<string, unknown>;

const lista = (v: unknown): Bruto[] =>
  Array.isArray(v) ? v.filter((x): x is Bruto => !!x && typeof x === 'object') : [];

/** Situações da Receita que são, na prática, "a pessoa morreu". */
const SITUACAO_FALECIDO = /FALECID|OBITO|ÓBITO/i;

export function lerDirectData(resposta: unknown): ResultadoFonte {
  const r = (resposta ?? {}) as Bruto;
  const meta = (r.metaDados ?? {}) as Bruto;
  const ret = r.retorno && typeof r.retorno === 'object' ? (r.retorno as Bruto) : null;

  const resultado = String(meta.resultado ?? '');
  const achou = !!ret && /sucesso/i.test(resultado) && !!textoOuNull(ret.cpf ?? ret.nome);

  if (!ret || !achou) {
    return {
      fonte: 'directdata',
      encontrado: false,
      motivo: textoOuNull(resultado) ?? 'não encontrado',
      cpf: null,
      nome: null,
      situacaoReceita: null,
      dataNascimento: null,
      obito: 'nao_verificado',
      obitoData: null,
      telefones: [],
      emails: [],
      parentes: [],
    };
  }

  const telefones: Telefone[] = [];
  for (const t of lista(ret.telefones)) {
    const numero = normalizarTelefone(String(t.telefoneComDDD ?? ''));
    if (!numero) continue;
    telefones.push({
      numero,
      tipo: tipoPeloNumero(numero),
      whatsapp: lerSimNao(t.whatsApp),
      estrelas: null, // a Direct Data não dá nota ao número
      operadora: textoOuNull(t.operadora),
      doCredor: true,
      deQuem: null,
    });
  }

  const emails = lista(ret.emails)
    .map((e) => normalizarEmail(String(e.enderecoEmail ?? '')))
    .filter((e): e is string => !!e);

  const situacao = String(ret.situacaoCadastral ?? '');
  const flag = lerSimNao(ret.obito);
  const falecido = flag === true || SITUACAO_FALECIDO.test(situacao);
  // "Não" só com informação positiva: a flag false ou uma situação conhecida na Receita.
  const obito: Obito = falecido ? 'sim' : flag === false || situacao ? 'nao' : 'nao_verificado';
  const obitoData = falecido
    ? (normalizarData(String(ret.dataObito ?? '')) ??
      (SITUACAO_FALECIDO.test(situacao)
        ? normalizarData(String(ret.dataSituacaoCadastral ?? ''))
        : null))
    : null;

  const parentes: Parente[] = lista(ret.parentescos)
    .map((p) => {
      const nome = textoOuNull(p.nome);
      if (!nome) return null;
      const f = lerSimNao(p.obito);
      return {
        nome,
        grau: textoOuNull(p.grauParentesco),
        obito: f === true ? 'sim' : f === false ? 'nao' : 'nao_verificado',
      } satisfies Parente;
    })
    .filter((p): p is Parente => !!p);

  return {
    fonte: 'directdata',
    encontrado: true,
    motivo: null,
    cpf: cpfDe(ret.cpf),
    nome: textoOuNull(ret.nome),
    situacaoReceita: textoOuNull(ret.situacaoCadastral),
    dataNascimento: normalizarData(String(ret.dataNascimento ?? '')),
    obito,
    obitoData,
    telefones,
    emails,
    parentes,
  };
}
