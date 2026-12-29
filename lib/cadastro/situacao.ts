import { juntar, type Campos, type Entrada, type Leitura, type Proposta } from './juntar';
import { SEM_RESPOSTA } from './ler-documento';
import { LINHAS, leituraIASchema, type LeituraIA, type Linha } from './schema';

/**
 * Em que pé está cada arquivo do credor, e o que a tela recebe. Sem banco. Só
 * servidor: a tela importa daqui os tipos e mais nada.
 */

/** Passou disso em "lendo": o servidor caiu no meio. */
export const LENDO_VALE_MS = 3 * 60_000;
/** Com duas falhas, para de tentar: a pessoa envia outro arquivo. */
export const MAX_TENTATIVAS = 2;

export const VOLTA_AMANHA = 'A IA volta amanhã. Hoje, preencha à mão.';
export const NAO_COMECOU = 'Não deu para começar a leitura. Tente de novo.';
const DESISTIU = 'Não deu para ler este arquivo. Envie outra foto ou um print.';

/** Um documento da operação, da tabela `documentos`. */
export type Documento = { id: string; tipo: string; storage_path: string; uploaded_at: string };

/** A linha de `documento_leituras`. */
export type LinhaLeitura = {
  documento_id: string;
  status: 'lendo' | 'pronto' | 'erro';
  resultado: unknown;
  escaneado: boolean;
  erro: string | null;
  custo_usd: number | string;
  tentativas: number;
  lido_em: string;
};
/** Pelo id do documento. Quem não está aqui nunca foi lido. */
export type Linhas = ReadonlyMap<string, LinhaLeitura>;

/** O que a faixa "Preencher com IA" precisa saber. */
export type SituacaoIA = {
  /** Há arquivo que a IA lê. Sem isto a faixa não aparece. */
  temArquivo: boolean;
  /** Arquivos que o próximo clique manda ler. */
  novos: number;
  /** Arquivos sendo lidos agora, por esta pessoa ou por outra. */
  lendo: number;
  /** Arquivos já lidos: o clique traz a proposta de volta sem ler de novo. */
  prontos: number;
  /** O que mostrar no lugar do botão até amanhã. null = pode ler. */
  limite: string | null;
};

/** Um arquivo que a IA não conseguiu ler. */
export type Falha = {
  /** O arquivo, para o "Ver". null = não é culpa do arquivo. */
  documentoId: string | null;
  texto: string;
};

/**
 * Os arquivos que a IA lê: as linhas certas, e só o que está na pasta desta
 * operação. A leitura usa a chave do servidor, e o caminho gravado pode ter sido
 * escrito à mão por um login comum: sem isto, daria para ler o arquivo de outra.
 */
export function documentosQueALe<D extends Documento>(
  operacaoId: string,
  documentos: readonly D[],
): D[] {
  const prefixo = `${operacaoId}/`;
  return documentos.filter(
    (d) =>
      (LINHAS as readonly string[]).includes(d.tipo) &&
      d.storage_path.startsWith(prefixo) &&
      /^[^/\\%]+$/.test(d.storage_path.slice(prefixo.length)),
  );
}

/** "novo" = o próximo clique lê: nunca foi lido, ou falhou uma vez. */
export function situacaoDoArquivo(
  l: LinhaLeitura | undefined,
  agora = Date.now(),
): 'novo' | 'lendo' | 'pronto' | 'falhou' {
  if (!l) return 'novo';
  if (l.status === 'pronto') return 'pronto';
  if (l.status === 'lendo' && agora - Date.parse(l.lido_em) <= LENDO_VALE_MS) return 'lendo';
  return l.tentativas < MAX_TENTATIVAS ? 'novo' : 'falhou';
}

export function contar(documentos: readonly Documento[], linhas: Linhas, agora = Date.now()) {
  const pes = documentos.map((d) => situacaoDoArquivo(linhas.get(d.id), agora));
  const quantos = (qual: (typeof pes)[number]) => pes.filter((p) => p === qual).length;
  return {
    temArquivo: documentos.length > 0,
    novos: quantos('novo'),
    lendo: quantos('lendo'),
    prontos: quantos('pronto'),
  };
}

const NOME_DA_LINHA: Record<Linha, string> = {
  rg: 'Documento de identificação',
  certidao_nascimento: 'Certidão',
  certidao_casamento: 'Certidão',
  comprovante_residencia: 'Comprovante de residência',
  comprovante_bancario: 'Comprovante do banco',
};
const nomeDaLinha = (tipo: string) => NOME_DA_LINHA[tipo as Linha];

/** A leitura pronta, no formato de juntar(). null = não foi lido, ou o formato mudou. */
export function leituraDe(d: Documento, l: LinhaLeitura | undefined): Leitura | null {
  const lido = l?.status === 'pronto' ? leituraIASchema.safeParse(l.resultado).data : undefined;
  return lido
    ? {
        documentoId: d.id,
        linha: d.tipo as Linha,
        escaneado: l!.escaneado,
        resultado: lido,
      }
    : null;
}

/** Para juntar.ts, arquivo que não foi lido é papel ilegível. */
const NAO_LIDO: LeituraIA = {
  tipo: 'outro',
  legivel: false,
  lado: 'os_dois',
  ano_emissao: '',
  anotacoes: [],
  pessoas: [],
  itens: [],
  enderecos: [],
  contas: [],
};

/**
 * Tudo o que a tela recebe da leitura: a proposta de juntar() e, à parte, os
 * arquivos que falharam. O arquivo que a IA não leu também entra na conta: sem
 * ele, uma certidão com o verso por ler viraria "casado".
 */
export function montarProposta(e: {
  /** Do mais antigo para o mais novo. */
  documentos: readonly Documento[];
  linhas: Linhas;
  operacao: Entrada['operacao'];
  gravado: Campos;
  aoAbrir?: Campos;
  formulario: Campos;
  hoje: string;
}): { proposta: Proposta; falhas: Falha[] } {
  const lidas: Leitura[] = [];
  const naoLidas: Leitura[] = [];
  for (const d of e.documentos) {
    const lida = leituraDe(d, e.linhas.get(d.id));
    if (lida) lidas.push(lida);
    else
      naoLidas.push({
        documentoId: d.id,
        linha: d.tipo as Linha,
        escaneado: false,
        resultado: NAO_LIDO,
      });
  }
  const { avisos, ...proposta } = juntar({
    // Por último: juntar() guarda o primeiro de dois avisos iguais, e o da IA vale mais.
    leituras: [...lidas, ...naoLidas],
    operacao: e.operacao,
    gravado: e.gravado,
    aoAbrir: e.aoAbrir,
    formulario: e.formulario,
    hoje: e.hoje,
  });

  const semLer = new Set(naoLidas.map((l) => l.documentoId));
  const doArquivo = (id: string) => e.documentos.find((d) => d.id === id)!;
  // juntar() só avisa quando algum campo da linha ficou vazio: a falha segue a mesma regra.
  const linhasComFalta = new Set(
    avisos
      .filter((a) => semLer.has(a.documentoId))
      .map((a) => nomeDaLinha(doArquivo(a.documentoId).tipo)),
  );
  const falhas = e.documentos
    .filter((d) => semLer.has(d.id) && linhasComFalta.has(nomeDaLinha(d.tipo)))
    .filter((d) => {
      const l = e.linhas.get(d.id);
      // Depois da falha chegou um arquivo bom na mesma linha: está resolvido.
      const refeito = lidas.some(
        (b) =>
          NOME_DA_LINHA[b.linha] === nomeDaLinha(d.tipo) &&
          b.resultado.legivel &&
          b.resultado.tipo !== 'outro' &&
          Date.parse(doArquivo(b.documentoId).uploaded_at) > Date.parse(l?.lido_em ?? ''),
      );
      return l !== undefined && !refeito;
    })
    .map((d) => falhaDe(d, e.linhas.get(d.id)!));
  return {
    proposta: { ...proposta, avisos: avisos.filter((a) => !semLer.has(a.documentoId)) },
    falhas: falhas.filter((f, i) => falhas.findIndex((o) => o.texto === f.texto) === i),
  };
}

function falhaDe(d: Documento, l: LinhaLeitura): Falha {
  // Sem motivo gravado: o servidor caiu no meio.
  const motivo = l.erro ?? SEM_RESPOSTA;
  const daIA = [SEM_RESPOSTA, NAO_COMECOU, VOLTA_AMANHA].includes(motivo);
  if (daIA && l.tentativas < MAX_TENTATIVAS && l.status !== 'pronto')
    return { documentoId: null, texto: motivo };
  const texto = daIA ? DESISTIU : motivo;
  return {
    documentoId: d.id,
    texto: `${nomeDaLinha(d.tipo)}: ${texto.charAt(0).toLowerCase()}${texto.slice(1)}`,
  };
}
