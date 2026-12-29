/**
 * Resumo pronto da operação pra análise de investimento (pedido do Renato na
 * reunião de 03/12/2026): "parecer final juntando tudo" — orçamento
 * conferido, parecer jurídico, análise fiscal e valores — mais o parecer de
 * investimento dele.
 *
 * Puro: recebe o que a página já carregou e devolve os blocos pra tela e o
 * texto-base que o Renato pode usar no parecer dele e editar.
 */

import {
  conferenciaNoResumo,
  semConferencia,
  type ParaConferir,
} from '@/lib/certidoes/conferencia';
import { linhasDoResumo, precisaDeGente, type SituacaoCertidao } from '@/lib/certidoes/situacao';

export type ParecerResumo = {
  tipo: 'juridico' | 'fiscal' | 'investimento';
  decisao: 'aprovado' | 'reprovado';
  texto: string;
  autor: string | null;
  data: string; // ISO
};

export type DadosResumo = {
  cedente: string;
  numeroProcesso: string;
  /** precatorio, rpv, pre_precatorio… (o nome que aparece no resumo). */
  tipo: string;
  enteDevedor: string | null;
  esfera: string | null;
  loa: number | null;
  dataExpedicaoOficio: string | null; // yyyy-mm-dd
  valorOficio: number;
  valorAtualizado: number | null;
  liquido: number | null;
  competencia: string | null; // yyyy-mm
  preco: number | null;
  precoAceito: boolean | null;
  pareceres: ParecerResumo[];
  cedenteCompleto: boolean;
  certidoesCompletas: boolean;
  /** O que os órgãos responderam nas certidões puxadas pela plataforma. */
  certidoes?: SituacaoCertidao[];
  /** Os arquivos que só uma pessoa lê (o parceiro externo não recebe). */
  conferir?: ParaConferir[];
  /** Deu erro ao ler as respostas: o bloco não pode parecer em ordem. */
  certidoesSemLer?: boolean;
  /** O que foi corrigido depois de o credor aceitar o preço (só para a equipe). */
  correcoes?: string[];
  /** Quando a operação chegou ao jurídico pela última vez (ISO). */
  foiAoJuridicoEm?: string;
};

export type Situacao = 'ok' | 'atencao' | 'falta';

export type BlocoResumo = {
  titulo: string;
  situacao: Situacao;
  linhas: string[];
  /**
   * Só para a tela: fica fora do texto-base, que vira o parecer da compra e
   * que o parceiro externo lê.
   */
  avisos?: string[];
};

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });
const dataBR = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const competenciaBR = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`;

/** O parecer mais recente de um tipo. */
function ultimo(pareceres: ParecerResumo[], tipo: ParecerResumo['tipo']) {
  return [...pareceres]
    .filter((p) => p.tipo === tipo)
    .sort((a, b) => b.data.localeCompare(a.data))[0];
}

export function montarResumoInvestimento(d: DadosResumo): {
  blocos: BlocoResumo[];
  texto: string;
} {
  // 1. Orçamento
  const orcamento: BlocoResumo = {
    titulo: 'Orçamento',
    situacao: d.loa ? 'ok' : 'falta',
    linhas: [
      d.loa
        ? `${d.tipo.includes('rpv') ? 'RPV' : 'Precatório'} na LOA ${d.loa}`
        : 'Ano da LOA não informado',
      [d.enteDevedor, d.esfera ? d.esfera.toLowerCase() : null].filter(Boolean).join(' · ') ||
        'Devedor não informado',
      d.dataExpedicaoOficio
        ? `Ofício expedido em ${dataBR(d.dataExpedicaoOficio)}`
        : 'Data de expedição do ofício não informada',
    ],
  };

  // 2. Jurídico
  const pj = ultimo(d.pareceres, 'juridico');
  // Voltou por causa de uma correção e seguiu sem parecer novo ("Mudar etapa").
  const parecerVelho =
    pj !== undefined && !!d.foiAoJuridicoEm && Date.parse(pj.data) < Date.parse(d.foiAoJuridicoEm);
  const juridico: BlocoResumo = pj
    ? {
        titulo: 'Jurídico',
        situacao: pj.decisao === 'aprovado' && !parecerVelho ? 'ok' : 'atencao',
        avisos: parecerVelho ? ['A operação voltou ao jurídico depois deste parecer.'] : [],
        linhas: [
          `${pj.decisao === 'aprovado' ? 'Aprovado' : 'Não aprovado'} por ${pj.autor ?? 'jurídico'} em ${dataBR(pj.data)}`,
          pj.texto,
        ],
      }
    : { titulo: 'Jurídico', situacao: 'falta', linhas: ['Sem parecer jurídico registrado'] };

  // 3. Fiscal
  const pf = ultimo(d.pareceres, 'fiscal');
  const docs = [
    d.cedenteCompleto ? 'documentos do cedente completos' : 'faltam documentos do cedente',
    d.certidoesCompletas ? 'certidões e Serasa anexados' : 'faltam certidões ou Serasa',
  ];
  const puxadas = d.certidoes ?? [];
  const respostas = d.certidoesSemLer
    ? ['Não deu para ler as respostas das certidões. Atualize a página']
    : linhasDoResumo(puxadas);
  // O que ainda precisa de gente nunca aparece "em ordem" para o Renato.
  const emOrdem = !d.certidoesSemLer && !puxadas.some(precisaDeGente);
  const lidas = pf ? conferenciaNoResumo(d.conferir ?? [], pf) : null;
  const fiscal: BlocoResumo = pf
    ? {
        titulo: 'Fiscal',
        situacao:
          pf.decisao === 'aprovado' &&
          d.cedenteCompleto &&
          d.certidoesCompletas &&
          emOrdem &&
          !lidas?.falta
            ? 'ok'
            : 'atencao',
        linhas: [
          semConferencia(pf.texto),
          ...(lidas?.linhas ?? []),
          `${docs[0][0].toUpperCase()}${docs[0].slice(1)}; ${docs[1]}`,
          // O parecer já costuma trazer a pendência por escrito: não repete.
          ...respostas.filter((r) => !pf.texto.includes(r)),
        ],
      }
    : {
        titulo: 'Fiscal',
        situacao: 'falta',
        linhas: [
          'Sem análise fiscal registrada',
          `${docs[0][0].toUpperCase()}${docs[0].slice(1)}; ${docs[1]}`,
          ...respostas,
        ],
      };

  // 4. Valores
  const pctLiquido =
    d.preco !== null && d.liquido ? Math.round((d.preco / d.liquido) * 1000) / 10 : null;
  const correcoes = d.correcoes ?? [];
  const valores: BlocoResumo = {
    titulo: 'Valores',
    situacao:
      d.preco !== null && d.precoAceito === true && d.liquido !== null && !correcoes.length
        ? 'ok'
        : 'atencao',
    avisos: correcoes,
    linhas: [
      `Valor do ofício: ${brl(d.valorOficio)}`,
      d.valorAtualizado !== null
        ? `Atualizado${d.competencia ? ` até ${competenciaBR(d.competencia)}` : ''}: ${brl(d.valorAtualizado)}`
        : 'Valor atualizado indisponível',
      d.liquido !== null ? `Líquido cedível: ${brl(d.liquido)}` : 'Líquido cedível indisponível',
      d.preco !== null
        ? `Preço ${d.precoAceito ? 'aceito pelo credor' : 'proposto'}: ${brl(d.preco)}${pctLiquido !== null ? ` (${String(pctLiquido).replace('.', ',')}% do líquido)` : ''}`
        : 'Sem preço definido',
    ],
  };

  const blocos = [orcamento, juridico, fiscal, valores];

  const texto = [
    `Parecer de investimento — ${d.cedente} (processo ${d.numeroProcesso})`,
    '',
    ...blocos.flatMap((b) => [`${b.titulo}: ${b.linhas.join('. ')}.`.replace(/\.\./g, '.'), '']),
    'Conclusão: ',
  ].join('\n');

  return { blocos, texto };
}

/**
 * O rascunho termina em "Conclusão:" para o Renato completar. Se ele decide
 * sem escrever nada ali, a conclusão é o botão que ele clicou: sem isso o
 * parecer ficava gravado com a conclusão em branco (teste de 23/12/2026).
 * Conclusão escrita, ou texto sem essa linha no fim, volta como veio.
 */
export function fecharConclusao(texto: string, decisao: 'aprovado' | 'reprovado'): string {
  const t = texto.trimEnd();
  if (!/(^|\n)Conclusão:$/.test(t)) return texto;
  return `${t} ${decisao === 'aprovado' ? 'compra aprovada.' : 'compra não aprovada.'}`;
}
