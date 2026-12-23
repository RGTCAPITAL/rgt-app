/**
 * Documento pedido pelo jurídico (achado 16 do teste de 22/12/2026).
 *
 * O pedido dizia "falta a decisão da folha 183", o estagiário abria "Ver
 * documentos" (26 itens em 3 blocos) e subiu o arquivo no item errado. Agora o
 * advogado escolhe o documento quando faz o pedido, e a caixa "Pedido do
 * jurídico" do estagiário mostra um botão "Subir decisão judicial" que manda o
 * arquivo direto para o item certo.
 *
 * Sem coluna nova no banco: a escolha vai no próprio texto do pedido, numa
 * última linha "Documento pedido: Decisão judicial". É texto legível, então
 * aparece igual na aba Tarefas e na caixa "Resposta do estagiário". Guardar o
 * tipo de verdade pediria `tipo_documento` na tabela `tarefas` (migration).
 *
 * Puro: só monta e lê texto.
 */
import { BLOCOS, itensDoBloco, type ContextoDocumentos } from '@/lib/documentos/blocos';
import { TIPOS_DOCUMENTO } from '@/lib/documentos-checklist';

export const ROTULO_LINHA = 'Documento pedido';

export type OpcaoDocumento = { tipo: string; label: string };
export type GrupoDocumentos = { titulo: string; itens: OpcaoDocumento[] };

const OUTRO: OpcaoDocumento = { tipo: 'outro', label: 'Outro' };

// O que muda conforme o cedente (casado, idade, tipo de ativo) só mexe no
// obrigatório. Para a lista do pedido vale tudo: roda solteiro e casado e
// junta, para entrar a certidão de nascimento e a de casamento.
const CTX: ContextoDocumentos = { tipoAtivo: 'precatorio', hojeIso: '2000-01-01' };

/** Junta duas listas na mesma ordem, sem repetir tipo (a e b lado a lado). */
function juntarSemRepetir(a: OpcaoDocumento[], b: OpcaoDocumento[]): OpcaoDocumento[] {
  const vistos = new Set<string>();
  const out: OpcaoDocumento[] = [];
  const add = (x: OpcaoDocumento | undefined) => {
    if (!x || vistos.has(x.tipo)) return;
    vistos.add(x.tipo);
    out.push(x);
  };
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    add(a[i]);
    add(b[i]);
  }
  return out;
}

const so = (xs: { tipo: string; label: string }[]): OpcaoDocumento[] =>
  xs.map(({ tipo, label }) => ({ tipo, label }));

/** Os itens da tela "Ver documentos", um grupo por bloco, e "Outro" no fim. */
export function opcoesDocumentoPedido(): GrupoDocumentos[] {
  return [
    ...BLOCOS.map((b) => ({
      titulo: b.titulo,
      itens: juntarSemRepetir(
        so(itensDoBloco(b.key, { ...CTX, estadoCivil: null })),
        so(itensDoBloco(b.key, { ...CTX, estadoCivil: 'casado' })),
      ),
    })),
    { titulo: 'Outros', itens: [OUTRO] },
  ];
}

const OPCOES = opcoesDocumentoPedido().flatMap((g) => g.itens);

/** Rótulo da lista antiga, que vem em "Título Com Maiúscula", em frase normal. */
function emFrase(label: string): string {
  return label
    .split(' ')
    .map((w, i) => (i === 0 || /^\p{Lu}{2,}/u.test(w) ? w : w.toLocaleLowerCase('pt-BR')))
    .join(' ');
}

/** Nome do documento na tela; null se o tipo não existe. */
export function labelDocumentoPedido(tipo: string): string | null {
  const daLista = OPCOES.find((o) => o.tipo === tipo);
  if (daLista) return daLista.label;
  const antigo = TIPOS_DOCUMENTO.find((t) => t.value === tipo);
  return antigo ? emFrase(antigo.label) : null;
}

/** Texto do pedido com a linha "Documento pedido: X" no fim (sem tipo, só o texto). */
export function juntarPedido(texto: string, tipo: string | null): string {
  const t = texto.trim();
  const label = tipo ? labelDocumentoPedido(tipo) : null;
  if (!label) return t;
  const linha = `${ROTULO_LINHA}: ${label}`;
  return t ? `${t}\n\n${linha}` : linha;
}

const normal = (s: string) => s.trim().toLocaleLowerCase('pt-BR');
const LINHA = new RegExp(`^\\s*${ROTULO_LINHA}:\\s*(.*?)\\s*$`, 'i');

/**
 * Separa a última linha "Documento pedido: X" do texto. O tipo sai do nome X
 * (sem diferenciar maiúscula); nome que não existe mais volta com tipo null,
 * e o texto sai limpo do mesmo jeito.
 */
export function separarPedido(texto: string | null): {
  texto: string;
  tipo: string | null;
  label: string | null;
} {
  const linhas = (texto ?? '').split('\n');
  let i = linhas.length - 1;
  while (i >= 0 && !LINHA.test(linhas[i]!)) i--;
  if (i < 0) return { texto: (texto ?? '').trim(), tipo: null, label: null };

  const nome = LINHA.exec(linhas[i]!)![1]!;
  const resto = [...linhas.slice(0, i), ...linhas.slice(i + 1)]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!nome) return { texto: resto, tipo: null, label: null };

  const daLista = OPCOES.find((o) => normal(o.label) === normal(nome));
  if (daLista) return { texto: resto, tipo: daLista.tipo, label: daLista.label };
  const antigo = TIPOS_DOCUMENTO.find((t) => normal(t.label) === normal(nome));
  if (antigo) return { texto: resto, tipo: antigo.value, label: emFrase(antigo.label) };
  return { texto: resto, tipo: null, label: nome };
}

// Primeira palavra que não vira minúscula no meio da frase.
const NOMES_PROPRIOS = new Set(['serasa']);

/** "Subir decisão judicial", "Subir CND trabalhista", "Subir Serasa". */
export function rotuloSubir(label: string | null): string {
  const l = label?.trim();
  if (!l || normal(l) === 'outro') return 'Subir documento';
  const primeira = l.split(/\s+/)[0]!;
  const manter = /^\p{Lu}{2,}/u.test(primeira) || NOMES_PROPRIOS.has(normal(primeira));
  return `Subir ${manter ? l : l.charAt(0).toLocaleLowerCase('pt-BR') + l.slice(1)}`;
}
