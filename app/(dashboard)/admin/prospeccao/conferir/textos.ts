/** Textos e cores de "Conferir planilha", sem banco e sem React. */
import {
  SITUACAO_TEXTO,
  type ItemConferencia,
  type Situacao,
  type Venda,
} from '@/lib/conferencia/tipos';
import { caixaTitulo } from '@/lib/prospeccao/devedor-curto';

export const CAMINHO = '/admin/prospeccao/conferir';

/** Botão principal na cor do Banco (components/ui/tons.ts), um tom mais escuro no mouse. */
export const BOTAO_BANCO = 'h-11 bg-[#2f5fe3] px-5 font-semibold text-white hover:bg-[#2550c8]';

/** Situação de um item, mais a de quem ainda não tem resposta. */
export type Chave = Situacao | 'pendente' | 'erro';

/** Sem resposta ainda, a chave é o andamento. */
export const chaveDe = (i: ItemConferencia): Chave =>
  i.situacao ?? (i.status === 'erro' ? 'erro' : 'pendente');

export function nomeDoCredor(i: Pick<ItemConferencia, 'credor' | 'status'>): string {
  if (i.credor) return caixaTitulo(i.credor);
  return i.status === 'feito' ? 'Credor não identificado' : 'Ainda sem nome';
}

export const fmtNum = (n: number) => n.toLocaleString('pt-BR');
export const fmtBRL = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });

// Fuso fixo: a tela sai do servidor (UTC) e do navegador, e os dois têm que bater.
const DATA_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Maceio',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
/** "14h37" */
export const fmtHora = (iso: string) => DATA_HORA.format(new Date(iso)).slice(-5).replace(':', 'h');
export const fmtDataHora = (iso: string) => DATA_HORA.format(new Date(iso)).replace(',', ' às');

export const rotuloDe = (c: Chave): string =>
  c === 'pendente' ? 'Na fila' : c === 'erro' ? 'O Diário não respondeu' : SITUACAO_TEXTO[c].rotulo;

// Em hex, como em components/ui/tons.ts: o globals.css pinta de cinza algumas
// classes de cor. Verde e azul dá para comprar, vermelho já foi, âmbar pede leitura.
const VERDE = { ponto: 'bg-[#16a34a]', etiqueta: 'bg-[#dcfce7] text-[#166534]' };
const AZUL = { ponto: 'bg-[#0284c7]', etiqueta: 'bg-[#e0f2fe] text-[#075985]' };
const AMBAR = { ponto: 'bg-[#d97706]', etiqueta: 'bg-[#fef3c7] text-[#92400e]' };
const VERMELHO = { ponto: 'bg-[#dc2626]', etiqueta: 'bg-[#fee2e2] text-[#b91c1c]' };
const CINZA = { ponto: 'bg-[#94a3b8]', etiqueta: 'bg-[#f1f5f9] text-[#334155]' };

export const COR: Record<Chave, { ponto: string; etiqueta: string }> = {
  livre: VERDE,
  so_advogado: AZUL,
  em_analise: AMBAR,
  credor_vendeu: VERMELHO,
  conferir: AMBAR,
  sem_publicacao: CINZA,
  outro_tribunal: CINZA,
  pendente: CINZA,
  erro: AMBAR,
};

/** "2026-03-12" → "12/03/2026". */
export const fmtDia = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

export const fmtPct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

/** "80% para FUNDO ALFA FIDC, 12/03/2026" */
export function umaVenda(v: Venda): string {
  // Nem todo texto diz quanto ou para quem.
  const oQue = [v.percentual !== null && fmtPct(v.percentual), v.comprador && `para ${v.comprador}`]
    .filter(Boolean)
    .join(' ');
  return oQue ? `${oQue}, ${fmtDia(v.data)}` : `em ${fmtDia(v.data)}`;
}

export const maisNovaPrimeiro = (vendas: Venda[]) =>
  [...vendas].sort((a, b) => b.data.localeCompare(a.data));

/** A linha embaixo da situação, na tabela. Null quando o rótulo já diz tudo. */
export function detalheDaVenda(
  i: Pick<ItemConferencia, 'situacao' | 'vendas' | 'motivo'>,
): string | null {
  const vendas = maisNovaPrimeiro(i.vendas);
  // A do credor é a que decide: se ela existe, é a que aparece. A do advogado no
  // lugar dela enganaria.
  const doCredor = vendas.find((v) => v.quem === 'credor');
  const principal =
    i.situacao === 'credor_vendeu'
      ? doCredor
      : i.situacao === 'em_analise'
        ? (doCredor ?? vendas.find((v) => v.quem !== 'advogado'))
        : vendas[0];
  if (i.situacao === 'conferir' || !principal) return i.motivo;
  const texto = umaVenda(principal);
  const outras = vendas.length - 1;
  const mais = outras > 0 ? ` e mais ${outras} ${outras === 1 ? 'venda' : 'vendas'}` : '';
  return (i.situacao === 'so_advogado' ? `Só honorários: ${texto}` : texto) + mais;
}

/**
 * A busca do site do Diário já com o número. O site pede um período: começa em
 * 2020 para pegar tudo.
 */
export function linkDoDiario(numero: string, hoje: string): string {
  const p = new URLSearchParams({
    siglaTribunal: 'TJAL',
    numeroProcesso: numero,
    dataDisponibilizacaoInicio: '2020-01-01',
    dataDisponibilizacaoFim: hoje,
  });
  return `https://comunica.pje.jus.br/consulta?${p}`;
}
