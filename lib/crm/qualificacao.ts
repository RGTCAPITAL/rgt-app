/**
 * O que qualifica um credor antes de ele virar operação (Mateo, 29/12/2026):
 * as mesmas cinco perguntas que o roteiro obriga o robô a fazer
 * (lib/whatsapp/robo/schema.ts). O robô marca quando é ele que conversa; quando
 * é uma pessoa, ela responde com um clique ao lado da conversa. As duas
 * respostas moram no mesmo lugar, `whatsapp_conversas.dados_coletados`.
 *
 * Quem libera virar operação é o "quer receber a proposta" (Renato, 03/12/2026).
 *
 * Puro.
 */
import {
  CAMPOS_OBRIGATORIOS,
  dadosColetadosSchema,
  type DadosColetados,
} from '@/lib/whatsapp/robo/schema';

export type CampoQualificacao = (typeof CAMPOS_OBRIGATORIOS)[number];
export type ValorResposta = boolean | string;

type Opcao = {
  valor: ValorResposta;
  /** No botão. */
  rotulo: string;
  /** Depois de respondida, em uma linha: "O processo é do credor". */
  dito: string;
  /** 'ruim': para o negócio até alguém resolver. 'espera': ainda não é sim. */
  tom?: 'ruim' | 'espera';
};

export type Pergunta = {
  campo: CampoQualificacao;
  pergunta: string;
  opcoes: Opcao[];
  resposta: ValorResposta | null;
};

const MODELOS: readonly Omit<Pergunta, 'resposta'>[] = [
  {
    campo: 'titularidade_confirmada',
    pergunta: 'O processo é do credor?',
    opcoes: [
      { valor: true, rotulo: 'Sim', dito: 'O processo é do credor' },
      { valor: false, rotulo: 'Não', dito: 'O processo é de outra pessoa', tom: 'ruim' },
    ],
  },
  {
    campo: 'interesse_em_vender',
    pergunta: 'Quer receber a proposta?',
    opcoes: [
      { valor: 'sim', rotulo: 'Sim', dito: 'Quer receber a proposta' },
      { valor: 'nao', rotulo: 'Não', dito: 'Não quer a proposta', tom: 'ruim' },
      { valor: 'talvez', rotulo: 'Vai pensar', dito: 'Vai pensar na proposta', tom: 'espera' },
    ],
  },
  {
    campo: 'cessao_anterior',
    pergunta: 'Já vendeu para outra empresa?',
    opcoes: [
      { valor: true, rotulo: 'Sim', dito: 'Já vendeu para outra empresa', tom: 'ruim' },
      { valor: false, rotulo: 'Não', dito: 'Não vendeu para outra empresa' },
    ],
  },
  {
    campo: 'estado_civil',
    pergunta: 'Estado civil',
    opcoes: [
      { valor: 'solteiro', rotulo: 'Solteiro(a)', dito: 'Solteiro(a)' },
      { valor: 'casado', rotulo: 'Casado(a)', dito: 'Casado(a)' },
      { valor: 'uniao_estavel', rotulo: 'União estável', dito: 'União estável' },
      { valor: 'divorciado', rotulo: 'Divorciado(a)', dito: 'Divorciado(a)' },
      { valor: 'viuvo', rotulo: 'Viúvo(a)', dito: 'Viúvo(a)' },
    ],
  },
  {
    campo: 'tem_advogado_no_processo',
    pergunta: 'Fala com o advogado?',
    opcoes: [
      { valor: true, rotulo: 'Sim', dito: 'Fala com o advogado' },
      { valor: false, rotulo: 'Não', dito: 'Não fala mais com o advogado' },
    ],
  },
];

const PASSOU_NO_CRM = new Set(['qualificado', 'proposta_enviada']);

/** As cinco perguntas, com o que já foi respondido. */
export function perguntasDoCredor(dados: DadosColetados | null, status: string): Pergunta[] {
  return MODELOS.map((m) => {
    let resposta: ValorResposta | null = dados?.[m.campo] ?? null;
    // Alguém já passou o credor para Qualificado no CRM: ele quer a proposta.
    if (m.campo === 'interesse_em_vender' && resposta === null && PASSOU_NO_CRM.has(status))
      resposta = 'sim';
    return { ...m, resposta };
  });
}

/** A opção escolhida; null enquanto ninguém respondeu. */
export const escolhida = (p: Pergunta): Opcao | null =>
  p.opcoes.find((o) => o.valor === p.resposta) ?? null;

/** O que fazer quando a resposta para o negócio, na ordem de gravidade. */
const PROBLEMAS: { campo: CampoQualificacao; titulo: string; rotulo?: string; pedido?: string }[] =
  [
    {
      campo: 'cessao_anterior',
      titulo: 'Não mande proposta: o precatório pode já ter outro dono',
      rotulo: 'Perguntar o que assinou',
      pedido:
        'Você lembra o que assinou com a outra empresa? Se tiver o papel, pode mandar uma foto por aqui.',
    },
    {
      campo: 'titularidade_confirmada',
      titulo: 'Só o dono do processo pode vender',
      rotulo: 'Perguntar de quem é',
      pedido: 'De quem é esse processo? É de alguém da sua família?',
    },
    { campo: 'interesse_em_vender', titulo: 'Não quer a proposta' },
  ];

export type Problema = { titulo: string; rotulo?: string; pedido?: string };

/** A resposta que impede virar operação; null se nada impede. */
export function problemaDoCredor(perguntas: Pergunta[]): Problema | null {
  const ruins = new Set(perguntas.filter((p) => escolhida(p)?.tom === 'ruim').map((p) => p.campo));
  const achado = PROBLEMAS.find((p) => ruins.has(p.campo));
  return achado ? { titulo: achado.titulo, rotulo: achado.rotulo, pedido: achado.pedido } : null;
}

/** O credor quer a proposta (Renato, 03/12/2026) e nada do que ele disse impede. */
export function prontoParaVirar(perguntas: Pergunta[]): boolean {
  return (
    perguntas.some((p) => p.campo === 'interesse_em_vender' && p.resposta === 'sim') &&
    problemaDoCredor(perguntas) === null
  );
}

const VAZIO: DadosColetados = {
  titularidade_confirmada: null,
  interesse_em_vender: null,
  estado_civil: null,
  cessao_anterior: null,
  tem_advogado_no_processo: null,
  acompanhante_familiar: null,
  motivo_da_venda: null,
  devedor_informado: null,
  tribunal_informado: null,
  numero_processo_informado: null,
};

/**
 * Os dados da conversa com a resposta nova; `null` desfaz a resposta. Devolve
 * null se o campo ou o valor não existem (vem do navegador).
 */
export function comResposta(
  atuais: DadosColetados | null,
  campo: string,
  valor: unknown,
): DadosColetados | null {
  const modelo = MODELOS.find((m) => m.campo === campo);
  if (!modelo) return null;
  if (valor !== null && !modelo.opcoes.some((o) => o.valor === valor)) return null;
  const r = dadosColetadosSchema.safeParse({ ...VAZIO, ...atuais, [modelo.campo]: valor });
  return r.success ? r.data : null;
}

/**
 * A resposta anda com o CRM: quis a proposta, vira Qualificado; corrigiu para
 * outra coisa, volta para Em contato. null: não mexe.
 */
export function statusPelaResposta(
  campo: string,
  valor: unknown,
  status: string,
): 'qualificado' | 'em_contato' | null {
  if (campo !== 'interesse_em_vender') return null;
  if (valor === 'sim') return status === 'novo' || status === 'em_contato' ? 'qualificado' : null;
  return status === 'qualificado' ? 'em_contato' : null;
}
