import type { SupabaseClient } from '@supabase/supabase-js';
import * as XLSX from 'xlsx';
import { mascararCnj } from '@/lib/djen/mappers';
import { fmtDataBR } from '@/lib/formatters';
import { normalizarTexto } from '@/lib/leads-import';
import { lerTudo } from '@/lib/regras/executar';
import { COLUNAS_ITEM, paraItem, type LinhaItem } from './carregar';
import {
  AVISO_TEXTO,
  SITUACAO_TEXTO,
  SITUACOES,
  type ItemConferencia,
  type QuemVendeu,
  type ResumoConferencia,
  type Situacao,
} from './tipos';

/**
 * O Excel preenchido: a resposta da plataforma primeiro, a planilha da pessoa
 * inteira depois, na ordem em que veio.
 */

type Celula = string | number | null;
export type ItemExportado = ItemConferencia & { original: Celula[] };

const REAIS = '"R$ "#,##0.00';
const DATA = 'dd/mm/yyyy';
/** O Excel não abre célula maior que isto. */
const MAX_LETRAS = 32_767;

const TITULOS = [
  'Situação',
  'Credor',
  'Quem vendeu',
  'Quanto vendeu (%)',
  'Comprador',
  'Data da publicação',
  'O que conferir',
  'Avisos',
  'Precatório',
];
const LARGURAS = [20, 34, 34, 18, 34, 18, 44, 28, 27];

const QUEM: Record<QuemVendeu, string> = {
  credor: 'Credor',
  advogado: 'Advogado',
  outro: 'Outra pessoa',
  nao_diz: 'O texto não diz',
};

const ROTULOS: Record<Situacao | 'pendente' | 'erro', string> = {
  ...(Object.fromEntries(SITUACOES.map((s) => [s, SITUACAO_TEXTO[s].rotulo])) as Record<
    Situacao,
    string
  >),
  pendente: 'Ainda não consultado',
  erro: 'Não deu para consultar',
};

// Células ------------------------------------------------------------------------------

/** Sempre do tipo texto: "=1+1" aparece escrito, nunca vira fórmula. */
const texto = (v: string | null | undefined): XLSX.CellObject | null =>
  v ? { t: 's', v: v.slice(0, MAX_LETRAS) } : null;

const numero = (v: number, z?: string): XLSX.CellObject => ({ t: 'n', v, ...(z && { z }) });

/** Dia no Excel = dias desde 30/12/1899. Sem Date no meio, o fuso não muda o dia. */
function data(iso: string | null): XLSX.CellObject | null {
  const dias = iso ? Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) : NaN;
  return Number.isNaN(dias) ? null : numero((dias - Date.UTC(1899, 11, 30)) / 86_400_000, DATA);
}

/** "12/03/2026" → "2026-03-12"; null se não for um dia de verdade. */
function diaBR(v: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}

const EH_DINHEIRO =
  /(^|_)(valor|vlr|montante|saldo|principal|juros|honorarios|custas|total)(_|$)|(^|_)r(_|$)/;
const NAO_E_DINHEIRO = /(^|_)(qtd|quantidade|percentual|pct|taxa|numero|n|dias|meses|ano)(_|$)/;
/** "Total de parcelas" é contagem; "Valor total das parcelas" e "Total dos processos (R$)", não. */
const EH_CONTAGEM =
  /^total_d[aeo]s?_(parcelas|credores|processos|precatorios|linhas|paginas)(?!.*_(valor|r)(_|$))(_|$)/;
/** "Honorários (%)" é porcentagem; "Honorários (20%)" é dinheiro. */
const EM_PORCENTO = /(?<!\d\s?)%/;

/** A coluna da planilha que virou o valor do precatório, mesmo escrita como texto. */
function colunaDoValor(itens: readonly ItemExportado[]): number {
  const votos = new Map<number, number>();
  for (const i of itens) {
    if (!i.valor) continue;
    i.original.forEach((v, c) => {
      const n = typeof v === 'number' ? v : valorEscrito(v);
      if (n !== null && Math.abs(n - i.valor!) < 0.01) votos.set(c, (votos.get(c) ?? 0) + 1);
    });
  }
  return [...votos].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? -1;
}

/** "R$ 1.234,56" → 1234.56. Só o formato que não deixa dúvida. */
function valorEscrito(v: Celula): number | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/R\$|\s/g, '');
  return /^\d{1,3}(\.\d{3})*,\d{2}$|^\d+,\d{2}$/.test(s)
    ? Number(s.replace(/\./g, '').replace(',', '.'))
    : null;
}

function celulaOriginal(v: Celula, dinheiro: boolean): XLSX.CellObject | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return numero(v, dinheiro ? REAIS : undefined);
  const escrito = dinheiro ? valorEscrito(v) : null;
  if (escrito !== null) return numero(escrito, REAIS);
  return data(diaBR(v)) ?? texto(v);
}

// Planilha -------------------------------------------------------------------------------

const PCT = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const junta = (partes: (string | null)[]) => partes.map((p) => p ?? '-').join('; ');

function resposta(i: ItemExportado): (XLSX.CellObject | null)[] {
  const uma = i.vendas.length === 1 ? i.vendas[0]! : null;
  const varias = i.vendas.length > 1 ? i.vendas : [];
  return [
    texto(ROTULOS[i.situacao ?? (i.status === 'erro' ? 'erro' : 'pendente')]),
    texto(i.credor),
    texto(
      i.vendas
        .map((v) => (v.vendedor ? `${QUEM[v.quem]} (${v.vendedor})` : QUEM[v.quem]))
        .join('; '),
    ),
    uma
      ? uma.percentual === null
        ? null
        : numero(uma.percentual)
      : varias.some((v) => v.percentual !== null)
        ? texto(junta(varias.map((v) => (v.percentual === null ? null : PCT.format(v.percentual)))))
        : null,
    texto(uma ? uma.comprador : junta(varias.map((v) => v.comprador || null))),
    uma || varias.length === 0
      ? data(uma?.data ?? i.trechoEm)
      : texto(junta(varias.map((v) => (v.data ? fmtDataBR(v.data) : null)))),
    texto(i.motivo),
    texto(i.avisos.map((a) => AVISO_TEXTO[a]).join('; ')),
    texto(mascararCnj(i.numero)),
  ];
}

function abaDosItens(colunas: readonly string[], itens: readonly ItemExportado[]): XLSX.WorkSheet {
  const doValor = colunaDoValor(itens);
  const dinheiro = colunas.map((titulo, c) => {
    const t = normalizarTexto(titulo);
    return (
      c === doValor ||
      (EH_DINHEIRO.test(t) &&
        !NAO_E_DINHEIRO.test(t) &&
        !EH_CONTAGEM.test(t) &&
        !EM_PORCENTO.test(titulo))
    );
  });
  const linhas = [
    [...TITULOS, ...colunas].map((t) => texto(t)),
    ...itens.map((i) => [
      ...resposta(i),
      ...colunas.map((_, c) => celulaOriginal(i.original[c] ?? null, dinheiro[c]!)),
    ]),
  ];
  const aba = XLSX.utils.aoa_to_sheet(linhas);
  aba['!cols'] = [
    ...LARGURAS,
    // As primeiras linhas já dão a largura; coluna de texto comprido para em 50.
    ...colunas.map((titulo, c) => {
      const maior = itens
        .slice(0, 200)
        .reduce((m, i) => Math.max(m, String(i.original[c] ?? '').length), titulo.length);
      return Math.min(Math.max(maior + (dinheiro[c] ? 6 : 2), 10), 50);
    }),
  ].map((wch) => ({ wch }));
  aba['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: itens.length, c: TITULOS.length + colunas.length - 1 },
    }),
  };
  return aba;
}

function abaDoResumo(r: ResumoConferencia): XLSX.WorkSheet {
  const fatias = ([...SITUACOES, 'pendente', 'erro'] as const).flatMap((s) => {
    const f = r.porSituacao[s];
    return f?.qtd ? [[texto(ROTULOS[s]), numero(f.qtd), numero(f.soma, REAIS)]] : [];
  });
  const aba = XLSX.utils.aoa_to_sheet([
    [texto('Lista'), texto(r.nome)],
    [
      texto('Conferida em'),
      data(r.concluidaEm ? diaEmMaceio(r.concluidaEm) : null) ?? texto('Ainda não terminou'),
    ],
    [],
    [texto('Situação'), texto('Linhas'), texto('Valor')],
    ...fatias,
    [texto('Total'), numero(r.total.qtd), numero(r.total.soma, REAIS)],
    [],
    [texto('A venda feita só no papel, sem avisar o Tribunal, não aparece aqui.')],
    [texto('O Diário começa por volta de janeiro de 2025: venda mais antiga pode não aparecer.')],
    [texto('Pergunte ao credor na primeira conversa.')],
    [
      texto(
        'As fórmulas da planilha original não vêm junto, só os resultados. Para usar as contas, volte à planilha original.',
      ),
    ],
  ]);
  aba['!cols'] = [{ wch: 28 }, { wch: 14 }, { wch: 24 }];
  return aba;
}

const diaEmMaceio = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Maceio' }).format(new Date(iso));

export function montarExcel(p: {
  resumo: ResumoConferencia;
  colunas: readonly string[];
  itens: readonly ItemExportado[];
}): Uint8Array<ArrayBuffer> {
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, abaDosItens(p.colunas, p.itens), 'Precatórios');
  XLSX.utils.book_append_sheet(livro, abaDoResumo(p.resumo), 'Resumo');
  return new Uint8Array(
    XLSX.write(livro, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer,
  );
}

/** "Lista TJAL (nova).xlsx" → "lista-tjal-nova-conferida-2026-12-28.xlsx" */
export function nomeDoExcel(nome: string, diaIso: string): string {
  const limpo = nome
    .replace(/\.(xlsx?|csv|ods)$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-|-$/g, '');
  return `${limpo || 'lista'}-conferida-${diaIso}.xlsx`;
}

// Leitura ---------------------------------------------------------------------------------

/** A planilha inteira, na ordem em que veio. Vazia = a conferência não existe para esta pessoa. */
export async function lerParaExportar(
  sb: SupabaseClient,
  id: string,
): Promise<{ colunas: string[]; itens: ItemExportado[] }> {
  const { data: c, error } = await sb
    .from('conferencias')
    .select('colunas')
    .eq('id', id)
    .maybeSingle<{ colunas: string[] }>();
  if (error) throw new Error(`colunas da conferência: ${error.message}`);
  const linhas = await lerTudo<LinhaItem & { original: Celula[] | null }>(
    'itens da conferência',
    (de, ate) =>
      sb
        .from('conferencia_itens')
        .select(`${COLUNAS_ITEM}, original`)
        .eq('conferencia_id', id)
        .order('ordem')
        .range(de, ate),
  );
  return {
    colunas: c?.colunas ?? [],
    itens: linhas.map((l) => ({ ...paraItem(l), original: l.original ?? [] })),
  };
}
