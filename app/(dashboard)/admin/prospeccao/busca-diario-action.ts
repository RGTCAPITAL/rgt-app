'use server';

import { createClient } from '@/lib/supabase/server';
import { exigirPerfil } from '@/lib/auth/roles';
import { comDiarioSoMeu } from '@/lib/conferencia/vez';
import { consultarPagina } from '@/lib/djen/client';
import { consolidarProcesso, peritosCitados } from '@/lib/djen/consolidar';
import { classificarDevedor } from '@/lib/djen/devedor-publico';
import { MAX_COMBINACOES, SIGLAS_VALIDAS } from '@/lib/djen/tribunais';
import type { Publicacao } from '@/lib/djen/types';
import { emQuePe, type SituacaoProcesso } from '@/lib/prospeccao/em-que-pe';
import { triarProcesso, type ProcessoColetado } from '@/lib/djen/coleta-diaria';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { revalidatePath } from 'next/cache';

const MOTIVO_FORA: Record<string, string> = {
  vendido_ou_pago: 'já vendido, com fundo ou pago',
  devedor_nao_comprado: 'devedor que a RGT não compra',
  sem_sinal_de_fazenda: 'não parece contra a Fazenda',
  nao_maduro: 'sem sinal de precatório ou RPV',
};

/**
 * "Buscar no Diário" (aba do Banco de processos; pedido do Renato em
 * 03/12/2026): a mesma pesquisa que ele faz no comunica.pje.jus.br — tribunal,
 * palavra-chave e período — trazida pra dentro da plataforma.
 *
 * Esta action só LÊ o Diário e devolve uma prévia: quantas publicações
 * existem e os processos da primeira página de cada combinação, já com
 * credor, advogado, devedor e "em que pé está". Trazer pro banco é outro
 * passo, com confirmação.
 *
 * O Diário pede ~3s entre consultas (lib/djen/rate-limit.ts). Cada par
 * tribunal × palavra é uma consulta, então a prévia aceita até
 * MAX_COMBINACOES pra caber no tempo de uma requisição.
 */

const POR_CONSULTA = 100;

export type FiltroBuscaDiario = {
  tribunais: string[];
  palavras: string[];
  /** yyyy-mm-dd */
  inicio: string;
  fim: string;
  /** Texto livre (ex.: "INSS"); filtra pelo texto das publicações. */
  devedor: string;
};

export type ProcessoAchado = {
  cnj: string;
  tribunal: string;
  data: string;
  orgao: string;
  classe: string;
  credor: string | null;
  advogado: string | null;
  devedor: string | null;
  situacao: SituacaoProcesso;
  jaNoBanco: boolean;
  link: string | null;
  /** O que vai pro banco se a pessoa trouxer; null = o filtro do robô deixaria de fora. */
  dados: ProcessoColetado | null;
  /** Por que fica de fora (mesmo filtro do robô noturno). */
  fora: string | null;
};

export type ResultadoBuscaDiario = {
  /** Soma do "count" de cada consulta: quantas publicações o Diário tem. */
  publicacoes: number;
  /** Combinações que passaram de uma página (a prévia não viu tudo). */
  combinacoesCortadas: number;
  processos: ProcessoAchado[];
  erros: string[];
};

const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

const SINONIMOS_DEVEDOR: Record<string, string[]> = {
  INSS: ['INSS', 'INSTITUTO NACIONAL DO SEGURO SOCIAL'],
  UNIAO: ['UNIAO FEDERAL', 'FAZENDA NACIONAL', 'UNIAO'],
};

function termosDevedor(devedor: string): string[] {
  const d = normal(devedor.trim());
  return SINONIMOS_DEVEDOR[d] ?? [d];
}

/** O devedor provável: parte pública entre os intimados, senão o que o texto cita. */
function devedorDe(pubs: readonly Publicacao[]): string | null {
  for (const p of pubs) {
    for (const d of p.destinatarios) {
      const c = classificarDevedor(d.nome);
      if (c.classe !== 'privado') return d.nome;
    }
  }
  const texto = normal(pubs.map((p) => p.texto).join(' '));
  if (/INSTITUTO NACIONAL DO SEGURO SOCIAL|\bINSS\b/.test(texto)) return 'INSS';
  if (/UNIAO FEDERAL|FAZENDA NACIONAL/.test(texto)) return 'União';
  const estado = texto.match(/ESTADO D[OEA] ([A-Z]+(?: [A-Z]+)?)/);
  if (estado)
    return `Estado de ${estado[1].toLowerCase().replace(/\b\w/g, (l) => l.toUpperCase())}`;
  return null;
}

export async function buscarNoDiario(
  f: FiltroBuscaDiario,
): Promise<{ ok: true; data: ResultadoBuscaDiario } | { ok: false; error: string }> {
  const gate = await exigirPerfil(['admin', 'gestao']);
  if (!gate.ok) return gate;

  const tribunais = f.tribunais.filter((t) => SIGLAS_VALIDAS.has(t));
  const palavras = f.palavras.map((p) => p.trim()).filter(Boolean);
  if (tribunais.length === 0) return { ok: false, error: 'Escolha ao menos um tribunal.' };
  if (palavras.length === 0) return { ok: false, error: 'Escolha ao menos uma palavra-chave.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(f.fim)) {
    return { ok: false, error: 'Período inválido.' };
  }
  if (f.inicio > f.fim) return { ok: false, error: 'O início do período é depois do fim.' };
  const combinacoes = tribunais.length * palavras.length;
  if (combinacoes > MAX_COMBINACOES) {
    return {
      ok: false,
      error: `São ${combinacoes} buscas (tribunais × palavras). Por enquanto o limite é ${MAX_COMBINACOES}: escolha menos tribunais ou palavras.`,
    };
  }

  let publicacoes = 0;
  let combinacoesCortadas = 0;
  const erros: string[] = [];
  const porProcesso = new Map<string, Publicacao[]>();

  await comDiarioSoMeu(async () => {
    for (const siglaTribunal of tribunais) {
      for (const texto of palavras) {
        try {
          const r = await consultarPagina({
            siglaTribunal,
            texto,
            dataDisponibilizacaoInicio: f.inicio,
            dataDisponibilizacaoFim: f.fim,
            itensPorPagina: POR_CONSULTA,
            pagina: 1,
          });
          publicacoes += r.count;
          if (r.count > r.publicacoes.length) combinacoesCortadas++;
          for (const p of r.publicacoes) {
            const lista = porProcesso.get(p.processo.cnj) ?? [];
            if (!lista.some((x) => x.id === p.id)) lista.push(p);
            porProcesso.set(p.processo.cnj, lista);
          }
        } catch (e) {
          console.error('[busca-diario] falha', siglaTribunal, texto, e);
          erros.push(`${siglaTribunal} · "${texto}": o Diário não respondeu`);
        }
      }
    }
  });

  const termos = f.devedor.trim() ? termosDevedor(f.devedor) : null;

  // Quais já estão no banco (pra não trazer repetido).
  const cnjs = [...porProcesso.keys()];
  const jaNoBanco = new Set<string>();
  if (cnjs.length) {
    const supabase = await createClient();
    for (let i = 0; i < cnjs.length; i += 200) {
      const { data } = await supabase
        .from('prospeccao_precatorios')
        .select('numero_processo')
        .in('numero_processo', cnjs.slice(i, i + 200));
      for (const d of data ?? []) jaNoBanco.add(String(d.numero_processo).replace(/\D/g, ''));
    }
  }

  const peritos = peritosCitados([...porProcesso.values()].flat());
  const processos: ProcessoAchado[] = [];
  for (const [cnj, pubs] of porProcesso) {
    if (termos) {
      const texto = normal(
        pubs.map((p) => `${p.texto} ${p.destinatarios.map((d) => d.nome).join(' ')}`).join(' '),
      );
      if (!termos.some((t) => texto.includes(t))) continue;
    }
    const c = consolidarProcesso(pubs);
    const ordenadas = [...pubs].sort((a, b) =>
      b.dataDisponibilizacao.localeCompare(a.dataDisponibilizacao),
    );
    const recente = ordenadas[0];
    const t = triarProcesso(ordenadas, peritos);
    processos.push({
      cnj: recente.processo.cnjMascarado,
      tribunal: recente.siglaTribunal,
      data: recente.dataDisponibilizacao,
      orgao: recente.orgao.nome,
      classe: recente.classe.nome,
      credor: c.credor.nome,
      advogado: c.advogado?.nome ?? null,
      devedor: devedorDe(pubs),
      situacao: emQuePe({ red_flags: c.redFlags, judit_status: 'ok' }),
      jaNoBanco: jaNoBanco.has(cnj),
      link: recente.link,
      dados: t.entra ? t.processo : null,
      fora: t.entra ? null : (MOTIVO_FORA[t.motivo] ?? 'fora do filtro'),
    });
  }
  processos.sort((a, b) => b.data.localeCompare(a.data));

  return { ok: true, data: { publicacoes, combinacoesCortadas, processos, erros } };
}

/**
 * "Trazer pro banco": grava os processos que a pessoa marcou na prévia da
 * busca no Diário. Só entra o que passou no filtro do robô (a prévia manda os
 * dados já triados) e que ainda não está no banco, em lote nenhum.
 * Lote `diario:<hoje>`: aparece como origem "Diário" na lista.
 */
export async function trazerParaBanco(
  itens: ProcessoColetado[],
): Promise<
  { ok: true; data: { novos: number; jaNoBanco: number } } | { ok: false; error: string }
> {
  const gate = await exigirPerfil(['admin', 'gestao']);
  if (!gate.ok) return gate;
  if (!Array.isArray(itens) || itens.length === 0) {
    return { ok: false, error: 'Marque ao menos um processo.' };
  }
  if (itens.length > 2000) return { ok: false, error: 'No máximo 2.000 processos por vez.' };

  const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : null);
  const umDe = (v: unknown, ok: readonly string[]) =>
    typeof v === 'string' && ok.includes(v) ? v : null;
  const validos = itens.filter(
    (p) =>
      typeof p?.numero_processo === 'string' &&
      /^\d{20}$/.test(p.numero_processo) &&
      SIGLAS_VALIDAS.has(p.tribunal) &&
      Array.isArray(p.red_flags) &&
      p.red_flags.every((f) => typeof f === 'string' && f.length <= 5),
  );
  if (validos.length === 0) return { ok: false, error: 'Nenhum processo válido pra trazer.' };

  const supabase = await createClient();
  const cnjs = [...new Set(validos.map((p) => p.numero_processo))];
  const existentes = new Set<string>();
  for (let i = 0; i < cnjs.length; i += 500) {
    const { data, error } = await supabase
      .from('prospeccao_precatorios')
      .select('numero_processo')
      .in('numero_processo', cnjs.slice(i, i + 500));
    if (error) return { ok: false, error: 'Não consegui conferir o banco.' };
    for (const d of data ?? []) existentes.add(d.numero_processo);
  }

  const agora = new Date().toISOString();
  const vistos = new Set<string>();
  const novos = validos
    .filter(
      (p) =>
        !existentes.has(p.numero_processo) &&
        !vistos.has(p.numero_processo) &&
        vistos.add(p.numero_processo),
    )
    .map((p) => ({
      numero_processo: p.numero_processo,
      tribunal: p.tribunal,
      esfera: texto(p.esfera),
      ente_devedor_nome: texto(p.ente_devedor_nome),
      tipo_requisicao: umDe(p.tipo_requisicao, ['Precatório', 'RPV']),
      natureza_credito: umDe(p.natureza_credito, ['Alimentar', 'Comum']),
      cedente_nome_provavel: texto(p.cedente_nome_provavel),
      advogado_nome: texto(p.advogado_nome),
      advogado_oab: texto(p.advogado_oab),
      red_flags: p.red_flags,
      fonte_lote: `diario:${hojeEmSaoPaulo()}`,
      status: 'enriquecido',
      judit_status: 'ok',
      judit_enriquecido_em: agora,
      criado_por: gate.userId,
    }));

  for (let i = 0; i < novos.length; i += 500) {
    const { error } = await supabase
      .from('prospeccao_precatorios')
      .upsert(novos.slice(i, i + 500), {
        onConflict: 'numero_processo,fonte_lote',
        ignoreDuplicates: true,
      });
    if (error) {
      console.error('[busca-diario] falha ao gravar', error);
      return { ok: false, error: 'Não consegui gravar os processos.' };
    }
  }

  revalidatePath('/admin/prospeccao');
  return { ok: true, data: { novos: novos.length, jaNoBanco: validos.length - novos.length } };
}
