/**
 * Textos dos avisos do sino que o app grava sozinho (achado 7 do teste por
 * perfil de 22/12/2026): quem recebe trabalho fica sabendo na hora.
 *
 *  - "pasta_nova": a gestão distribuiu credores para a pessoa;
 *  - "operacao_nova": alguém criou uma operação (avisa admin e gestão);
 *  - "certidoes_prontas": terminaram as certidões que a pessoa mandou puxar;
 *  - "conferencia_pronta": a planilha que a pessoa subiu já foi toda conferida.
 *
 * Puro: recebe números e nomes e devolve título e descrição. Quem grava é
 * lib/avisos/gravar.ts. Os avisos de tarefa, etapa, aceite e comentário são
 * escritos pelo banco (migration 071), não aqui.
 */
import { somarDias } from '@/lib/datas';
import { credores, separarCargo } from '@/lib/crm/pastas';
import type { Situacao } from '@/lib/conferencia/tipos';

export type TextoAviso = { titulo: string; descricao: string };

// Sempre com centavos: "R$ 427.000,00".
const BRL = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** "2026-12-23" → "23/12". */
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/**
 * Nome curto de quem fez, para caber no aviso: sem o cargo entre parênteses
 * ("Beatriz (Diretora Operacional)" → "Beatriz"). Vazio quando não há nome.
 */
export function nomeCurto(nome: string | null | undefined): string {
  const limpo = (nome ?? '').trim();
  return limpo ? separarCargo(limpo).nome.trim() : '';
}

/** De que dia é a pasta: "de hoje", "de amanhã (23/12)", "de segunda (28/12)". */
export function qualPasta(dia: string, hoje: string): string {
  if (dia <= hoje) return 'de hoje';
  if (dia === somarDias(hoje, 1)) return `de amanhã (${ddmm(dia)})`;
  return `de ${DIAS[new Date(`${dia}T00:00:00Z`).getUTCDay()]} (${ddmm(dia)})`;
}

/**
 * Aviso de quem recebeu credores na distribuição. Um só por distribuição, não
 * um por credor: "Chegaram 3 credores na sua pasta de hoje".
 */
export function avisoPastaNova(
  qtd: number,
  dia: string,
  hoje: string,
  autor: string | null | undefined,
): TextoAviso {
  const um = qtd === 1;
  const nome = nomeCurto(autor);
  const quem = nome ? `por ${nome}` : 'pela gestão';
  const quando =
    dia <= hoje
      ? um
        ? 'Já está na tela Hoje.'
        : 'Já estão na tela Hoje.'
      : `${um ? 'Aparece' : 'Aparecem'} na tela Hoje em ${ddmm(dia)}.`;
  return {
    titulo: `${um ? 'Chegou' : 'Chegaram'} ${credores(qtd)} na sua pasta ${qualPasta(dia, hoje)}`,
    descricao: `${um ? 'Mandado' : 'Mandados'} ${quem}. ${quando}`,
  };
}

/**
 * Quantos credores cada pessoa recebeu, a partir do dono de cada processo.
 * Quem distribuiu para si mesmo não recebe aviso.
 */
export function contarPorDono(donos: readonly string[], autorId: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const d of donos) if (d && d !== autorId) m.set(d, (m.get(d) ?? 0) + 1);
  return m;
}

/** Aviso de operação nova para admin e gestão: "Operação nova: <credor> · R$ 427.000,00". */
export function avisoOperacaoNova(
  credor: string | null | undefined,
  valor: number | null | undefined,
  criador: string | null | undefined,
): TextoAviso {
  const partes = [
    (credor ?? '').trim(),
    typeof valor === 'number' && Number.isFinite(valor) && valor > 0 ? BRL.format(valor) : '',
  ].filter(Boolean);
  const nome = nomeCurto(criador);
  return {
    titulo: partes.length ? `Operação nova: ${partes.join(' · ')}` : 'Operação nova',
    descricao: nome ? `Criada por ${nome}` : 'Criada por alguém da equipe',
  };
}

export type ContagemCertidoes = {
  limpas: number;
  incompletas: number;
  pendencias: number;
  conferir: number;
  aMao: number;
  falhas: number;
};

/**
 * Aviso para quem mandou puxar as certidões. O que precisa de gente vem antes:
 * "Joana Lima: certidões prontas, 1 com pendência" / "4 limpas · 1 não veio".
 */
export function avisoCertidoes(credor: string, n: ContagemCertidoes): TextoAviso {
  const nome = credor.trim() || 'Operação';
  const prontas = n.limpas + n.incompletas + n.pendencias + n.conferir;
  const partes = [
    n.limpas ? `${n.limpas} ${n.limpas === 1 ? 'limpa' : 'limpas'}` : '',
    n.incompletas ? `${n.incompletas} ${n.incompletas === 1 ? 'incompleta' : 'incompletas'}` : '',
    n.conferir ? `${n.conferir} para conferir` : '',
    n.aMao ? `${n.aMao} para tirar à mão` : '',
    n.falhas ? `${n.falhas} ${n.falhas === 1 ? 'não veio' : 'não vieram'}: tente de novo` : '',
  ].filter(Boolean);
  return {
    titulo:
      prontas === 0
        ? `${nome}: as certidões não vieram`
        : `${nome}: certidões prontas${n.pendencias ? `, ${n.pendencias} com pendência` : ''}`,
    descricao: partes.join(' · ') || 'Abra os documentos para ver.',
  };
}

/** O preço caiu numa correção de dados: quem é dono da operação refaz. */
export function avisoRefazerPreco(credor: string): TextoAviso {
  return {
    titulo: `${credor.trim() || 'Operação'}: refaça o preço`,
    descricao: 'Os dados do processo foram corrigidos.',
  };
}

/** O CPF mudou: as certidões que já tinham chegado eram do CPF antigo. */
export function avisoJuntarCertidoes(credor: string): TextoAviso {
  return {
    titulo: `${credor.trim() || 'Operação'}: junte as certidões de novo`,
    descricao: 'O CPF do credor foi corrigido. As certidões e o Serasa de antes não valem.',
  };
}

/** Corrigiram um dado enquanto o advogado analisa: ele sabe o que mudou. */
export function avisoDadosCorrigidos(
  credor: string,
  mudou: readonly string[],
  numeroMudou: boolean,
): TextoAviso {
  return {
    titulo: `${credor.trim() || 'Operação'}: os dados foram corrigidos`,
    descricao: `Mudou: ${mudou.join(', ')}.${
      numeroMudou ? ' Se já enviou os autos, envie de novo.' : ''
    }`,
  };
}

/** Quantas linhas em cada situação (lib/conferencia/tipos.ts). Chave que falta = zero. */
export type ContagemConferencia = Partial<Record<Situacao | 'pendente' | 'erro', number>>;

/**
 * Aviso para quem subiu a planilha: "Planilha conferida: lista de Alagoas" /
 * "1.432 sem sinal de venda · 300 que o credor já vendeu".
 */
export function avisoConferencia(nome: string, n: ContagemConferencia): TextoAviso {
  const partes: [number, string][] = [
    [n.livre ?? 0, 'sem sinal de venda'],
    [n.so_advogado ?? 0, 'em que só o advogado vendeu'],
    [n.credor_vendeu ?? 0, 'que o credor já vendeu'],
    [n.em_analise ?? 0, 'com venda em análise'],
    [n.conferir ?? 0, 'para conferir'],
    [n.sem_publicacao ?? 0, 'sem publicação'],
    [n.erro ?? 0, 'que não deu para consultar: tente de novo'],
  ];
  return {
    titulo: `Planilha conferida: ${nome.trim() || 'sua lista'}`,
    descricao:
      partes
        .filter(([qtd]) => qtd > 0)
        .map(([qtd, texto]) => `${qtd.toLocaleString('pt-BR')} ${texto}`)
        .join(' · ') || 'Abra para ver o resultado.',
  };
}
