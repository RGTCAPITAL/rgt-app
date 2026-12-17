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
 * Regras que valem mesmo se a IA errar. "Vale ligar" é a decisão que gasta o
 * tempo do estagiário e "Não serve" é a que joga dinheiro fora, então as duas
 * só passam com prova que existe no texto. Na dúvida, vira CONFERIR.
 */
export function aplicarFreios(d: DecisaoIA, lido: string): ResultadoTriagem {
  const provas = d.provas.map((p) => ({ ...p, confere: trechoConfere(p.trecho, lido) }));
  const motivos: string[] = [];

  if (d.decisao === 'BOM' || d.decisao === 'DESCARTAR') {
    if (provas.length === 0) motivos.push('A IA não citou nenhum trecho do processo.');
    else if (provas.some((p) => !p.confere))
      motivos.push('Um trecho citado pela IA não foi encontrado no texto do processo.');
  }
  if (d.decisao === 'BOM') {
    if (d.tipo !== 'precatorio' && d.tipo !== 'direito_creditorio')
      motivos.push('Não ficou provado que é precatório ou direito creditório.');
    if (d.esfera !== 'federal' && d.esfera !== 'estadual')
      motivos.push('Não ficou provado que quem deve é a União ou um Estado.');
    if (!d.credor.trim() || !d.devedor.trim())
      motivos.push('Falta identificar o credor ou quem deve.');
    if (bomComDuvidaQueMata(d))
      motivos.push('Ainda há uma dúvida que pode mudar a decisão para "não serve".');
  }

  if (motivos.length === 0) return { ...d, provas };
  return {
    ...d,
    provas,
    decisao: 'CONFERIR',
    quem_resolve: d.quem_resolve === 'nada' ? 'juridico' : d.quem_resolve,
    gancho_para_ligacao: '',
    pendencias: [...motivos, ...d.pendencias],
  };
}
