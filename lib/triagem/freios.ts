import { estadoPeloNome } from '@/lib/djen/devedor-publico';
import type { Publicacao } from '@/lib/djen/types';
import type { DecisaoIA, ResultadoTriagem } from './schema';

/**
 * A parte da triagem que não depende da IA: preparar o texto que ela lê e
 * conferir o que ela respondeu. Funções puras.
 */

const ENTIDADES: Record<string, string> = {
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  atilde: 'ã',
  otilde: 'õ',
  ccedil: 'ç',
  acirc: 'â',
  ecirc: 'ê',
  ocirc: 'ô',
  agrave: 'à',
  nbsp: ' ',
  amp: '&',
  ordm: 'º',
  ordf: 'ª',
  quot: '"',
  lt: '<',
  gt: '>',
};

/** Tira o HTML e esconde CPF: o número não ajuda a decidir, então não sai daqui. */
export function limparTexto(texto: string | null | undefined): string {
  return String(texto ?? '')
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&([A-Za-z]+);/g, (_, nome: string) => {
      const c = ENTIDADES[nome.toLowerCase()];
      if (!c) return ' ';
      return /^[A-Z]/.test(nome) ? c.toUpperCase() : c;
    })
    .replace(/\s+/g, ' ')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-\d{2}\b/g, '[CPF oculto]')
    .trim();
}

const MAX_PUBLICACOES = 30;
const MAX_LETRAS = 60_000;

/** As publicações de um processo, da mais nova pra mais velha, sem repetidas. */
export function montarPublicacoes(pubs: Publicacao[]): string {
  const vistos = new Set<string>();
  const blocos: string[] = [];
  const ordem = [...pubs].sort((a, b) =>
    b.dataDisponibilizacao.localeCompare(a.dataDisponibilizacao),
  );
  for (const p of ordem) {
    const texto = limparTexto(p.texto);
    if (vistos.has(texto)) continue;
    vistos.add(texto);
    const corte =
      texto.length > MAX_LETRAS
        ? ` [... cortado, faltam ${texto.length - MAX_LETRAS} caracteres]`
        : '';
    blocos.push(
      [
        `### ${p.dataDisponibilizacao} | ${p.siglaTribunal} | ${p.orgao.nome} | classe: ${p.classe.nome} | ${p.tipoComunicacao}`,
        `Partes: ${p.destinatarios.map((d) => `${d.nome} (polo ${d.polo})`).join('; ')}`,
        `Advogados: ${p.advogados.map((a) => a.nome).join('; ')}`,
        texto.slice(0, MAX_LETRAS) + corte,
      ].join('\n'),
    );
  }
  if (blocos.length === 0) return 'Nenhuma publicação encontrada para esse número.';
  const aviso =
    blocos.length > MAX_PUBLICACOES ? ` (mostrando as ${MAX_PUBLICACOES} mais novas)` : '';
  return `${blocos.length} publicações distintas, da mais nova para a mais velha${aviso}.\n\n${blocos
    .slice(0, MAX_PUBLICACOES)
    .join('\n\n')}`;
}

const normal = (s: string) =>
  limparTexto(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** O trecho existe no texto lido? "..." separa pedaços, e todos precisam existir. */
export function trechoConfere(trecho: string, lido: string): boolean {
  const texto = normal(lido);
  const pedacos = trecho
    .split(/\[?\.\.\.\]?|\[?…\]?/)
    .map(normal)
    .filter((p) => p.length > 3);
  return pedacos.length > 0 && pedacos.every((p) => texto.includes(p));
}

/** "Vale ligar" com uma dúvida que, pela própria IA, pode virar "não serve". */
export function bomComDuvidaQueMata(d: DecisaoIA): boolean {
  return d.decisao === 'BOM' && d.pendencias.some((p) => /n[ãa]o serve/i.test(p));
}

/**
 * Valor mínimo que a RGT compra, por esfera (Renato, 17/12/2026): federal de
 * qualquer lugar do Brasil a partir de R$ 100 mil; estadual só do Estado de
 * Alagoas, a partir de R$ 70 mil.
 *
 * Ainda em aberto com o Renato: se o mínimo vale para a parte do credor ou
 * para o precatório inteiro. Por isso valor abaixo do mínimo nunca descarta
 * sozinho aqui: só segura o "vale ligar" e manda a gestão decidir.
 */
export const VALOR_MINIMO = { federal: 100_000, estadual: 70_000 } as const;

const reais = (v: number) => `R$ ${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`;

/**
 * O que a própria IA escreveu dizendo que o precatório já foi pago em parte
 * (prioridade por idade ou doença, parcela, saldo que sobra). Não usa
 * "prioridade" sozinho: "prioridade na tramitação" é comum e não é pagamento.
 */
const RE_PAGO_EM_PARTE =
  /pag[oa]s? em parte|pagamento parcial|parcialmente pag|parcela (super)?preferencial|superprefer|saldo (a receber|remanescente|restante)|j[áa] recebeu (uma )?parte|parte j[áa] (foi )?paga/i;

/** "Vale ligar" de um precatório que a IA mesma diz que já foi pago em parte. */
export function bomPagoEmParte(d: DecisaoIA): boolean {
  if (d.decisao !== 'BOM') return false;
  const escrito = [
    d.motivo_em_uma_frase,
    d.fase,
    d.gancho_para_ligacao,
    ...d.pendencias,
    ...d.duvidas.flatMap((x) => [x.pergunta, x.resposta]),
  ].join(' | ');
  return RE_PAGO_EM_PARTE.test(escrito);
}

/**
 * "Não serve" de um crédito que a IA mesma marcou como pago em parte, com
 * saldo a receber. Pela regra do Renato, quem decide é uma pessoa. Continua
 * "não serve" se a IA provou outro motivo que vale sozinho: município, outro
 * estado, devedor privado, RPV ou o que não é crédito. Saldo vendido, cedido ou
 * penhorado não é "pago em parte": a IA marca false (ver o schema).
 */
export function descartePorPagoEmParte(d: DecisaoIA): boolean {
  if (d.decisao !== 'DESCARTAR' || !d.pago_em_parte) return false;
  const outroMotivo =
    d.esfera === 'municipal' ||
    d.esfera === 'privada' ||
    (d.esfera === 'estadual' && estadoPeloNome(d.devedor) === 'outro') ||
    d.tipo === 'rpv' ||
    d.tipo === 'nao_e_credito';
  return !outroMotivo;
}

type Motivo = { texto: string; quem: 'juridico' | 'regra_da_rgt' };

/**
 * Regras que valem mesmo se a IA errar. "Vale ligar" é a decisão que gasta o
 * tempo do estagiário e "Não serve" é a que joga dinheiro fora, então as duas
 * só passam com prova que existe no texto. Na dúvida, vira CONFERIR.
 *
 * Regras de compra de 17/12/2026 (Renato), só sobre o "vale ligar":
 *   - dívida estadual precisa ser do Estado de Alagoas, escrito no devedor.
 *     O que não se prova vira CONFERIR (o freio nunca descarta: descartar
 *     exige prova, e quem prova é a IA com o trecho);
 *   - valor do credor escrito e abaixo do mínimo da esfera vira CONFERIR
 *     para a gestão. Valor que não aparece (0) não segura nada: é pendência;
 *   - pago em parte é sempre caso a caso: CONFERIR para a gestão (também
 *     quando a IA quis tirar por isso).
 * Quando o único problema é regra de compra, quem resolve é a gestão
 * (regra_da_rgt); se há problema de prova, segue para o jurídico.
 */
export function aplicarFreios(d: DecisaoIA, lido: string): ResultadoTriagem {
  const provas = d.provas.map((p) => ({ ...p, confere: trechoConfere(p.trecho, lido) }));
  const motivos: Motivo[] = [];
  const juridico = (texto: string) => motivos.push({ texto, quem: 'juridico' });
  const gestao = (texto: string) => motivos.push({ texto, quem: 'regra_da_rgt' });

  if (d.decisao === 'BOM' || d.decisao === 'DESCARTAR') {
    if (provas.length === 0) juridico('A IA não citou nenhum trecho do processo.');
    else if (provas.some((p) => !p.confere))
      juridico('Um trecho citado pela IA não foi encontrado no texto do processo.');
  }
  if (d.decisao === 'BOM') {
    if (d.tipo !== 'precatorio' && d.tipo !== 'direito_creditorio')
      juridico('Não ficou provado que é precatório ou direito creditório.');
    if (d.esfera !== 'federal' && d.esfera !== 'estadual')
      juridico('Não ficou provado que a dívida é federal ou do Estado de Alagoas.');
    if (d.esfera === 'estadual') {
      const estado = estadoPeloNome(d.devedor);
      if (estado === 'outro')
        juridico('Quem deve é outro estado. A RGT só compra dívida estadual de Alagoas.');
      else if (estado === null) juridico('Não ficou provado que quem deve é o Estado de Alagoas.');
    }
    if (!d.credor.trim() || !d.devedor.trim()) juridico('Falta identificar o credor ou quem deve.');
    if (bomComDuvidaQueMata(d))
      juridico('Ainda há uma dúvida que pode mudar a decisão para "não serve".');

    const minimo =
      d.esfera === 'federal' || d.esfera === 'estadual' ? VALOR_MINIMO[d.esfera] : null;
    if (minimo !== null && d.valor_do_credor > 0 && d.valor_do_credor < minimo)
      gestao(
        `O valor do credor (${reais(d.valor_do_credor)}) fica abaixo do mínimo de ${reais(minimo)} para dívida ${d.esfera === 'federal' ? 'federal' : 'do Estado de Alagoas'}.`,
      );
    if (d.pago_em_parte || bomPagoEmParte(d))
      gestao('Já foi pago em parte: a gestão decide caso a caso, pelo processo e pelo valor.');
  }
  if (descartePorPagoEmParte(d))
    gestao(
      'A IA tirou porque já foi pago em parte: a gestão decide caso a caso, pelo processo e pelo valor.',
    );

  if (motivos.length === 0) return { ...d, provas };
  const soRegra = motivos.every((m) => m.quem === 'regra_da_rgt');
  return {
    ...d,
    provas,
    decisao: 'CONFERIR',
    quem_resolve: soRegra
      ? 'regra_da_rgt'
      : d.quem_resolve === 'nada'
        ? 'juridico'
        : d.quem_resolve,
    gancho_para_ligacao: '',
    pendencias: [...motivos.map((m) => m.texto), ...d.pendencias],
  };
}
