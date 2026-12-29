/**
 * Resumo de um funcionário (pedido do Mateo, 07/12/2026): o Renato clica na
 * pessoa no Dashboard e vê o que ela anda fazendo, o que tem pendente e os
 * valores que estão com ela, em vez de cair no kanban do CRM.
 *
 * Puro: recebe as linhas já lidas do banco e devolve números, pendências e
 * linha do tempo. A tela só desenha.
 */
import { somarDias, hojeEmSaoPaulo } from '@/lib/datas';
import { labelStatus } from '@/lib/leads';
import { labelEtapa } from '@/lib/workflow';

const EM_CONVERSA = new Set(['em_contato', 'qualificado', 'proposta_enviada']);
const ENCERRADAS = new Set(['finalizada', 'cancelada']);
/** Credor em conversa sem mudar de etapa há mais que isso aparece como parado. */
export const DIAS_PARADO = 14;
/** Janela da linha do tempo e das barras. */
export const DIAS_ATIVIDADE = 7;

const num = (v: number | string | null | undefined) => Number(v) || 0;
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });
const nomeCredor = (n: string | null | undefined) => n?.trim() || 'credor sem nome';

// ───────── Números ─────────

export type CredorDaPasta = {
  id: string;
  nome: string | null;
  status: string;
  valor_processo: number | string | null;
  valor_proposta_indicativa: number | string | null;
  /** Desde quando está nessa etapa. */
  status_desde: string | null;
  distribuido_para: string | null;
  telefone: string | null;
  email: string | null;
};

export type OperacaoDaPessoa = {
  id: string;
  cedente_nome: string | null;
  etapa_atual: string;
  valor_total: number | string | null;
};

export type Numeros = {
  /** Na pasta, sem os perdidos. */
  credores: number;
  valorProcessos: number;
  emConversa: number;
  /** Proposta indicativa dos que estão em conversa. */
  valorPropostas: number;
  ganhos: number;
  perdidos: number;
  opsAbertas: number;
  valorOps: number;
};

export function numerosDaPessoa(
  credores: readonly CredorDaPasta[],
  operacoes: readonly OperacaoDaPessoa[],
): Numeros {
  const n: Numeros = {
    credores: 0,
    valorProcessos: 0,
    emConversa: 0,
    valorPropostas: 0,
    ganhos: 0,
    perdidos: 0,
    opsAbertas: 0,
    valorOps: 0,
  };
  for (const c of credores) {
    if (c.status === 'perdido') {
      n.perdidos++;
      continue;
    }
    n.credores++;
    n.valorProcessos += num(c.valor_processo);
    if (c.status === 'ganho') n.ganhos++;
    if (EM_CONVERSA.has(c.status)) {
      n.emConversa++;
      n.valorPropostas += num(c.valor_proposta_indicativa);
    }
  }
  for (const o of operacoes) {
    if (ENCERRADAS.has(o.etapa_atual)) continue;
    n.opsAbertas++;
    n.valorOps += num(o.valor_total);
  }
  return n;
}

// ───────── Pendências ─────────

export type TarefaAberta = {
  id: string;
  titulo: string;
  prazo: string | null;
  lead_id: string | null;
  operacao_id: string | null;
  /** Quem agendou: retorno de credor tem; tarefa automática de regra não. */
  criado_por_id: string | null;
  credor: string | null;
  operacao: string | null;
};

export type Pendencia = {
  texto: string;
  detalhe: string | null;
  href: string;
  /** atrasado: vermelho · hoje/atencao: âmbar · normal: cinza. */
  nivel: 'atrasado' | 'hoje' | 'atencao' | 'normal';
};

const ORDEM_NIVEL: Record<Pendencia['nivel'], number> = {
  atrasado: 0,
  hoje: 1,
  atencao: 2,
  normal: 3,
};

/**
 * O que está esperando a pessoa, do mais urgente pro menos: tarefa atrasada,
 * tarefa de hoje, credores novos sem primeiro contato, credores parados,
 * operações que estão na mão dela, tarefas com prazo adiante.
 */
export function pendenciasDaPessoa(p: {
  pessoaId: string;
  hoje: string;
  credores: readonly CredorDaPasta[];
  tarefas: readonly TarefaAberta[];
  /** Operações abertas em que ela é a responsável pelo passo atual. */
  operacoesNaMao: readonly OperacaoDaPessoa[];
}): Pendencia[] {
  const out: Pendencia[] = [];
  const pasta = `/crm?dono=${p.pessoaId}`;

  for (const t of p.tarefas) {
    const retorno = !!(t.lead_id && t.criado_por_id);
    const nome = t.credor ? nomeCredor(t.credor) : t.operacao;
    // Muita tarefa automática já traz o nome no título ("Parecer jurídico: X");
    // repetir embaixo só polui.
    const sobre = nome && !t.titulo.includes(nome) ? nome : null;
    const nivel: Pendencia['nivel'] = !t.prazo
      ? 'normal'
      : t.prazo < p.hoje
        ? 'atrasado'
        : t.prazo === p.hoje
          ? 'hoje'
          : 'normal';
    out.push({
      texto: `${retorno ? 'Retorno: ' : ''}${t.titulo}`,
      detalhe:
        [
          sobre,
          !t.prazo
            ? null
            : nivel === 'atrasado'
              ? `atrasado desde ${ddmm(t.prazo)}`
              : nivel === 'hoje'
                ? 'vence hoje'
                : `até ${ddmm(t.prazo)}`,
        ]
          .filter(Boolean)
          .join(' · ') || null,
      href: t.lead_id
        ? `/crm?lead=${t.lead_id}`
        : t.operacao_id
          ? `/operacoes/${t.operacao_id}`
          : '/tarefas',
      nivel,
    });
  }

  // Novos que já chegaram (não os agendados pra outro dia).
  const novos = p.credores.filter(
    (c) => c.status === 'novo' && !(c.distribuido_para && c.distribuido_para > p.hoje),
  );
  if (novos.length) {
    const semContato = novos.filter((c) => !c.telefone && !c.email).length;
    out.push({
      texto: `${novos.length} ${novos.length === 1 ? 'credor novo esperando' : 'credores novos esperando'} o primeiro contato`,
      detalhe: semContato ? `${semContato} ainda sem telefone nem e-mail` : null,
      href: pasta,
      nivel: 'atencao',
    });
  }

  const limite = somarDias(p.hoje, -DIAS_PARADO);
  const parados = p.credores.filter(
    (c) =>
      EM_CONVERSA.has(c.status) &&
      c.status_desde &&
      hojeEmSaoPaulo(new Date(c.status_desde)) < limite,
  );
  if (parados.length) {
    out.push({
      texto: `${parados.length} ${parados.length === 1 ? 'credor parado' : 'credores parados'} há mais de ${DIAS_PARADO} dias na mesma etapa`,
      detalhe:
        parados
          .slice(0, 3)
          .map((c) => `${nomeCredor(c.nome)} (${labelStatus(c.status)})`)
          .join(', ') + (parados.length > 3 ? '…' : ''),
      href: pasta,
      nivel: 'atencao',
    });
  }

  for (const o of p.operacoesNaMao) {
    if (ENCERRADAS.has(o.etapa_atual)) continue;
    out.push({
      texto: `Operação esperando: ${o.cedente_nome?.trim() || 'sem cedente'}`,
      detalhe: labelEtapa(o.etapa_atual),
      href: `/operacoes/${o.id}`,
      nivel: 'normal',
    });
  }

  // Estável: dentro do mesmo nível, mantém a ordem acima.
  return out
    .map((x, i) => ({ x, i }))
    .sort((a, b) => ORDEM_NIVEL[a.x.nivel] - ORDEM_NIVEL[b.x.nivel] || a.i - b.i)
    .map(({ x }) => x);
}

// ───────── O que fez ─────────

export type AtividadeDaPessoa = {
  tipo: 'recebeu' | 'abriu' | 'etapa' | 'dono' | 'dados';
  autor_id: string | null;
  de: string | null;
  para: string | null;
  detalhe: string | null;
  created_at: string;
  lead_id: string;
  credor: string | null;
};
export type MensagemDaPessoa = {
  created_at: string;
  lead_id: string | null;
  credor: string | null;
};
export type PassoDaPessoa = {
  etapa: string;
  entrou_em: string;
  operacao_id: string;
  cedente: string | null;
};
export type ParecerDaPessoa = {
  tipo: string;
  decisao: string;
  created_at: string;
  operacao_id: string;
  cedente: string | null;
};

export type ItemLinha = {
  quando: string;
  texto: string;
  detalhe: string | null;
  href: string | null;
  /** Quantas ações conta pro gráfico (mensagens agrupadas contam todas). */
  acoes: number;
  /** Feito pela pessoa (conta no gráfico) ou feito pra ela (recebeu credor). */
  dela: boolean;
};

const PARECER: Record<string, string> = {
  juridico: 'jurídico',
  fiscal: 'fiscal',
  investimento: 'de investimento',
};

/**
 * Linha do tempo da pessoa, do mais novo pro mais velho. Mensagens de
 * WhatsApp viram uma linha por credor por dia ("mandou 4 mensagens pra X"):
 * uma por mensagem afogaria o resto.
 */
export function linhaDoTempo(p: {
  pessoaId: string;
  atividades: readonly AtividadeDaPessoa[];
  mensagens: readonly MensagemDaPessoa[];
  passos: readonly PassoDaPessoa[];
  pareceres: readonly ParecerDaPessoa[];
  /** id do usuário → nome curto, pra "recebeu de Beatriz". */
  nomes: Readonly<Record<string, string>>;
}): ItemLinha[] {
  const itens: ItemLinha[] = [];
  const quem = (id: string | null) => (id ? (p.nomes[id] ?? 'alguém da equipe') : 'o sistema');

  for (const a of p.atividades) {
    const credor = nomeCredor(a.credor);
    const href = `/crm?lead=${a.lead_id}`;
    const add = (texto: string, detalhe: string | null = null, dela = true) =>
      itens.push({ quando: a.created_at, texto, detalhe, href, acoes: dela ? 1 : 0, dela });

    switch (a.tipo) {
      case 'recebeu':
        if (a.autor_id === p.pessoaId) add(`Cadastrou ${credor}`);
        else if (a.para === p.pessoaId)
          add(
            `Recebeu ${credor}`,
            a.detalhe === 'distribuido'
              ? `Distribuído por ${quem(a.autor_id)}`
              : a.autor_id
                ? `Mandado por ${quem(a.autor_id)}`
                : 'Chegou sozinho pelo robô',
            false,
          );
        break;
      case 'abriu':
        add(`Abriu ${credor}`);
        break;
      case 'etapa':
        add(
          // "Ganho" é a operação nascendo, antes de o credor aceitar.
          a.para === 'ganho'
            ? `Abriu a operação de ${credor}`
            : `Mudou ${credor} pra ${labelStatus(a.para ?? '')}`,
          a.de
            ? `Estava em ${labelStatus(a.de)}${a.detalhe ? ` · Motivo: ${a.detalhe}` : ''}`
            : null,
        );
        break;
      case 'dono':
        if (a.autor_id === p.pessoaId)
          add(
            a.para ? `Passou ${credor} pra ${quem(a.para)}` : `Tirou o dono de ${credor}`,
            a.detalhe ? `Motivo: ${a.detalhe}` : null,
          );
        else if (a.para === p.pessoaId)
          add(`Recebeu ${credor}`, `Passado por ${quem(a.autor_id)}`, false);
        else if (a.de === p.pessoaId)
          add(
            `Perdeu ${credor}`,
            `Tirado por ${quem(a.autor_id)}${a.detalhe ? ` · Motivo: ${a.detalhe}` : ''}`,
            false,
          );
        break;
      case 'dados':
        if (a.detalhe === 'proposta') {
          const v = a.para !== null && a.para !== '' ? num(a.para) : null;
          add(
            v !== null
              ? `Colocou a proposta de ${credor} em ${brl(v)}`
              : `Tirou a proposta de ${credor}`,
          );
        } else {
          const campo = a.detalhe === 'email' ? 'o e-mail' : 'o telefone';
          add(
            !a.de
              ? `Achou ${campo} de ${credor}`
              : !a.para
                ? `Apagou ${campo} de ${credor}`
                : `Trocou ${campo} de ${credor}`,
          );
        }
        break;
    }
  }

  // Mensagens: uma linha por credor por dia.
  const grupos = new Map<string, { ultima: string; n: number; m: MensagemDaPessoa }>();
  for (const m of p.mensagens) {
    const chave = `${hojeEmSaoPaulo(new Date(m.created_at))}|${m.lead_id ?? ''}`;
    const g = grupos.get(chave);
    if (!g) grupos.set(chave, { ultima: m.created_at, n: 1, m });
    else {
      g.n++;
      if (m.created_at > g.ultima) g.ultima = m.created_at;
    }
  }
  for (const { ultima, n, m } of grupos.values()) {
    itens.push({
      quando: ultima,
      texto: `Mandou ${n === 1 ? '1 mensagem' : `${n} mensagens`} no WhatsApp pra ${nomeCredor(m.credor)}`,
      detalhe: null,
      href: m.lead_id ? `/crm?lead=${m.lead_id}` : '/conversas',
      acoes: n,
      dela: true,
    });
  }

  for (const s of p.passos) {
    itens.push({
      quando: s.entrou_em,
      texto: `Passou a operação de ${s.cedente?.trim() || 'cedente sem nome'} pra ${labelEtapa(s.etapa)}`,
      detalhe: null,
      href: `/operacoes/${s.operacao_id}`,
      acoes: 1,
      dela: true,
    });
  }

  for (const r of p.pareceres) {
    itens.push({
      quando: r.created_at,
      texto: `Deu parecer ${PARECER[r.tipo] ?? r.tipo} na operação de ${r.cedente?.trim() || 'cedente sem nome'}`,
      detalhe:
        r.decisao === 'aprovado' ? 'Aprovado' : r.decisao === 'reprovado' ? 'Reprovado' : r.decisao,
      href: `/operacoes/${r.operacao_id}`,
      acoes: 1,
      dela: true,
    });
  }

  return itens.sort((a, b) => b.quando.localeCompare(a.quando));
}

/** Ações da pessoa por dia, dos últimos DIAS_ATIVIDADE dias (hoje por último). */
export function acoesPorDia(
  itens: readonly ItemLinha[],
  hoje: string,
): { dia: string; acoes: number }[] {
  const dias = Array.from({ length: DIAS_ATIVIDADE }, (_, i) =>
    somarDias(hoje, i - (DIAS_ATIVIDADE - 1)),
  );
  const conta = new Map(dias.map((d) => [d, 0]));
  for (const it of itens) {
    if (!it.dela) continue;
    const d = hojeEmSaoPaulo(new Date(it.quando));
    if (conta.has(d)) conta.set(d, conta.get(d)! + it.acoes);
  }
  return dias.map((dia) => ({ dia, acoes: conta.get(dia)! }));
}

const horaSP = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
});

/** "hoje às 18:15", "ontem às 09:02", "03/12 às 14:40". */
export function quandoFoi(iso: string, hoje: string): string {
  const dia = hojeEmSaoPaulo(new Date(iso));
  const hora = horaSP.format(new Date(iso));
  if (dia === hoje) return `hoje às ${hora}`;
  if (dia === somarDias(hoje, -1)) return `ontem às ${hora}`;
  return `${ddmm(dia)} às ${hora}`;
}
