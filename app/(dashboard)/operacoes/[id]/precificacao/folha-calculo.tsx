import { AlertTriangle, FileText, Calculator, Pencil, Hash } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ComoFunciona, type TopicoAjuda } from '@/components/ui/como-funciona';
import type { LinhaCascata, OrigemValor, ResultadoCascata } from '@/lib/precificacao/tipos';
import type { PrecoSugerido, SituacaoProposta } from '@/lib/precificacao/desagio';
import { CampoPreco } from './campo-preco';

/**
 * A conta, aberta.
 *
 * O formato imita um cálculo de contadoria judicial de propósito: é o
 * documento que um advogado sabe conferir. Caixa preta que cospe um número
 * final não serve — ele confere, não encontra de onde saiu, e volta pro Excel.
 *
 * Cada linha carrega três coisas além do valor: de onde o número veio, o
 * dispositivo que obriga aquela dedução a existir, e quanto ela pesa sobre o
 * crédito. O peso é o que permite ver que honorário levou 20% e imposto 6%
 * sem abrir calculadora.
 */

type Operacao = {
  id: string;
  numeroProcesso: string;
  cedente: string;
  tipo: string;
  natureza: string | null;
  especie: string | null;
  tribunal: string;
  enteDevedor: string | null;
  loa: number | null;
  dataBase: string | null;
  indice: string | null;
  percentualAquisicao: number | null;
  precoProposto: number | null;
  precoAceito: boolean | null;
  precoDefinidoEm: string | null;
  precoDefinidoPor: string | null;
  precoJustificativa: string | null;
  etapaAtual: string;
};

const fmtBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const fmtData = (iso: string) => {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
};

/** 2026-09-01 vira 09/2026 */
const fmtCompetencia = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`;

/**
 * Os blocos da conta, na ordem de leitura. Separar importa porque o
 * principal está na posição da data-base e as deduções incidem sobre o
 * valor já corrigido — misturar os dois na mesma coluna de percentual faz
 * quem confere perder o fio.
 */
const GRUPOS = [
  { id: 'data_base' as const, titulo: 'Como o ofício entregou' },
  { id: 'atualizacao' as const, titulo: 'Atualização até hoje' },
  { id: 'deducoes' as const, titulo: 'O que sai do credor' },
  { id: 'resultado' as const, titulo: 'Resultado' },
];

const ROTULO_INDICE: Record<string, string> = {
  selic: 'Selic',
  ipca: 'IPCA',
  ipca_15: 'IPCA-15',
  inpc: 'INPC',
  poupanca: 'Poupança',
  tr: 'TR',
};

/** "Como esta conta foi feita": um bloco por assunto (correção, data, imposto, honorários). */
function topicosDaConta({
  metodoFator,
  indice,
  competenciaFinal,
  truncado,
}: {
  metodoFator: string | null;
  indice: string | null;
  competenciaFinal: string | null;
  truncado: boolean;
}): TopicoAjuda[] {
  return [
    metodoFator === 'regimes'
      ? {
          titulo: 'Correção',
          texto:
            'Mês a mês, pela regra de cada período: IPCA-E e juros da poupança até nov/2021, Selic de dez/2021 até o corte da EC 136 (ago/2025 para estados e municípios, set/2025 para a União) e IPCA + 2% a.a. depois, sem os juros no período de graça (Res. CNJ 303/2019 e Prov. CNJ 207/2025). Cada período tem sua linha acima.',
        }
      : {
          titulo: 'Correção',
          texto: (
            <>
              Pelo índice que o ofício determina
              {indice && (
                <strong className="text-neutral-900"> ({ROTULO_INDICE[indice] ?? indice})</strong>
              )}
              {metodoFator === 'numero_indice'
                ? ', pela razão entre números-índice'
                : metodoFator === 'encadeamento'
                  ? ', encadeando as variações mensais'
                  : ''}
              .
            </>
          ),
        },
    ...(competenciaFinal
      ? [
          {
            titulo: 'Data da conta',
            texto: (
              <>
                Conta atualizada até{' '}
                <strong className="text-neutral-900">{fmtCompetencia(competenciaFinal)}</strong>
                {truncado
                  ? ', que é a última competência publicada. O índice de um mês só sai no mês seguinte, então essa é a posição mais recente possível hoje.'
                  : '.'}
              </>
            ),
          },
        ]
      : []),
    {
      titulo: 'Imposto',
      texto:
        'Incide sobre o principal atualizado — juros de mora em verba alimentar não são renda tributável (STF, Tema 808).',
    },
    {
      titulo: 'Honorários sucumbenciais',
      texto:
        'Não aparecem como dedução: no ofício eles são beneficiário próprio e recebem direto do ente devedor.',
    },
  ];
}

/** Selo de procedência. É o que diferencia número lido de número calculado. */
function SeloOrigem({ origem }: { origem: OrigemValor }) {
  const def: Record<OrigemValor, { texto: string; cls: string; Icone: typeof FileText }> = {
    oficio: {
      texto: 'ofício',
      cls: 'border-sky-200 bg-sky-50 text-sky-700',
      Icone: FileText,
    },
    calculado: {
      texto: 'calculado',
      cls: 'border-neutral-200 bg-neutral-50 text-neutral-700',
      Icone: Calculator,
    },
    digitado: {
      texto: 'digitado',
      cls: 'border-amber-200 bg-amber-50 text-amber-700',
      Icone: Pencil,
    },
    falta: {
      texto: 'falta',
      cls: 'border-red-200 bg-red-50 text-red-700',
      Icone: AlertTriangle,
    },
  };
  const { texto, cls, Icone } = def[origem];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-medium ${cls}`}
    >
      <Icone className="size-3" />
      {texto}
    </span>
  );
}

function Linha({ l }: { l: LinhaCascata }) {
  const ehSubtotal = l.destaque === true;
  const ehFalta = l.origem === 'falta';

  return (
    <div
      className={`grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 px-5 py-3 sm:grid-cols-[1fr_90px_170px] ${
        ehSubtotal ? 'bg-neutral-50' : ''
      } ${ehFalta ? 'bg-red-50/40' : ''}`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`text-sm ${ehSubtotal ? 'font-semibold text-neutral-900' : 'text-neutral-800'}`}
          >
            {l.sinal !== '=' && <span className="mr-1 text-neutral-500">{l.sinal}</span>}
            {l.rotulo}
          </span>
          <SeloOrigem origem={l.origem} />
        </div>
        {(l.detalhe || l.norma) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-neutral-600">
            {l.detalhe && <span>{l.detalhe}</span>}
            {l.norma && (
              <span className="inline-flex items-center gap-1 text-xs text-neutral-500">
                <Hash className="size-3" />
                {l.norma}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="hidden text-right text-sm text-neutral-500 tabular-nums sm:block">
        {/* Linhas da data-base não ganham percentual: a base delas é outra,
            e misturar as duas na mesma coluna confunde quem confere. */}
        {l.grupo !== 'data_base' && l.percentualDoTotal !== undefined
          ? `${l.percentualDoTotal.toFixed(2)}%`
          : ''}
      </div>

      <div
        className={`text-right tabular-nums ${
          ehSubtotal ? 'text-base font-semibold text-neutral-900' : 'text-sm text-neutral-800'
        }`}
      >
        {l.valor === null ? (
          <span className="text-sm font-medium text-red-700">—</span>
        ) : (
          fmtBRL(l.valor)
        )}
      </div>
    </div>
  );
}

export function FolhaCalculo({
  operacao,
  cascata,
  dataFinal,
  faltaBase,
  erroFator,
  metodoFator,
  competenciaFinal,
  truncado,
  podeEditar,
  verTeto,
  desagio,
}: {
  operacao: Operacao;
  cascata: ResultadoCascata | null;
  dataFinal: string;
  faltaBase: string[];
  erroFator: string | null;
  metodoFator: string | null;
  competenciaFinal: string | null;
  truncado: boolean;
  podeEditar: boolean;
  /** Admin e gestão veem o teto da gestora; quem negocia vê só a faixa. */
  verTeto: boolean;
  desagio: { situacao: SituacaoProposta; sugestao: PrecoSugerido | null };
}) {
  const liquido = cascata?.liquidoDisponivel ?? null;

  return (
    <div className="space-y-5">
      {/* Cabeçalho */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
          {operacao.cedente}
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-neutral-600">
          <span className="font-mono text-sm">{operacao.numeroProcesso}</span>
          <span>{operacao.tribunal}</span>
          {operacao.enteDevedor && <span>{operacao.enteDevedor}</span>}
          {operacao.loa && <span>LOA {operacao.loa}</span>}
        </div>
      </div>

      {/* Bloqueio de dados faltando */}
      {faltaBase.length > 0 && (
        <div className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <div>
            <div className="font-semibold">
              Não dá pra calcular sem {faltaBase.length === 1 ? 'isto' : 'estes dados'}
            </div>
            <ul className="mt-1.5 list-inside list-disc">
              {faltaBase.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <p className="mt-2 text-red-900">A gestão completa em Corrigir dados.</p>
          </div>
        </div>
      )}

      {erroFator && (
        <div className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <div>
            <div className="font-semibold">A correção monetária não pôde ser aplicada</div>
            <p className="mt-1">{erroFator}</p>
          </div>
        </div>
      )}

      {cascata && (
        <>
          {/* A conta */}
          <Card className="overflow-hidden p-0">
            <CardHeader className="border-b border-neutral-200 bg-white px-5 py-4">
              <CardTitle className="text-base font-semibold">
                Memória de cálculo
                {operacao.dataBase && (
                  <span className="ml-2 text-sm font-normal text-neutral-500">
                    {`de ${fmtData(operacao.dataBase)} até ${
                      competenciaFinal ? fmtCompetencia(competenciaFinal) : fmtData(dataFinal)
                    }`}
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="hidden grid-cols-[1fr_90px_170px] gap-x-4 border-b border-neutral-100 px-5 py-2.5 text-xs font-medium tracking-wide text-neutral-500 uppercase sm:grid">
                <div>Linha</div>
                <div className="text-right">% do crédito</div>
                <div className="text-right">Valor</div>
              </div>
              {GRUPOS.map(({ id, titulo }) => {
                const doGrupo = cascata.linhas.filter((l) => l.grupo === id);
                if (doGrupo.length === 0) return null;
                return (
                  <div key={id}>
                    <div className="border-b border-neutral-100 bg-neutral-50/60 px-5 py-2 text-xs font-semibold tracking-wide text-neutral-600 uppercase">
                      {titulo}
                    </div>
                    <div className="divide-y divide-neutral-100">
                      {doGrupo.map((l) => (
                        <Linha key={l.id} l={l} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* Pendências que não impedem a conta */}
          {cascata.bloqueios.length > 0 && (
            <div className="space-y-2">
              {cascata.bloqueios.map((b) => (
                <div
                  key={b.campo}
                  className={`flex gap-2.5 rounded-lg border p-4 text-sm ${
                    b.impedeTotal
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <span>{b.mensagem}</span>
                </div>
              ))}
            </div>
          )}

          {/* Resultado */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-semibold">Base para a proposta</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-neutral-200 bg-neutral-50 p-5">
                <div className="text-sm font-medium text-neutral-700">Líquido disponível</div>
                <div className="text-2xl font-semibold text-neutral-900 tabular-nums">
                  {liquido === null ? (
                    <span className="text-base text-red-700">não calculável</span>
                  ) : (
                    fmtBRL(liquido)
                  )}
                </div>
              </div>

              {/* O percentual da LOA sugere; quem define o preço é quem salva (RGT-97). */}
              <CampoPreco
                key={`${operacao.precoProposto}:${operacao.precoDefinidoEm}`}
                operacaoId={operacao.id}
                precoAtual={operacao.precoProposto}
                justificativaAtual={operacao.precoJustificativa}
                liquido={liquido}
                precoAceito={operacao.precoAceito}
                definidoEm={operacao.precoDefinidoEm}
                definidoPor={operacao.precoDefinidoPor}
                podeEditar={podeEditar}
                verTeto={verTeto}
                loa={operacao.loa}
                desagio={desagio}
              />
            </CardContent>
          </Card>

          {/* Procedência do cálculo: abre no clique (limpeza visual, 22/12). */}
          <ComoFunciona
            titulo="Como esta conta foi feita"
            topicos={topicosDaConta({
              metodoFator,
              indice: operacao.indice,
              competenciaFinal,
              truncado,
            })}
          />
        </>
      )}

      {!podeEditar && (
        <p className="text-sm text-neutral-700">
          Modo leitura: só admin, gestão, comercial ou broker definem o preço.
        </p>
      )}
    </div>
  );
}
