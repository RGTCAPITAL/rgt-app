import { MAX_BYTES_DOCUMENTO, tipoPelosBytes } from '@/lib/documentos/arquivo';
import { TRF_DA_UF, type Consulta, type Uf } from './tipos';

/**
 * As certidões na Direct Data, em segundo plano: pedir cobra e devolve um
 * número; buscar a resposta com esse número é de graça. Só servidor.
 *
 * O CPF vai na URL (a API só aceita assim) e o endereço do PDF abre sem senha:
 * nenhuma URL daqui vai para o log.
 */

const HOST = 'apiv3.directd.com.br';
const BASE = `https://${HOST}/api`;
/** Preço de tabela de cada uma das cinco. */
export const CUSTO_CERTIDAO_BRL = 0.36;

const PEDIR_MAX_MS = 40_000;
/**
 * Quando a consulta falhou no órgão, a Direct Data segura a resposta por 15 s
 * (visto em 24/12/2026). Um prazo menor nunca ficaria sabendo da falha.
 */
const BUSCAR_MAX_MS = 35_000;
const BAIXAR_MAX_MS = 45_000;

export type DadosDoCredor = {
  /** 11 dígitos. */
  cpf: string;
  /** yyyy-mm-dd. */
  nascimento: string;
  uf: Uf;
};

/** O endereço e os campos de cada certidão. */
export function pedidoDe(
  consulta: Consulta,
  d: DadosDoCredor,
): { api: string; campos: Record<string, string> } {
  const trf = { CPF: d.cpf, REGIAO: TRF_DA_UF[d.uf] };
  switch (consulta) {
    case 'federal_civel':
      return { api: 'TribunalRegionalFederal', campos: { ...trf, TIPO: 'Cível' } };
    case 'federal_criminal':
      return { api: 'TribunalRegionalFederal', campos: { ...trf, TIPO: 'Criminal' } };
    case 'trabalhista':
      return { api: 'TSTCertidaoNegativaDebitosTrabalhistas', campos: { CPF: d.cpf } };
    case 'tributos_federais':
      return {
        api: 'CertidaoConjuntaDebitosPessoaFisica',
        campos: { CPF: d.cpf, DATANASCIMENTO: d.nascimento.split('-').reverse().join('/') },
      };
    case 'tributos_estaduais':
      return { api: 'CertidaoNegativaDebitos', campos: { CPF: d.cpf, UF: d.uf } };
  }
}

const cabecalho = () => ({ Authorization: `Bearer ${process.env.DIRECTD_TOKEN ?? ''}` });

type Meta = { resultado?: string; consultaUid?: string };
const metaDe = (j: unknown): Meta => (j as { metaDados?: Meta } | null)?.metaDados ?? {};
const nomeDoErro = (e: unknown) => (e instanceof Error ? e.name : 'erro');

export type RespostaPedido =
  | { tipo: 'aceito'; uid: string }
  /** Não cobrou: dado recusado, conta sem acesso ou fornecedor fora do ar. */
  | { tipo: 'recusado'; erro: string }
  /** A rede caiu no meio: pode ter cobrado. Nunca se repete sozinho. */
  | { tipo: 'incerto'; erro: string };

/** Um pedido só, sem nova tentativa: cada aceite é cobrado. Nunca lança. */
export async function pedir(consulta: Consulta, d: DadosDoCredor): Promise<RespostaPedido> {
  const { api, campos } = pedidoDe(consulta, d);
  const q = new URLSearchParams({ ...campos, GERARCOMPROVANTE: 'Habilitar', Async: 'habilitar' });
  try {
    const r = await fetch(`${BASE}/${api}?${q}`, {
      headers: cabecalho(),
      signal: AbortSignal.timeout(PEDIR_MAX_MS),
      cache: 'no-store',
    });
    const uid = metaDe(await r.json().catch(() => null)).consultaUid;
    if (r.ok)
      return uid
        ? { tipo: 'aceito', uid }
        : { tipo: 'incerto', erro: 'O pedido saiu, mas a resposta não veio. Tente de novo.' };
    if (r.status === 400)
      return { tipo: 'recusado', erro: 'O órgão recusou os dados. Confira o CPF e o nascimento.' };
    // 401 token, 403 saldo. Quem opera não resolve: o log diz qual dos dois.
    console.error('[certidoes] pedido recusado:', consulta, r.status);
    return {
      tipo: 'recusado',
      erro:
        r.status === 401 || r.status === 403
          ? 'A busca de certidões está sem acesso. Avise a gestão.'
          : 'O serviço de certidões está fora do ar. Tente de novo mais tarde.',
    };
  } catch (e) {
    console.error('[certidoes] pedido sem resposta:', consulta, nomeDoErro(e));
    return { tipo: 'incerto', erro: 'A conexão caiu no meio do pedido. Tente de novo.' };
  }
}

export type RespostaBusca =
  /** O órgão ainda está trabalhando. */
  | { tipo: 'esperando' }
  /** Não deu para perguntar (rede, fornecedor instável): não diz nada sobre o órgão. */
  | { tipo: 'sem_resposta' }
  | { tipo: 'pronta'; corpo: unknown }
  | { tipo: 'falhou'; erro: string };

/** Grátis. Nunca lança. */
export async function buscar(uid: string): Promise<RespostaBusca> {
  try {
    const r = await fetch(
      `${BASE}/Historico/ObterRetornoConsultaAsync?${new URLSearchParams({ ConsultaUid: uid })}`,
      { headers: cabecalho(), signal: AbortSignal.timeout(BUSCAR_MAX_MS), cache: 'no-store' },
    );
    if (r.status === 202) return { tipo: 'esperando' };
    const corpo: unknown = await r.json().catch(() => null);
    const resultado = metaDe(corpo).resultado ?? '';
    if (/processamento/i.test(resultado)) return { tipo: 'esperando' };
    if (r.ok && /^sucesso/i.test(resultado)) return { tipo: 'pronta', corpo };
    // Erro sem o formato deles é instabilidade, não a resposta do órgão.
    if (!resultado) return { tipo: 'sem_resposta' };
    return {
      tipo: 'falhou',
      erro: /manuten/i.test(resultado)
        ? 'O site do órgão está em manutenção. Tente de novo mais tarde.'
        : /n[aã]o\s+(foi\s+)?encontrad/i.test(resultado)
          ? 'O órgão não encontrou este CPF. Confira os dados do credor.'
          : 'O órgão não respondeu. Tente de novo.',
    };
  } catch {
    return { tipo: 'sem_resposta' };
  }
}

/** Só baixa do próprio fornecedor: o endereço vem de fora. */
export function enderecoConfiavel(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.host === HOST && !u.username;
  } catch {
    return false;
  }
}

export type Baixado =
  | { ok: true; bytes: Uint8Array }
  /** `definitivo`: tentar de novo não resolve. */
  | { ok: false; definitivo: boolean; erro: string };

/** O PDF original do órgão, conferido pelos bytes e pelo tamanho. Nunca lança. */
export async function baixarPdf(url: string): Promise<Baixado> {
  if (!enderecoConfiavel(url))
    return { ok: false, definitivo: true, erro: 'O endereço do PDF veio errado.' };
  try {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(BAIXAR_MAX_MS),
      cache: 'no-store',
      redirect: 'error',
    });
    if (!r.ok || !r.body)
      return { ok: false, definitivo: false, erro: `O PDF não abriu (HTTP ${r.status}).` };
    const partes: Uint8Array[] = [];
    let total = 0;
    const leitor = r.body.getReader();
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES_DOCUMENTO) {
        await leitor.cancel().catch(() => undefined);
        return { ok: false, definitivo: true, erro: 'O PDF passou de 20 MB.' };
      }
      partes.push(value);
    }
    const bytes = new Uint8Array(total);
    let pos = 0;
    for (const p of partes) {
      bytes.set(p, pos);
      pos += p.byteLength;
    }
    if (tipoPelosBytes(bytes) !== 'application/pdf')
      return { ok: false, definitivo: false, erro: 'O arquivo que veio não é um PDF.' };
    return { ok: true, bytes };
  } catch (e) {
    return { ok: false, definitivo: false, erro: `O PDF não baixou (${nomeDoErro(e)}).` };
  }
}
