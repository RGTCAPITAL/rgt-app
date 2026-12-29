import Link from 'next/link';
import { Check, ChevronDown, Clock3 } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { FASES, type AcaoFase, type ChecklistFase, type ItemFase } from '@/lib/crm/checklist-fase';
import { cn } from '@/lib/utils';
import { BotaoEscrever, BotaoVirarOperacao } from './acoes-fase';
import { Marca, PARADA } from './parada';
import { PerguntasCredor } from './perguntas-credor';

/**
 * A fase do credor ao lado da conversa e o que falta para a próxima (ideia do
 * Mateo, 29/12/2026). As regras moram em lib/crm/checklist-fase.ts.
 */

/** Verde da área Conversas (components/ui/tons.ts). */
const VERDE = '#14855a';

export type PropsFase = {
  checklist: ChecklistFase;
  conversaId: string;
  /** Enquanto o robô conversa, é ele quem responde as perguntas. */
  roboAtendendo: boolean;
  /** A caixa de resposta aceita texto agora. */
  podeEscrever: boolean;
  demo: boolean;
};

function SeloFalta({ faltam }: { faltam: number }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-full px-2 py-0.5 text-sm font-medium tabular-nums',
        faltam ? 'bg-amber-100 text-amber-900' : 'bg-neutral-100 text-neutral-700',
      )}
    >
      {faltam === 0 ? 'esperando' : faltam === 1 ? 'falta 1' : `faltam ${faltam}`}
    </span>
  );
}

function Itens({ itens }: { itens: ItemFase[] }) {
  return itens.map((i) => (
    <li key={i.chave} className={PARADA}>
      <Marca>
        {i.estado === 'feito' ? (
          <Check className="text-green-700" strokeWidth={3} />
        ) : i.estado === 'espera' ? (
          <Clock3 className="text-neutral-500" />
        ) : (
          <span className="size-4 rounded-full border-2 border-amber-600" />
        )}
      </Marca>
      <span className="min-w-0 py-1">
        <span
          className={i.estado === 'falta' ? 'font-medium text-neutral-900' : 'text-neutral-600'}
        >
          {i.rotulo}
        </span>
        {i.nota && <span className="text-neutral-600 tabular-nums">, {i.nota}</span>}
        <span className="sr-only">
          {i.estado === 'feito' ? ': feito' : i.estado === 'falta' ? ': falta' : ''}
        </span>
      </span>
    </li>
  ));
}

/** O que falta na fase de agora: itens que marcam sozinhos e as perguntas ao credor. */
function OQueFalta({ checklist: c, conversaId, roboAtendendo, demo }: PropsFase) {
  if (c.situacao === 'concluida') return null;
  return (
    <ul>
      <Itens itens={c.itens} />
      {c.situacao === 'andando' && c.perguntas.length > 0 && (
        <PerguntasCredor
          conversaId={conversaId}
          perguntas={c.perguntas}
          podeResponder={!roboAtendendo && !demo}
        />
      )}
    </ul>
  );
}

export function ChecklistDaFase(props: PropsFase) {
  const { checklist: c } = props;
  if (c.situacao === 'encerrada')
    return (
      <div>
        <p className="mb-2 text-base font-semibold text-red-700">{c.titulo}</p>
        <OQueFalta {...props} />
      </div>
    );

  const atual = c.situacao === 'concluida' ? FASES.length : c.fase;
  return (
    <ol>
      {FASES.map((f, i) => {
        // Documento que ficou para trás não ganha o "feito": o item que falta
        // aparece na fase de agora.
        const incompleta =
          c.situacao === 'andando' && c.faltaDocumento && f.chave === 'documentos' && i < atual;
        const feita = i < atual && !incompleta;
        const agora = i === atual;
        const ultima = i === FASES.length - 1;
        return (
          <li
            key={f.chave}
            className={cn('relative', !ultima && (agora ? 'pb-2' : 'pb-1.5'))}
            aria-current={agora ? 'step' : undefined}
          >
            {/* A linha das fases passa por trás das marcas. */}
            {!ultima && (
              <span
                className={cn(
                  'absolute top-7 bottom-0 left-[13px] w-0.5',
                  i < atual ? 'bg-[#14855a]/40' : 'bg-neutral-200',
                )}
                aria-hidden
              />
            )}
            <div className="relative flex min-h-7 items-center gap-3">
              <span
                className={cn(
                  'grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums',
                  feita && 'bg-[#e2f0ea] text-[#14855a]',
                  agora && 'text-white',
                  incompleta && 'bg-white text-amber-800 ring-2 ring-amber-600 ring-inset',
                  i > atual && 'bg-white text-neutral-600 ring-1 ring-neutral-300 ring-inset',
                )}
                style={agora ? { backgroundColor: VERDE } : undefined}
                aria-hidden
              >
                {feita ? <Check className="size-4" strokeWidth={3} /> : i + 1}
              </span>
              <span
                className={cn(
                  'min-w-0 flex-1',
                  agora ? 'text-base font-semibold text-neutral-900' : 'text-neutral-600',
                )}
              >
                {f.nome}
                {feita && <span className="sr-only">: feita</span>}
              </span>
              {incompleta && <span className="text-amber-800">incompleta</span>}
              {agora && c.situacao === 'andando' && !c.problema && <SeloFalta faltam={c.faltam} />}
            </div>
            {agora && (
              <div className="pt-1">
                <OQueFalta {...props} />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Os botões da fase, sempre no mesmo lugar: embaixo, sem rolar. */
export function RodapeDaFase({
  checklist: c,
  roboAtendendo,
  podeEscrever,
  demo,
  className,
}: PropsFase & { className?: string }) {
  const acoes = c.acoes.filter((a) => a.tipo !== 'escrever' || podeEscrever);
  const problema = c.situacao === 'andando' ? c.problema : null;
  if (acoes.length === 0 && !problema) return null;

  const virar = acoes.find((a) => a.tipo === 'virar_operacao');
  // Um botão forte só: o pedido ao credor ou, sem ele, o próximo passo da operação.
  const forte =
    c.situacao === 'andando' && c.faltam > 0 && !acoes.some((a) => a.tipo === 'escrever')
      ? acoes.find((a) => a.tipo === 'abrir' && a.rotulo !== 'Abrir a operação')
      : undefined;
  const botao = (a: AcaoFase) => {
    if (a.tipo === 'virar_operacao')
      return (
        <BotaoVirarOperacao
          key={a.tipo}
          href={a.href}
          pronto={a.pronto}
          roboAtendendo={roboAtendendo}
          desligado={demo}
        />
      );
    if (a.tipo === 'escrever')
      return <BotaoEscrever key={a.tipo} rotulo={a.rotulo} mensagem={a.mensagem} />;
    return (
      <Link
        key={a.rotulo}
        href={demo ? '#' : a.href}
        className={cn(buttonVariants({ variant: a === forte ? 'default' : 'outline' }), 'grow')}
      >
        {a.rotulo}
      </Link>
    );
  };

  return (
    <div
      className={cn(
        'flex shrink-0 flex-wrap items-center gap-2 border-t p-4',
        problema
          ? 'border-red-200 bg-red-50'
          : virar?.pronto
            ? 'border-[#14855a]/30 bg-[#e2f0ea]'
            : 'border-neutral-200 bg-white',
        className,
      )}
    >
      {problema && <p className="basis-full font-medium text-red-800">{problema}</p>}
      {virar && !virar.pronto && (
        <span className="grow font-medium text-neutral-700">Ainda não é operação</span>
      )}
      {acoes.map(botao)}
    </div>
  );
}

/** Sem lugar para a coluna da direita: uma linha que abre a fase de agora, o resumo e os botões. */
export function ChecklistEmLinha({ resumo, ...props }: PropsFase & { resumo: React.ReactNode }) {
  const { checklist: c } = props;
  const andando = c.situacao === 'andando';
  return (
    <details data-fases className="group border-b border-neutral-200 bg-white text-sm xl:hidden">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        {andando && (
          <span className="shrink-0 text-neutral-600 tabular-nums">
            Fase {c.fase + 1} de {FASES.length}
          </span>
        )}
        <span className="min-w-0 truncate font-semibold text-neutral-900">
          {andando ? FASES[c.fase]!.nome : c.titulo}
        </span>
        {andando && !c.problema && <SeloFalta faltam={c.faltam} />}
        <ChevronDown
          className="ml-auto size-4 shrink-0 text-neutral-500 transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="max-h-[45dvh] overflow-y-auto border-t border-neutral-100">
        {resumo}
        <div className="px-4 py-2">
          <OQueFalta {...props} />
        </div>
      </div>
      <RodapeDaFase {...props} className="py-3" />
    </details>
  );
}
