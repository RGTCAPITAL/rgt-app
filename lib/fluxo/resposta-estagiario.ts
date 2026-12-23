/**
 * Caixa "Resposta do estagiário" no bloco "Análise jurídica" (achado 17 do
 * teste de 22/12/2026): o estagiário devolvia a operação com um texto e um
 * PDF, e a tela do advogado não mostrava nem um nem outro.
 *
 * Puro: recebe as tarefas e os documentos que a página da operação já carrega
 * e devolve o pedido original, a resposta e os arquivos que chegaram desde o
 * pedido. Nada novo é gravado:
 *
 *  - o pedido e a resposta moram na `descricao` das tarefas "Pedido do
 *    jurídico" e "Estagiário respondeu" (fluxo-actions.ts), no formato
 *    "<nome de quem escreveu>: <texto>";
 *  - o arquivo não fica ligado à resposta. Entra pela hora: tudo o que foi
 *    enviado depois do pedido, menos o que o próprio advogado subiu.
 *
 * A caixa só existe enquanto a tarefa "Estagiário respondeu" está aberta. Aprovo,
 * Não aprovo e um novo pedido fecham essa tarefa, e a caixa some sozinha.
 */
import { labelTipoDoc } from '@/lib/documentos-checklist';
import { TAREFA } from './passagens';

export type TarefaResp = {
  titulo: string;
  descricao: string | null;
  status: string;
  created_at: string;
  criado_por_id: string | null;
  criado_por: { nome: string | null } | null;
};

export type DocResp = {
  id: string;
  tipo: string;
  nome_original: string;
  storage_path: string;
  uploaded_at: string;
  uploaded_by: string | null;
  uploader: { nome: string | null } | null;
};

export type ArquivoResposta = {
  id: string;
  nome: string;
  /** Nome do tipo na tela, ex.: "Decisão Judicial". */
  tipo: string;
  storagePath: string;
  autor: string | null;
  quando: string;
};

export type RespostaEstagiario = {
  pedido: { texto: string; autor: string | null; quando: string; ehSeu: boolean } | null;
  resposta: { texto: string; autor: string | null; quando: string };
  arquivos: ArquivoResposta[];
};

const ABERTA = ['pendente', 'em_andamento'];

const DIA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * "22/12/2026 às 19:24", sempre no horário de Brasília. O fuso vai fixo
 * porque a página monta no servidor da Vercel, que roda em UTC.
 */
export function quandoBR(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${DIA.format(d)} às ${HORA.format(d)}`;
}

/**
 * Tira o "<nome>: " que o fluxo cola na frente do texto. Se o nome não bater
 * (pessoa sem nome no cadastro), tenta as palavras de reserva do fluxo; se
 * nada bater, devolve o texto inteiro.
 */
export function semAutor(descricao: string | null, autor: string | null): string {
  const d = (descricao ?? '').trim();
  if (autor && d.startsWith(`${autor}: `)) return d.slice(autor.length + 2).trim();
  const reserva = d.match(/^(jurídico|estagiário): /i);
  if (reserva) return d.slice(reserva[0].length).trim();
  return d;
}

const ms = (iso: string) => Date.parse(iso);

/** A mais recente primeiro, sem depender da ordem que veio do banco. */
const maisRecente = <T extends { created_at: string }>(xs: T[]): T | undefined =>
  [...xs].sort((a, b) => ms(b.created_at) - ms(a.created_at))[0];

export function montarRespostaEstagiario(
  tarefas: TarefaResp[],
  docs: DocResp[],
  /** Quem está vendo: o pedido aparece como "Seu pedido" para quem o fez. */
  voceId?: string | null,
): RespostaEstagiario | null {
  const resp = maisRecente(
    tarefas.filter(
      (t) => t.titulo.startsWith(TAREFA.respostaAoJuridico) && ABERTA.includes(t.status),
    ),
  );
  if (!resp) return null;

  // O pedido certo é o último feito antes desta resposta (com várias idas e
  // voltas, os mais antigos já foram respondidos).
  const ped = maisRecente(
    tarefas.filter(
      (t) =>
        t.titulo.startsWith(TAREFA.pedidoDoJuridico) && ms(t.created_at) <= ms(resp.created_at),
    ),
  );

  const arquivos: ArquivoResposta[] = ped
    ? docs
        .filter(
          (d) =>
            ms(d.uploaded_at) >= ms(ped.created_at) &&
            (!ped.criado_por_id || d.uploaded_by !== ped.criado_por_id),
        )
        .sort((a, b) => ms(a.uploaded_at) - ms(b.uploaded_at))
        .map((d) => ({
          id: d.id,
          nome: d.nome_original,
          tipo: labelTipoDoc(d.tipo),
          storagePath: d.storage_path,
          autor: d.uploader?.nome ?? null,
          quando: quandoBR(d.uploaded_at),
        }))
    : [];

  return {
    pedido: ped
      ? {
          texto: semAutor(ped.descricao, ped.criado_por?.nome ?? null),
          autor: ped.criado_por?.nome ?? null,
          quando: quandoBR(ped.created_at),
          ehSeu: !!voceId && ped.criado_por_id === voceId,
        }
      : null,
    resposta: {
      texto: semAutor(resp.descricao, resp.criado_por?.nome ?? null),
      autor: resp.criado_por?.nome ?? null,
      quando: quandoBR(resp.created_at),
    },
    arquivos,
  };
}
