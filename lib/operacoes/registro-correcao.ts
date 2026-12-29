/**
 * O registro de uma correção de dados, guardado na observação da etapa em que a
 * operação estava (aba Histórico). Não há tabela própria: o texto diz quem
 * corrigiu, quando, o que mudou e por quê, e estas funções escrevem e leem.
 *
 *   Dados corrigidos por Beatriz em 29/12/2026 às 15:40
 *   CPF do cedente: estava 111.222.333-44, fica 999.888.777-66
 *   Preço apagado: R$ 160.000,55
 *   Motivo: número trocado no ofício
 *
 * Um registro é um parágrafo: a observação que já existia continua lá.
 *
 * Puro.
 */

const INICIO = 'Dados corrigidos por ';
const CABECALHO = /^Dados corrigidos por .* em (\d{2})\/(\d{2})\/(\d{4}) às (\d{2}):(\d{2})$/;
/** Só entra quando a correção mexeu na conta de um preço que o credor já aceitou. */
const PRECO_MANTIDO = 'Preço mantido: ';

export type Mudanca = { rotulo: string; estava: string; fica: string };

const umaLinha = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Texto comprido é cortado, os dois lados no mesmo ponto: um pouco antes de onde
 * começam a diferir, senão "estava" e "fica" poderiam sair iguais.
 */
function estavaFica(m: Mudanca): string {
  const lados = [umaLinha(m.estava), umaLinha(m.fica)];
  let igual = 0;
  while (igual < lados[0].length && lados[0][igual] === lados[1][igual]) igual++;
  const de = igual > 100 ? igual - 40 : 0;
  const [estava, fica] = lados.map((t) =>
    t.length <= 160
      ? t
      : `${de ? '…' : ''}${t.slice(de, de + 158)}${t.length > de + 158 ? '…' : ''}`,
  );
  return `${m.rotulo}: estava ${estava}, fica ${fica}`;
}

const paragrafos = (obs: string | null | undefined) =>
  (obs ?? '').split(/\n\s*\n/).filter((p) => p.trim());
const ehRegistro = (paragrafo: string) => paragrafo.trimStart().startsWith(INICIO);

/** "2026-12-29T15:40", na hora de Brasília: os dois lados da comparação usam isto. */
function minuto(d: Date): string {
  return d
    .toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' })
    .slice(0, 16)
    .replace(' ', 'T');
}

export function escreverRegistro(r: {
  quem: string | null;
  quando: Date;
  mudancas: readonly Mudanca[];
  /** O que aconteceu com o preço, quando a conta mudou. */
  preco?: { valor: string; situacao: 'apagado' | 'recusado' | 'mantido' } | null;
  motivo: string;
}): string {
  const [dia, hora] = minuto(r.quando).split('T');
  const [ano, mes, d] = dia.split('-');
  const preco = !r.preco
    ? []
    : r.preco.situacao === 'mantido'
      ? [`${PRECO_MANTIDO}${umaLinha(r.preco.valor)}, que o credor já tinha aceitado`]
      : [
          `Preço apagado: ${umaLinha(r.preco.valor)}${r.preco.situacao === 'recusado' ? ', recusado pelo credor' : ''}`,
        ];
  return [
    `${INICIO}${umaLinha(r.quem ?? '') || 'alguém da equipe'} em ${d}/${mes}/${ano} às ${hora}`,
    ...r.mudancas.map(estavaFica),
    ...preco,
    `Motivo: ${umaLinha(r.motivo)}`,
  ].join('\n');
}

export function somarRegistro(obs: string | null | undefined, registro: string): string {
  return obs?.trim() ? `${obs.trimEnd()}\n\n${registro}` : registro;
}

/** A observação sem os registros de correção: o parceiro externo não os vê. */
export function semRegistros(obs: string | null): string | null {
  if (!obs || !paragrafos(obs).some(ehRegistro)) return obs;
  return (
    paragrafos(obs)
      .filter((p) => !ehRegistro(p))
      .join('\n\n') || null
  );
}

/**
 * As correções que mudaram a conta depois de o preço combinado ser definido,
 * para quem decide a compra. Preço salvo depois da correção já nasceu com o
 * dado certo e não conta.
 */
export function corrigidoDepoisDoPreco(
  historico: readonly { observacao: string | null }[],
  precoEm: string | null,
): string[] {
  const desde = precoEm ? minuto(new Date(precoEm)) : '';
  return historico
    .flatMap((h) => paragrafos(h.observacao))
    .flatMap((p) => {
      const linhas = p.trim().split('\n');
      const m = CABECALHO.exec(linhas[0] ?? '');
      if (!m || !linhas.some((l) => l.startsWith(PRECO_MANTIDO))) return [];
      const quando = `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}`;
      if (quando < desde) return [];
      const mudou = linhas.slice(1).filter((l) => / estava .+, fica /.test(l));
      const titulo = `Corrigido depois do aceite, em ${m[1]}/${m[2]}/${m[3]}:`;
      return [{ quando, texto: [titulo, ...mudou].join('\n') }];
    })
    .sort((a, b) => a.quando.localeCompare(b.quando))
    .map((c) => c.texto);
}
