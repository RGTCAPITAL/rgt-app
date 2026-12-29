import { nomeLegivel } from '@/lib/whatsapp/filtros-conversas';
import type { AutorMensagem, ConversaResumo } from '@/lib/whatsapp/conversas';
import type { DadosColetados } from '@/lib/whatsapp/robo/schema';
import type { OperacaoDaFase } from '@/lib/crm/checklist-fase';

export type ConversaLinha = Omit<ConversaResumo, 'ultima'> & {
  telefone: string;
  nome_perfil: string | null;
  janela_expira_em: string | null;
  pausado_motivo: string | null;
  dados_coletados: DadosColetados | null;
  lead: {
    id: string;
    nome: string;
    dono_id: string | null;
    /** Etapa no CRM (filtro "Etapa do credor"). */
    status: string;
    /** Busca por número do processo na lista. */
    numero_processo: string | null;
    dono: { nome: string | null } | null;
  } | null;
  /** O telefone pediu pra sair (whatsapp_optout). */
  optout: boolean;
  /** Prévia na lista. Nula em conversa criada sem mensagem ainda. */
  ultima: { autor: AutorMensagem; conteudo: string | null; tipo: string } | null;
};

export type MensagemLinha = {
  id: string;
  direcao: 'entrada' | 'saida';
  autor: AutorMensagem;
  conteudo: string | null;
  tipo: string;
  template_nome: string | null;
  status_entrega: string | null;
  created_at: string;
  autor_usuario: { nome: string | null } | null;
};

/** A operação do credor: o que o checklist lê e o que o resumo mostra. */
export type OperacaoAberta = OperacaoDaFase & {
  valor_total: number | string | null;
  numero_processo: string | null;
  tribunal: string | null;
  ente_devedor: { nome: string } | null;
};

/** Painel da direita: o credor da conversa aberta, como está no CRM. */
export type CredorContexto = {
  id: string;
  nome: string;
  status: string;
  status_desde: string | null;
  origem: string;
  numero_processo: string | null;
  ente_devedor: string | null;
  valor_processo: number | null;
  valor_proposta_indicativa: number | null;
  operacao_id: string | null;
  /** Nula sem operação, ou se ela é de outra pessoa. */
  operacao: OperacaoAberta | null;
  /** Retornos em aberto (tarefas pendentes do credor). */
  retornos: { id: string; titulo: string; prazo: string | null }[];
  processo: {
    tribunal: string | null;
    natureza_credito: string | null;
    vencimento_ano: number | null;
  } | null;
};

/** Nome do CRM ou do perfil do WhatsApp, em Title Case quando veio todo em maiúsculas. */
export function nomeDaConversa(c: Pick<ConversaLinha, 'lead' | 'nome_perfil' | 'telefone'>) {
  return nomeLegivel(c.lead?.nome ?? c.nome_perfil);
}
