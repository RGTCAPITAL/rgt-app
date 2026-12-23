/**
 * Linha do tempo do credor (pedido do Renato em 03/12/2026: "saber o clique que
 * o funcionário deu", com hora). Junta três fontes, sem copiar nada:
 *
 *   - lead_atividades (migration 061): recebeu, abriu, etapa, dono, dados;
 *   - whatsapp_mensagens: mensagens mandadas e recebidas;
 *   - tarefas: retornos agendados e concluídos.
 *
 * Puro: recebe as linhas e os nomes, devolve as frases do mais novo pro mais
 * velho. A tela só desenha.
 */

import { labelOrigem, labelStatus } from '@/lib/leads';
import { separarCargo } from '@/lib/crm/pastas';
import { TITULO_REGISTRO } from '@/lib/crm/registro-hoje';
import { fmtTelefone } from '@/lib/formatters';

export type AtividadeBruta = {
  tipo: 'recebeu' | 'abriu' | 'etapa' | 'dono' | 'dados';
  autor_id: string | null;
  de: string | null;
  para: string | null;
  detalhe: string | null;
  created_at: string;
};

export type MensagemBruta = {
  direcao: string;
  /** 'humano' | 'bot' | 'contato' */
  autor: string | null;
  autor_id: string | null;
  template_nome: string | null;
  created_at: string;
};

export type TarefaBruta = {
  titulo: string;
  prazo: string | null;
  criado_por_id: string | null;
  created_at: string;
  concluida_em: string | null;
  concluida_por_id: string | null;
  status?: string;
};

export type TipoItem = AtividadeBruta['tipo'] | 'mensagem' | 'retorno';

export type ItemHistorico = {
  quando: string;
  tipo: TipoItem;
  texto: string;
  /** Segunda linha, menor (motivo, telefone, título do retorno…). */
  detalhe: string | null;
};

const brl = (v: string | null) =>
  v === null || v === '' || Number.isNaN(Number(v))
    ? null
    : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function montarHistorico(fontes: {
  atividades: readonly AtividadeBruta[];
  mensagens: readonly MensagemBruta[];
  tarefas: readonly TarefaBruta[];
  /** id do usuário → nome (com ou sem cargo entre parênteses). */
  nomes: Readonly<Record<string, string | null>>;
}): ItemHistorico[] {
  const { nomes } = fontes;
  const quem = (id: string | null) => {
    if (!id) return 'O sistema';
    const n = nomes[id];
    return n ? separarCargo(n).nome : 'Alguém da equipe';
  };
  const pasta = (id: string | null) => (id ? `pasta de ${quem(id)}` : 'sem dono');

  const itens: ItemHistorico[] = [];
  const add = (quando: string, tipo: TipoItem, texto: string, detalhe: string | null = null) =>
    itens.push({ quando, tipo, texto, detalhe });

  for (const a of fontes.atividades) {
    const autor = quem(a.autor_id);
    switch (a.tipo) {
      case 'recebeu': {
        if (a.detalhe === 'antes_do_historico') {
          add(a.created_at, a.tipo, 'Entrou no CRM antes do histórico começar', pasta(a.para));
        } else if (a.detalhe === 'distribuido') {
          add(
            a.created_at,
            a.tipo,
            `${autor} mandou pra ${pasta(a.para)}`,
            'Distribuído do Banco de processos',
          );
        } else if (!a.autor_id) {
          const origem = a.detalhe ? labelOrigem(a.detalhe) : null;
          add(
            a.created_at,
            a.tipo,
            'Chegou no CRM sozinho',
            origem ? `Origem: ${origem} · ${pasta(a.para)}` : pasta(a.para),
          );
        } else {
          const daPasta = a.para && a.para !== a.autor_id ? ` pra ${pasta(a.para)}` : '';
          add(a.created_at, a.tipo, `${autor} cadastrou o credor${daPasta}`);
        }
        break;
      }
      case 'abriu':
        add(a.created_at, a.tipo, `${autor} abriu`);
        break;
      case 'etapa':
        add(
          a.created_at,
          a.tipo,
          `${autor} mudou de ${labelStatus(a.de ?? '')} pra ${labelStatus(a.para ?? '')}`,
          a.detalhe ? `Motivo: ${a.detalhe}` : null,
        );
        break;
      case 'dono': {
        const motivo = a.detalhe ? `Motivo: ${a.detalhe}` : null;
        if (!a.de) add(a.created_at, a.tipo, `${autor} deu o credor pra ${quem(a.para)}`, motivo);
        else if (!a.para)
          add(a.created_at, a.tipo, `${autor} tirou o credor de ${quem(a.de)}`, motivo);
        else
          add(a.created_at, a.tipo, `${autor} passou de ${quem(a.de)} pra ${quem(a.para)}`, motivo);
        break;
      }
      case 'dados': {
        if (a.detalhe === 'proposta') {
          const valor = brl(a.para);
          add(
            a.created_at,
            a.tipo,
            valor
              ? `${autor} colocou a proposta em ${valor}`
              : `${autor} tirou o valor da proposta`,
            brl(a.de) ? `Antes: ${brl(a.de)}` : null,
          );
        } else {
          const email = a.detalhe === 'email';
          const campo = email ? 'o e-mail' : 'o telefone';
          const v = (x: string) => (email ? x : fmtTelefone(x));
          if (!a.de) add(a.created_at, a.tipo, `${autor} achou ${campo}`, a.para && v(a.para));
          else if (!a.para) add(a.created_at, a.tipo, `${autor} apagou ${campo}`, `Era ${v(a.de)}`);
          else add(a.created_at, a.tipo, `${autor} trocou ${campo}`, `${v(a.de)} → ${v(a.para)}`);
        }
        break;
      }
    }
  }

  for (const m of fontes.mensagens) {
    if (m.direcao === 'entrada') {
      add(m.created_at, 'mensagem', 'O credor respondeu no WhatsApp');
    } else {
      const autor = m.autor === 'bot' ? 'O robô' : quem(m.autor_id);
      add(
        m.created_at,
        'mensagem',
        `${autor} mandou mensagem no WhatsApp`,
        m.template_nome ? `Modelo: ${m.template_nome}` : null,
      );
    }
  }

  for (const t of fontes.tarefas) {
    const cancelada = t.status === 'cancelada' ? ' · cancelado' : '';
    // O "Respondeu" da tela Hoje: registro do contato, não um retorno.
    if (t.criado_por_id && t.titulo === TITULO_REGISTRO.respondeu) {
      add(
        t.created_at,
        'retorno',
        'O credor respondeu',
        `Registrado por ${quem(t.criado_por_id)}${cancelada}`,
      );
      continue;
    }
    add(
      t.created_at,
      'retorno',
      t.criado_por_id ? `${quem(t.criado_por_id)} agendou retorno` : 'O sistema criou uma tarefa',
      (t.prazo ? `${t.titulo} · ${ddmm(t.prazo)}` : t.titulo) + cancelada,
    );
    if (t.concluida_em) {
      add(t.concluida_em, 'retorno', `${quem(t.concluida_por_id)} concluiu o retorno`, t.titulo);
    }
  }

  // sort é estável: no mesmo instante, fica a ordem em que as linhas chegaram.
  return itens.sort((a, b) => b.quando.localeCompare(a.quando));
}

/** Ids de usuário citados nas fontes, pra buscar os nomes de uma vez. */
export function idsCitados(fontes: {
  atividades: readonly AtividadeBruta[];
  mensagens: readonly MensagemBruta[];
  tarefas: readonly TarefaBruta[];
}): string[] {
  const ids = new Set<string>();
  const pega = (id: string | null) => id && ids.add(id);
  for (const a of fontes.atividades) {
    pega(a.autor_id);
    if (a.tipo === 'dono' || a.tipo === 'recebeu') {
      pega(a.de);
      pega(a.para);
    }
  }
  for (const m of fontes.mensagens) pega(m.autor_id);
  for (const t of fontes.tarefas) {
    pega(t.criado_por_id);
    pega(t.concluida_por_id);
  }
  return [...ids];
}
