/**
 * O checklist ao lado da conversa (ideia do Mateo, 29/12/2026): em que fase o
 * credor está e o que falta para passar para a próxima.
 *
 * São 5 fases, e cada uma junta etapas que já existem no CRM e na operação. Não
 * há etapa nova nem nada para marcar à mão: cada item lê o que a plataforma já
 * sabe, com a mesma conta de documentos que trava a operação (blocos.ts).
 *
 * Puro: recebe o que a página leu e devolve o que desenhar.
 */
import { doItem, itensDoBloco } from '@/lib/documentos/blocos';
import { TAREFA } from '@/lib/fluxo/passagens';
import type { DadosColetados } from '@/lib/whatsapp/robo/schema';
import { primeiroNome } from './mensagem';
import {
  perguntasDoCredor,
  problemaDoCredor,
  prontoParaVirar,
  type Pergunta,
} from './qualificacao';

export const FASES = [
  { chave: 'qualificar', nome: 'Qualificar' },
  { chave: 'proposta', nome: 'Proposta' },
  { chave: 'documentos', nome: 'Documentos' },
  { chave: 'certidoes', nome: 'Certidões' },
  { chave: 'assinatura', nome: 'Assinatura e pagamento' },
] as const;

export type ChaveFase = (typeof FASES)[number]['chave'];

export type OperacaoDaFase = {
  id: string;
  etapa_atual: string;
  tipo: string;
  preco_proposto: number | string | null;
  preco_aceito: boolean | null;
  juridico_id: string | null;
  responsavel_atual_id: string | null;
  cartorio_em: string | null;
  cedente_estado_civil: string | null;
  cedente_data_nascimento: string | null;
  /** Tipos de documento já anexados. */
  documentos: string[];
  /** Certidões que o órgão respondeu sem dar papel: contam como entregues. */
  certidoesSemPapel: string[];
  /** Títulos das tarefas ainda abertas. */
  tarefasAbertas: string[];
};

export type EntradaChecklist = {
  leadId: string;
  nome: string;
  /** Etapa do credor no CRM. */
  status: string;
  /** Já saiu mensagem nossa nesta conversa. */
  escrevemos: boolean;
  /** O credor já escreveu nesta conversa. */
  respondeu: boolean;
  /** O que o credor já contou nesta conversa, ao robô ou a uma pessoa. */
  dados: DadosColetados | null;
  /** null: o credor ainda não virou operação. */
  operacao: OperacaoDaFase | null;
  /** aaaa-mm-dd. */
  hojeIso: string;
};

export type ItemFase = {
  chave: string;
  rotulo: string;
  /** 'espera': depende de outra pessoa, o estagiário não tem o que fazer. */
  estado: 'feito' | 'falta' | 'espera';
  /** Com quem está (na espera), quantos já tem, ou a data marcada. */
  nota?: string;
};

export type AcaoFase =
  /** Leva para o cadastro com o credor preenchido. `pronto`: quer a proposta. */
  | { tipo: 'virar_operacao'; href: string; pronto: boolean }
  /** Escreve a mensagem na caixa de resposta; quem envia é a pessoa. */
  | { tipo: 'escrever'; rotulo: string; mensagem: string }
  | { tipo: 'abrir'; rotulo: string; href: string };

export type ChecklistFase =
  | { situacao: 'encerrada'; titulo: string; itens: ItemFase[]; acoes: AcaoFase[] }
  | { situacao: 'concluida'; titulo: string; acoes: AcaoFase[] }
  | {
      situacao: 'andando';
      /** Posição em FASES. */
      fase: number;
      itens: ItemFase[];
      /** Só na fase Qualificar. */
      perguntas: Pergunta[];
      /** O credor disse algo que para o negócio: "Só o dono do processo pode vender". */
      problema: string | null;
      /** Quantos itens dependem de quem está na conversa. */
      faltam: number;
      /** A operação andou, mas ficou documento do credor para trás. */
      faltaDocumento: boolean;
      acoes: AcaoFase[];
    };

const diaHora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

const item = (chave: string, rotulo: string, feito: boolean, nota?: string): ItemFase => ({
  chave,
  rotulo,
  estado: feito ? 'feito' : 'falta',
  ...(nota ? { nota } : {}),
});

const espera = (chave: string, rotulo: string, nota: string): ItemFase => ({
  chave,
  rotulo,
  estado: 'espera',
  nota,
});

/** Como o documento aparece no checklist e como é pedido ao credor. */
const DOCUMENTO: Record<string, { rotulo: string; pedido: string }> = {
  rg: { rotulo: 'RG e CPF, ou CNH', pedido: 'RG e CPF, ou a CNH (frente e verso)' },
  certidao_nascimento: {
    rotulo: 'Certidão de nascimento',
    pedido: 'Certidão de nascimento',
  },
  certidao_casamento: { rotulo: 'Certidão de casamento', pedido: 'Certidão de casamento' },
  documento_conjuge: {
    rotulo: 'RG e CPF do cônjuge',
    pedido: 'RG e CPF, ou a CNH, de quem é casado com você',
  },
  comprovante_bancario: {
    rotulo: 'Comprovante do banco',
    pedido:
      'Comprovante da sua conta no banco: pode ser um print do aplicativo com seu nome, agência e conta',
  },
  comprovante_residencia: {
    rotulo: 'Comprovante de residência',
    pedido: 'Comprovante de residência: conta de luz, água ou telefone dos últimos 3 meses',
  },
  laudo_medico: { rotulo: 'Laudo médico', pedido: 'Laudo médico recente' },
};

type DocumentoDoCredor = { tipo: string; rotulo: string; pedido: string; feito: boolean };

/**
 * Os documentos obrigatórios do credor. Sem o estado civil ninguém sabe qual
 * certidão serve: vale a de nascimento ou a de casamento, e o pedido cita as duas.
 * Com divorciado e viúvo é igual.
 */
export function documentosDoCredor(op: OperacaoDaFase, hojeIso: string): DocumentoDoCredor[] {
  const tem = new Set(op.documentos);
  return itensDoBloco('cedente', {
    tipoAtivo: op.tipo,
    estadoCivil: op.cedente_estado_civil,
    dataNascimento: op.cedente_data_nascimento,
    hojeIso,
  })
    .filter((i) => i.obrigatorio)
    .map((i) => {
      if (i.tipo === 'certidao_nascimento' && !op.cedente_estado_civil)
        return {
          tipo: i.tipo,
          rotulo: 'Certidão de nascimento ou casamento',
          pedido: 'Certidão de nascimento ou, se você for casado no papel, a de casamento',
          feito: tem.has('certidao_nascimento') || tem.has('certidao_casamento'),
        };
      if (i.tambemVale)
        return {
          tipo: i.tipo,
          rotulo: i.label,
          pedido: i.label,
          feito: op.documentos.some((t) => doItem(i, t)),
        };
      const d = DOCUMENTO[i.tipo];
      return {
        tipo: i.tipo,
        rotulo: d?.rotulo ?? i.label,
        pedido: d?.pedido ?? i.label,
        feito: tem.has(i.tipo),
      };
    })
    .sort((a, b) => Number(b.tipo === 'rg') - Number(a.tipo === 'rg'));
}

const VENDA: Record<string, string> = { precatorio: 'do seu precatório', rpv: 'da sua RPV' };

/** A mensagem pedindo só o que falta. null quando não falta nada. */
export function mensagemPedindoDocumentos(
  nome: string,
  tipoAtivo: string,
  docs: Pick<DocumentoDoCredor, 'pedido' | 'feito'>[],
): string | null {
  const faltam = docs.filter((d) => !d.feito);
  if (faltam.length === 0) return null;
  const um = faltam.length === 1;
  const quem = primeiroNome(nome);
  const abertura = docs.some((d) => d.feito)
    ? `Já recebi parte dos documentos. Ainda ${um ? 'falta' : 'faltam'}:`
    : `Para seguir com a venda ${VENDA[tipoAtivo] ?? 'do seu crédito'}, preciso ${
        um ? 'deste documento' : 'destes documentos'
      }:`;
  return [
    `Oi${quem ? `, ${quem}` : ''}! ${abertura}`,
    faltam.map((d) => `• ${d.pedido}`).join('\n'),
    'Pode mandar foto por aqui mesmo, com o papel inteiro aparecendo. Nunca mande senha nem código do banco.',
  ].join('\n\n');
}

const faseDe = (chave: ChaveFase) => FASES.findIndex((f) => f.chave === chave);

const andando = (
  chave: ChaveFase,
  itens: ItemFase[],
  acoes: AcaoFase[],
  {
    faltaDocumento = false,
    perguntas = [],
    problema = null,
  }: { faltaDocumento?: boolean; perguntas?: Pergunta[]; problema?: string | null } = {},
): ChecklistFase => ({
  situacao: 'andando',
  faltaDocumento,
  fase: faseDe(chave),
  itens,
  perguntas,
  problema,
  faltam:
    itens.filter((i) => i.estado === 'falta').length +
    perguntas.filter((p) => p.resposta === null).length,
  acoes,
});

export function checklistDaFase(e: EntradaChecklist): ChecklistFase | null {
  const { operacao: op } = e;
  const fase = op ? faseDaOperacao(e, op) : faseAntesDaOperacao(e);
  // "Abrir a operação" está sempre no mesmo lugar, em qualquer fase.
  if (fase && op)
    fase.acoes.push({ tipo: 'abrir', rotulo: 'Abrir a operação', href: `/operacoes/${op.id}` });
  return fase;
}

/** Qualificar dura até virar operação (Mateo, 29/12/2026). */
function faseAntesDaOperacao(e: EntradaChecklist): ChecklistFase | null {
  if (e.status === 'perdido')
    return { situacao: 'encerrada', titulo: 'Credor perdido', itens: [], acoes: [] };
  // Virou operação, mas ela é de outra pessoa: melhor não dizer nada do que chutar.
  if (e.status === 'ganho') return null;

  const perguntas = perguntasDoCredor(e.dados, e.status);
  const problema = problemaDoCredor(perguntas);
  const quem = primeiroNome(e.nome);
  const acoes: AcaoFase[] = problema
    ? problema.rotulo && problema.pedido
      ? [
          {
            tipo: 'escrever',
            rotulo: problema.rotulo,
            mensagem: `Oi${quem ? `, ${quem}` : ''}! ${problema.pedido}`,
          },
        ]
      : []
    : [
        {
          tipo: 'virar_operacao',
          href: `/operacoes/nova?lead_id=${e.leadId}`,
          pronto: prontoParaVirar(perguntas),
        },
      ];
  return andando(
    'qualificar',
    e.respondeu
      ? [item('resposta', 'Credor respondeu', true)]
      : [
          item('falar', 'Falar com o credor', e.escrevemos || e.status !== 'novo'),
          item('resposta', 'Credor respondeu', false),
        ],
    acoes,
    { perguntas, problema: problema?.titulo ?? null },
  );
}

function faseDaOperacao(e: EntradaChecklist, op: OperacaoDaFase): ChecklistFase | null {
  const naOperacao = `/operacoes/${op.id}`;
  const abrir = (rotulo: string, href = naOperacao): AcaoFase => ({ tipo: 'abrir', rotulo, href });
  // Sem o estado civil no cadastro, vale o que o credor disse na conversa.
  const docs = documentosDoCredor(
    { ...op, cedente_estado_civil: op.cedente_estado_civil ?? e.dados?.estado_civil ?? null },
    e.hojeIso,
  );
  const mensagem = mensagemPedindoDocumentos(e.nome, op.tipo, docs);
  const pedir: AcaoFase[] = mensagem
    ? [{ tipo: 'escrever', rotulo: 'Escrever o pedido', mensagem }]
    : [];
  const itensDosDocs = docs.map((d) => item(d.tipo, d.rotulo, d.feito));

  switch (op.etapa_atual) {
    case 'cancelada': {
      // Compra reprovada: falta contar ao credor.
      const avisar = op.tarefasAbertas.some((t) => t.startsWith(TAREFA.avisarCredor));
      return {
        situacao: 'encerrada',
        titulo: 'Operação cancelada',
        itens: avisar ? [item('avisar', 'Avisar que a compra não vai sair', false)] : [],
        acoes: [],
      };
    }

    case 'finalizada':
      return { situacao: 'concluida', titulo: 'Credor pago', acoes: [] };

    case 'precificacao':
    case 'aceite': {
      const mandou = op.etapa_atual === 'aceite';
      if (!mandou || op.preco_aceito !== true) {
        const recusou = mandou && op.preco_aceito === false;
        return andando(
          'proposta',
          [
            item('operacao', 'Criar a operação', true),
            item('preco', 'Definir o preço', op.preco_proposto !== null),
            item('proposta', 'Mandar a proposta', mandou),
            recusou
              ? item('aceite', 'Negociar outro preço', false, 'recusou')
              : item('aceite', 'Credor aceitou o preço', false),
          ],
          [
            abrir(
              recusou
                ? 'Mudar o preço'
                : mandou
                  ? 'Registrar a resposta'
                  : op.preco_proposto === null
                    ? 'Definir o preço'
                    : 'Mandar a proposta',
            ),
          ],
        );
      }
      return andando(
        'documentos',
        [item('juridico', 'Enviar para o jurídico', false), ...itensDosDocs],
        [...pedir, abrir('Enviar para o jurídico')],
      );
    }

    case 'due_diligence_juridica': {
      const devolvida = op.juridico_id !== null && op.responsavel_atual_id !== op.juridico_id;
      const doJuridico: ItemFase =
        op.juridico_id === null
          ? item('juridico', 'Enviar para o jurídico', false)
          : devolvida
            ? item('juridico', 'Responder o jurídico', false)
            : espera('juridico', 'Parecer do jurídico', 'com o advogado');
      return andando(
        'documentos',
        [...itensDosDocs, doJuridico],
        [
          ...pedir,
          op.juridico_id === null
            ? abrir('Enviar para o jurídico')
            : devolvida
              ? abrir('Responder o jurídico')
              : abrir('Abrir os documentos', `${naOperacao}/documentos?bloco=cedente`),
        ],
      );
    }

    case 'due_diligence_fiscal': {
      const tem = new Set([...op.documentos, ...op.certidoesSemPapel]);
      const obrigatorias = itensDoBloco('certidoes', {
        tipoAtivo: op.tipo,
        hojeIso: e.hojeIso,
      }).filter((i) => i.obrigatorio);
      const certidoes = obrigatorias.filter((i) => i.tipo !== 'serasa');
      const prontas = certidoes.filter((i) => tem.has(i.tipo)).length;
      const itens = [
        // O que o credor já mandou não volta para a lista; o que ficou para trás, sim.
        ...itensDosDocs.filter((i) => i.estado !== 'feito'),
        ...(mensagem ? [] : [item('documentos', 'Documentos do credor', true)]),
        item(
          'certidoes',
          'Certidões',
          prontas === certidoes.length,
          `${prontas} de ${certidoes.length}`,
        ),
        item('serasa', 'Serasa', tem.has('serasa')),
      ];
      const tudo = itens.every((i) => i.estado === 'feito');
      return andando(
        'certidoes',
        [...itens, item('analise', 'Enviar para análise', false)],
        [
          ...pedir,
          tudo
            ? abrir('Enviar para análise')
            : abrir('Abrir as certidões', `${naOperacao}/documentos?bloco=certidoes`),
        ],
        { faltaDocumento: mensagem !== null },
      );
    }

    case 'analise_investimento':
    case 'cartorio':
    case 'pagamento': {
      const ordem = ['analise_investimento', 'cartorio', 'pagamento'].indexOf(op.etapa_atual);
      const marcado = op.cartorio_em ? diaHora.format(new Date(op.cartorio_em)) : undefined;
      const assinou = ordem === 2 || op.documentos.includes('escritura_cessao');
      const vez = (n: number, i: ItemFase): ItemFase =>
        n > ordem ? espera(i.chave, i.rotulo, 'depois') : i;
      return andando(
        'assinatura',
        [
          ordem === 0
            ? espera('compra', 'Aprovar a compra', 'em decisão')
            : item('compra', 'Aprovar a compra', true),
          vez(1, item('cartorio', 'Marcar o cartório', ordem === 2 || !!marcado, marcado)),
          vez(1, item('escritura', 'Anexar a escritura assinada', assinou)),
          ordem === 2
            ? espera('pagamento', 'Pagar o credor', 'com a gestão')
            : espera('pagamento', 'Pagar o credor', 'depois'),
        ],
        [
          ...(ordem !== 1
            ? []
            : [
                abrir(
                  !marcado
                    ? 'Marcar o cartório'
                    : assinou
                      ? 'Enviar para pagamento'
                      : 'Anexar a escritura',
                ),
              ]),
        ],
      );
    }

    default:
      return null;
  }
}
