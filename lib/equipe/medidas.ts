/**
 * O cartão Equipe do Dashboard: cada pessoa é medida pelo trabalho do perfil
 * dela (achado 2 do teste de 22/12/2026). Antes todo mundo aparecia com
 * "0 de 16", até quem não liga para credor.
 *
 *   estagiário (e broker): credores trabalhados no período, contra a meta;
 *   gestão: vagas preenchidas nas pastas do próximo dia;
 *   jurídico: operações esperando parecer.
 *
 * Gestão e jurídico mostram sempre o agora. Puro: recebe o que a tela leu.
 */
import { recebeCredor } from '@/lib/auth/perfis';
import { hojeEmSaoPaulo } from '@/lib/datas';
import type { LinhaPasta, Pasta } from '@/lib/crm/pastas';
import { TAREFA } from '@/lib/fluxo/passagens';
import {
  passouDoPrazo,
  situacaoPessoa,
  type SituacaoPessoa,
  type TrabalhoPessoa,
} from '@/lib/painel/painel-dono';
import { contarVagas, proximaPasta } from '@/lib/prospeccao/distribuir';

export type PessoaAtiva = { id: string; nome: string | null; slug: string | null };

// ───────── Operações esperando parecer ─────────

export type TarefaLida = {
  operacao_id: string;
  destinatario_id: string | null;
  titulo: string;
  created_at: string;
};

/**
 * Desde quando a operação espera o parecer: a entrada na DD Jurídica ou a
 * última vez que ela foi mandada para este advogado (o envio e a resposta do
 * estagiário criam tarefa para ele). Sem nada disso, a última mudança nela.
 */
export function desdeQuandoEspera(
  op: { id: string; juridico_id: string | null; updated_at: string },
  entrouEm: string | undefined,
  tarefas: readonly TarefaLida[],
): string {
  const datas = tarefas
    .filter(
      (t) =>
        t.operacao_id === op.id &&
        t.destinatario_id === op.juridico_id &&
        (t.titulo.startsWith(TAREFA.parecerJuridico) ||
          t.titulo.startsWith(TAREFA.respostaAoJuridico)),
    )
    .map((t) => t.created_at);
  if (entrouEm) datas.push(entrouEm);
  if (datas.length === 0) return op.updated_at;
  return datas.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
}

/** Dias pelo calendário de Brasília: chegou ontem às 17h, hoje de manhã é "há 1 dia". */
export function diasNoCalendario(desde: string, agora: Date): number {
  const dia = (d: Date) => Date.parse(hojeEmSaoPaulo(d));
  return Math.max(0, Math.round((dia(agora) - dia(new Date(desde))) / 86400000));
}

/** "desde hoje", "há 1 dia", "há 3 dias". */
export function haQuantosDias(dias: number): string {
  return dias === 0 ? 'desde hoje' : `há ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

export type EsperaParecer = {
  qtd: number;
  /** "há 3 dias", ou "a mais antiga há 3 dias" quando são várias; null sem nenhuma. */
  espera: string | null;
  /** Passou do prazo da DD Jurídica. */
  atrasada: boolean;
};

export function resumirEspera(desdes: readonly string[], agora: Date): EsperaParecer {
  if (desdes.length === 0) return { qtd: 0, espera: null, atrasada: false };
  const dias = Math.max(...desdes.map((d) => diasNoCalendario(d, agora)));
  const uma = desdes.length === 1;
  return {
    qtd: desdes.length,
    espera:
      dias === 0
        ? uma
          ? 'chegou hoje'
          : 'chegaram hoje'
        : `${uma ? '' : 'a mais antiga '}${haQuantosDias(dias)}`,
    atrasada: passouDoPrazo('due_diligence_juridica', dias),
  };
}

/** "2 operações esperando parecer". */
export function fraseEsperando(qtd: number): string {
  if (qtd === 0) return 'Nenhuma operação esperando parecer';
  return `${qtd} ${qtd === 1 ? 'operação' : 'operações'} esperando parecer`;
}

// ───────── Linhas do cartão ─────────

export type MedidaEquipe =
  | {
      tipo: 'credores';
      /** Credores ativos na pasta agora. */
      naPasta: number;
      feitos: number;
      meta: number;
      situacao: SituacaoPessoa;
      /** Último movimento de hoje, "14:40". */
      ultimoHoje: string | null;
    }
  | {
      tipo: 'vagas';
      preenchidas: number;
      /** 0 = nenhum estagiário ativo. */
      total: number;
      /** "Pastas de amanhã (24/12)". */
      pasta: string;
    }
  | ({ tipo: 'parecer' } & EsperaParecer);

export type LinhaEquipe = {
  id: string;
  nome: string;
  medida: MedidaEquipe;
  /** Quem não é do jurídico mas é o advogado de alguma: "+ 1 operação esperando parecer". */
  tambemParecer: string | null;
};

/** Estagiários primeiro; quem não está aqui (conta desativada) vai para o fim. */
const ORDEM: Record<string, number> = { comercial: 0, gestao: 1, juridico: 2, broker: 3 };

const horaSP = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
});

/** A mesma conta do topo do Banco: novos de cada estagiário marcados para o próximo dia. */
function medidaDasVagas(
  pessoas: readonly PessoaAtiva[],
  credores: readonly LinhaPasta[],
  hoje: string,
): MedidaEquipe {
  const { dia, rotulo } = proximaPasta(hoje);
  const porPessoa = pessoas
    .filter((p) => recebeCredor(p.slug))
    .map(
      (p) =>
        credores.filter(
          (c) => c.dono_id === p.id && c.status === 'novo' && c.distribuido_para === dia,
        ).length,
    );
  return {
    tipo: 'vagas',
    ...contarVagas(porPessoa),
    pasta: `Pastas de ${rotulo.toLowerCase()} (${dia.slice(8, 10)}/${dia.slice(5, 7)})`,
  };
}

export function montarEquipe(p: {
  pastas: readonly Pasta[];
  pessoas: readonly PessoaAtiva[];
  /** Todos os credores (dono, etapa e dia), para contar as vagas. */
  credores: readonly LinhaPasta[];
  /** Trabalho de cada um no período escolhido e só hoje. */
  noPeriodo: Readonly<Record<string, TrabalhoPessoa>>;
  deHoje: Readonly<Record<string, TrabalhoPessoa>>;
  meta: number;
  /** Só as operações que estão com o advogado agora. */
  esperando: readonly { juridico_id: string | null; desde: string }[];
  hoje: string;
  agora: Date;
}): LinhaEquipe[] {
  const perfil = new Map(p.pessoas.map((x) => [x.id, x.slug]));
  const vagas = medidaDasVagas(p.pessoas, p.credores, p.hoje);

  return (
    p.pastas
      .filter((x) => x.chave !== 'todos' && x.chave !== 'sem-dono')
      // Admin nunca entra, mesmo com credor na pasta.
      .filter((x) => perfil.get(x.chave) !== 'admin')
      .map((x) => {
        const slug = perfil.get(x.chave) ?? null;
        const espera = resumirEspera(
          p.esperando.filter((o) => o.juridico_id === x.chave).map((o) => o.desde),
          p.agora,
        );
        const feitos = p.noPeriodo[x.chave]?.credores ?? 0;
        const ultimoHoje = p.deHoje[x.chave]?.ultimo ?? null;
        const medida: MedidaEquipe =
          slug === 'gestao'
            ? vagas
            : slug === 'juridico'
              ? { tipo: 'parecer', ...espera }
              : {
                  tipo: 'credores',
                  naPasta: x.ativos,
                  feitos,
                  meta: p.meta,
                  situacao: situacaoPessoa(ultimoHoje, p.agora),
                  ultimoHoje: ultimoHoje ? horaSP.format(new Date(ultimoHoje)) : null,
                };
        const linha: LinhaEquipe = {
          id: x.chave,
          nome: x.nome,
          medida,
          tambemParecer:
            slug && slug !== 'juridico' && espera.qtd > 0
              ? `+ ${fraseEsperando(espera.qtd)}`
              : null,
        };
        return { linha, ordem: ORDEM[slug ?? ''] ?? 9, feitos, naPasta: x.ativos };
      })
      // Entre estagiários, quem trabalhou mais no período primeiro; pasta vazia por
      // último. Gestão e jurídico ficam na ordem alfabética das pastas.
      .sort(
        (a, b) =>
          a.ordem - b.ordem ||
          (a.linha.medida.tipo === 'credores' ? b.feitos - a.feitos || b.naPasta - a.naPasta : 0),
      )
      .map((x) => x.linha)
  );
}
