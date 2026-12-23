'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { AlertTriangle, Check, Pencil, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import {
  fmtPercentual,
  fmtVigencia,
  type BaseDesagio,
  type PrecoSugerido,
  type SituacaoProposta,
} from '@/lib/precificacao/desagio';
import { corDoPreco, dentroDaFaixa, reabreResposta } from '@/lib/precificacao/passos-proposta';
import { salvarPrecoProposto } from './actions';

/**
 * Preço proposto ao cedente.
 *
 * Salva sem declarar aceite — que era impossível até agora. O percentual do
 * líquido aparece enquanto se digita, porque é por ele que se decide se o
 * número faz sentido: "R$ 790 mil" não diz nada sozinho, "71% do líquido" diz.
 */

const fmtBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** "face" aqui é o bruto corrigido até hoje — escrito por extenso pra não haver dúvida. */
const rotuloBase = (b: BaseDesagio) =>
  b === 'face' ? 'valor de face atualizado' : 'líquido cedível';

/** "+R$ 12.000,00 (+3,6%)" — o tamanho da divergência em relação ao sugerido. */
function fmtDelta(valor: number, sugerido: number): string {
  const d = valor - sugerido;
  const sinal = d > 0 ? '+' : d < 0 ? '−' : '';
  const pct = sugerido > 0 ? Math.abs((d / sugerido) * 100) : 0;
  return `${sinal}${fmtBRL(Math.abs(d))} (${sinal}${pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%)`;
}

/** Aceita "790.000,00", "790000", "R$ 790.000" — como a pessoa digitar. */
function parseValor(txt: string): number | null {
  const limpo = txt.replace(/[R$\s.]/g, '').replace(',', '.');
  if (!limpo) return null;
  const n = Number(limpo);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function CampoPreco({
  operacaoId,
  precoAtual,
  justificativaAtual,
  liquido,
  precoAceito,
  definidoEm,
  definidoPor,
  podeEditar,
  verTeto,
  loa,
  desagio,
  variante = 'pagina',
  destaque = false,
}: {
  /** 'painel': cartões e botão grande, no topo da operação (desenho da Lajedo). */
  variante?: 'pagina' | 'painel';
  /**
   * No 'painel': "Negociar valores" vira o botão principal (preto). Usado
   * enquanto não há preço (achado 11) ou depois da recusa (achado 22), quando
   * negociar é o passo da vez.
   */
  destaque?: boolean;
  operacaoId: string;
  precoAtual: number | null;
  justificativaAtual: string | null;
  liquido: number | null;
  precoAceito: boolean | null;
  definidoEm: string | null;
  definidoPor: string | null;
  podeEditar: boolean;
  /** Admin e gestão: veem o teto e podem sair da faixa explicando o motivo. */
  verTeto: boolean;
  loa: number | null;
  desagio: { situacao: SituacaoProposta; sugestao: PrecoSugerido | null };
}) {
  const router = useRouter();
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(
    precoAtual !== null ? precoAtual.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '',
  );
  const [justificativa, setJustificativa] = useState(justificativaAtual ?? '');
  const [pending, startTransition] = useTransition();

  const valorDigitado = parseValor(texto);
  const pctDigitado =
    valorDigitado !== null && liquido !== null && liquido > 0
      ? (valorDigitado / liquido) * 100
      : null;

  // Acima do líquido a RGT pagaria mais do que o crédito vale. Não é
  // proibido — pode haver razão comercial —, mas tem que gritar.
  const acimaDoLiquido = pctDigitado !== null && pctDigitado > 100;

  const sugerido = desagio.sugestao?.ok ? desagio.sugestao : null;
  const faixa = sugerido?.faixa ?? null;
  // Dentro da faixa o preço saiu do percentual da LOA (o mínimo, o máximo ou
  // qualquer ponto entre eles): o fator vai junto. Fora dela o preço é de
  // quem digitou, e dizer que veio do percentual seria mentira.
  const naFaixa = dentroDaFaixa(valorDigitado, faixa) === true;
  const fatorParaSalvar = sugerido && naFaixa ? sugerido.fator.id : null;
  const foraDaFaixa = faixa !== null && valorDigitado !== null && !naFaixa;
  // % da base de negociação (líquido ou face), na mesma régua da faixa.
  const pctDaBase =
    sugerido && valorDigitado !== null && sugerido.valorBase > 0
      ? (valorDigitado / sugerido.valorBase / (sugerido.percentualAquisicao / 100)) * 100
      : null;

  function escolherPct(pct: number) {
    if (!sugerido) return;
    const v = Math.round(((sugerido.valorBase * pct) / 100) * sugerido.percentualAquisicao) / 100;
    setTexto(v.toLocaleString('pt-BR', { minimumFractionDigits: 2 }));
  }

  function salvar() {
    if (texto.trim() && valorDigitado === null) {
      toast.error('Não entendi esse valor. Use algo como 790.000,00');
      return;
    }
    if (foraDaFaixa && !verTeto) {
      toast.error('O preço tem que ficar dentro da faixa de oferta desta LOA.');
      return;
    }
    if (foraDaFaixa && !justificativa.trim()) {
      toast.error('Fora da faixa de oferta: explique o motivo no campo ao lado.');
      return;
    }
    startTransition(async () => {
      const res = await salvarPrecoProposto(
        operacaoId,
        valorDigitado,
        justificativa || null,
        fatorParaSalvar,
      );
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        valorDigitado === null
          ? 'Preço removido'
          : reabreResposta({ aceito: precoAceito, antes: precoAtual, novo: valorDigitado })
            ? 'Preço novo salvo. Mande a proposta ao credor.'
            : 'Preço salvo',
      );
      setEditando(false);
      router.refresh();
    });
  }

  function cancelar() {
    setTexto(
      precoAtual !== null ? precoAtual.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '',
    );
    setJustificativa(justificativaAtual ?? '');
    setEditando(false);
  }

  if (!editando && variante === 'painel') {
    const pct = (v: number | null) =>
      v !== null && liquido !== null && liquido > 0
        ? `${((v / liquido) * 100).toFixed(2)}% do líquido cedível`
        : undefined;
    const situacao = desagio.situacao;
    // Achado 10: verde = preço salvo dentro da faixa (ou aceito); vermelho =
    // fora da faixa (ou recusado). Os outros dois quadros ficam neutros.
    const cor = corDoPreco({ preco: precoAtual, faixa, aceito: precoAceito });
    const quadroPagamento =
      cor === 'verde'
        ? { caixa: 'bg-green-50', numero: 'text-green-700' }
        : cor === 'vermelho'
          ? { caixa: 'bg-red-50', numero: 'text-red-700' }
          : { caixa: 'border border-neutral-200 bg-neutral-50', numero: 'text-neutral-900' };
    return (
      <div className="space-y-4">
        {situacao.situacao === 'sem_fator' && (
          <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
            LOA {situacao.loaAno} sem percentual cadastrado: não há faixa de oferta.
          </p>
        )}
        {situacao.situacao === 'desatualizada' && (
          <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
            <strong>Proposta desatualizada:</strong> o percentual da LOA {loa} mudou. Negocie na
            nova faixa.
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
            <div className="text-sm text-neutral-700">Valor líquido cedível</div>
            <div className="mt-1 text-xl font-semibold text-neutral-900 tabular-nums">
              {liquido !== null ? fmtBRL(liquido) : '—'}
            </div>
          </div>
          <div className={`rounded-xl p-4 ${quadroPagamento.caixa}`}>
            <div className="text-sm text-neutral-700">Pagamento ao cedente</div>
            <div className={`mt-1 text-xl font-semibold tabular-nums ${quadroPagamento.numero}`}>
              {precoAtual !== null ? fmtBRL(precoAtual) : '—'}
            </div>
            <div className="mt-1 text-sm text-neutral-600">
              {precoAtual !== null
                ? pct(precoAtual)
                : sugerido
                  ? `a definir · oferta inicial ${fmtBRL(sugerido.preco)}`
                  : 'a definir'}
            </div>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
            <div className="text-sm text-neutral-700">Faixa de oferta</div>
            <div className="mt-1 text-xl font-semibold text-neutral-900 tabular-nums">
              {faixa ? `${fmtPercentual(faixa.minPct)} a ${fmtPercentual(faixa.maxPct)}` : '—'}
            </div>
            <div className="mt-1 text-sm text-neutral-600 tabular-nums">
              {faixa
                ? `${fmtBRL(faixa.precoMin)} a ${fmtBRL(faixa.precoMax)}${verTeto && sugerido ? ` · teto ${fmtPercentual(sugerido.fator.percentual)}` : ''}`
                : 'sem percentual cadastrado'}
            </div>
          </div>
        </div>
        {podeEditar && precoAceito !== true && (
          <Button
            variant={destaque ? 'default' : 'outline'}
            onClick={() => setEditando(true)}
            className="h-12 w-full text-base"
          >
            <TrendingUp className="size-5" />
            Negociar valores
          </Button>
        )}
        {justificativaAtual && (
          <p className="text-sm text-neutral-700">
            <span className="text-neutral-500">Motivo do preço:</span> {justificativaAtual}
          </p>
        )}
      </div>
    );
  }

  if (!editando) {
    const pctAtual =
      precoAtual !== null && liquido !== null && liquido > 0 ? (precoAtual / liquido) * 100 : null;

    return (
      <div className="space-y-3">
        <Sugestao
          desagio={desagio}
          loa={loa}
          precoAtual={precoAtual}
          podeEditar={podeEditar}
          verTeto={verTeto}
        />
        <div className="rounded-lg border border-neutral-200 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-base font-medium text-neutral-900">
                Preço proposto ao cedente
              </div>
              {precoAtual === null ? (
                <p className="mt-1 text-sm text-neutral-500">Sem preço definido</p>
              ) : (
                <div className="mt-1 space-y-0.5 text-sm text-neutral-500">
                  {definidoEm && (
                    <div>
                      definido em {new Date(definidoEm).toLocaleDateString('pt-BR')}
                      {definidoPor ? ` por ${definidoPor}` : ''}
                    </div>
                  )}
                  {justificativaAtual && (
                    <div className="text-neutral-800">{justificativaAtual}</div>
                  )}
                  {precoAceito === true && (
                    <div className="font-medium text-green-700">aceito pelo credor</div>
                  )}
                  {precoAceito === false && (
                    <div className="font-medium text-red-700">recusado pelo credor</div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-lg font-semibold text-neutral-900 tabular-nums">
                  {precoAtual !== null ? fmtBRL(precoAtual) : '—'}
                </div>
                {pctAtual !== null && (
                  <div className="text-xs text-neutral-500">{pctAtual.toFixed(2)}% do líquido</div>
                )}
              </div>
              {podeEditar && precoAceito !== true && (
                <Button size="sm" variant="outline" onClick={() => setEditando(true)}>
                  <Pencil className="size-3.5" />
                  {precoAtual === null ? 'Definir' : 'Alterar'}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const pctAtual = pctDaBase ?? pctDigitado;
  // Achado 10: vermelho fora da faixa, verde dentro, neutro quando não dá
  // para julgar (sem faixa cadastrada ou campo vazio).
  const corValor = foraDaFaixa
    ? 'text-red-700'
    : faixa && valorDigitado !== null
      ? 'text-green-700'
      : 'text-neutral-900';

  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-5">
      <div className="grid gap-6 md:grid-cols-2">
        {/* Esquerda: o número e a régua da faixa */}
        <div className="space-y-4">
          <div>
            <Label htmlFor="preco" className="text-sm text-neutral-700">
              Pagamento ao cedente
            </Label>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-semibold text-neutral-500">R$</span>
              <input
                id="preco"
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                placeholder="0,00"
                disabled={pending}
                autoFocus
                inputMode="decimal"
                className={`w-full min-w-0 border-0 border-b-2 border-neutral-200 bg-transparent pb-1 text-3xl font-semibold tabular-nums outline-none focus:border-neutral-900 ${corValor}`}
              />
            </div>
            <div className="mt-1 text-sm text-neutral-600">
              {pctAtual !== null
                ? `${pctAtual.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% do ${sugerido ? rotuloBase(sugerido.fator.base) : 'líquido'}`
                : liquido === null
                  ? 'o líquido não pôde ser calculado'
                  : 'digite o valor ou use a régua'}
              {acimaDoLiquido && (
                <span className="ml-1 font-medium text-red-700">— acima do crédito disponível</span>
              )}
            </div>
          </div>

          {faixa && faixa.maxPct > faixa.minPct && (
            <div className="space-y-2">
              <input
                type="range"
                aria-label="Percentual da oferta"
                min={faixa.minPct}
                max={faixa.maxPct}
                step={0.5}
                value={Math.min(faixa.maxPct, Math.max(faixa.minPct, pctDaBase ?? faixa.minPct))}
                onChange={(e) => escolherPct(Number(e.target.value))}
                disabled={pending}
                className="w-full accent-green-600"
              />
              <div className="flex justify-between gap-2">
                <button
                  type="button"
                  onClick={() => escolherPct(faixa.minPct)}
                  disabled={pending}
                  className="rounded-md px-2 py-1.5 text-left text-sm text-neutral-700 tabular-nums hover:bg-neutral-100"
                >
                  <span className="block font-medium text-neutral-900">
                    Mínimo {fmtPercentual(faixa.minPct)}
                  </span>
                  {fmtBRL(faixa.precoMin)}
                </button>
                <button
                  type="button"
                  onClick={() => escolherPct(faixa.maxPct)}
                  disabled={pending}
                  className="rounded-md px-2 py-1.5 text-right text-sm text-neutral-700 tabular-nums hover:bg-neutral-100"
                >
                  <span className="block font-medium text-neutral-900">
                    Máximo {fmtPercentual(faixa.maxPct)}
                  </span>
                  {fmtBRL(faixa.precoMax)}
                </button>
              </div>
            </div>
          )}

          {foraDaFaixa && faixa && (
            <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
              Fora da faixa de oferta ({fmtBRL(faixa.precoMin)} a {fmtBRL(faixa.precoMax)}).{' '}
              {verTeto ? 'Explique o motivo ao lado.' : 'Ajuste pra dentro da faixa.'}
            </p>
          )}
        </div>

        {/* Direita: o motivo */}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="justificativa" className="text-sm text-neutral-700">
            Motivo do preço {foraDaFaixa ? '(obrigatório fora da faixa)' : '(opcional)'}
          </Label>
          <Textarea
            id="justificativa"
            value={justificativa}
            onChange={(e) => setJustificativa(e.target.value)}
            placeholder="Ex: credor pediu mais, negociado por telefone, urgência"
            rows={5}
            disabled={pending}
            className="flex-1"
          />
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 pt-4">
        <p className="text-sm text-neutral-700">
          Salvar não registra a resposta do credor: use Aceitar ou Recusar.
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={cancelar} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={pending}>
            {pending ? <Spinner /> : <Check className="size-4" />}
            Salvar preço
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * O que o percentual da LOA diz sobre esta operação.
 *
 * Cada situação sem preço possível é nomeada em vez de virar um número
 * plausível: sem LOA, sem percentual cadastrado, sem líquido calculável.
 */
function Sugestao({
  desagio,
  loa,
  precoAtual,
  podeEditar,
  verTeto,
}: {
  desagio: { situacao: SituacaoProposta; sugestao: PrecoSugerido | null };
  loa: number | null;
  precoAtual: number | null;
  podeEditar: boolean;
  verTeto: boolean;
}) {
  const { situacao, sugestao } = desagio;

  if (situacao.situacao === 'sem_loa') {
    return (
      <p className="text-sm text-neutral-700">
        Sem LOA preenchida: não há percentual para sugerir o preço.
      </p>
    );
  }

  if (situacao.situacao === 'sem_fator') {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <span>
          LOA {situacao.loaAno} sem percentual cadastrado: não há preço sugerido.{' '}
          {podeEditar && verTeto && (
            <Link href="/admin/desagio" className="font-medium underline">
              Cadastrar percentual
            </Link>
          )}
        </span>
      </div>
    );
  }

  if (!sugestao) return null;

  if (!sugestao.ok) {
    return (
      <p className="text-sm text-amber-800">
        LOA {loa} em {fmtPercentual(sugestao.fator.percentual)} sobre o{' '}
        {rotuloBase(sugestao.fator.base)}, mas esse valor não pôde ser calculado.
      </p>
    );
  }

  const { faixa } = sugestao;
  const origem = (
    <>
      Oferta de {fmtPercentual(faixa.minPct)} a {fmtPercentual(faixa.maxPct)} sobre o{' '}
      {rotuloBase(sugestao.fator.base)} ({fmtBRL(sugestao.valorBase)}), vigente desde{' '}
      {fmtVigencia(sugestao.fator.vigenteDesde)}
      {sugestao.percentualAquisicao !== 100 &&
        ` · compra de ${fmtPercentual(sugestao.percentualAquisicao)} do crédito`}
      {verTeto && ` · teto da gestora ${fmtPercentual(sugestao.fator.percentual)}`}
    </>
  );

  return (
    <div className="space-y-2">
      {situacao.situacao === 'desatualizada' && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong>Proposta desatualizada.</strong>{' '}
            {verTeto ? (
              <>
                Foi feita com {fmtPercentual(situacao.usado.percentual)} (
                {fmtVigencia(situacao.usado.vigenteDesde)}). Hoje a LOA {loa} está em{' '}
                {fmtPercentual(situacao.atual.percentual)} ({situacao.variacaoPontos > 0 ? '+' : ''}
                {situacao.variacaoPontos.toLocaleString('pt-BR')} p.p.).
              </>
            ) : (
              <>O percentual da LOA {loa} mudou depois desta proposta.</>
            )}{' '}
            A nova faixa está abaixo.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-baseline justify-between gap-3 rounded-lg bg-neutral-50 p-4">
        <div className="text-sm text-neutral-700">
          <div className="text-base font-medium text-neutral-900">Oferta inicial (mínimo)</div>
          <div className="mt-0.5">{origem}</div>
          {sugestao.provisorio && (
            <div className="mt-0.5 font-medium text-amber-700">
              estimativa: o líquido ainda é provisório
            </div>
          )}
          {situacao.situacao === 'em_dia' && (
            <div className="mt-0.5 text-green-700">a proposta usa este percentual</div>
          )}
          {situacao.situacao === 'origem_desconhecida' && precoAtual !== null && (
            <div className="mt-0.5">
              a proposta foi definida à mão: {fmtDelta(precoAtual, sugestao.preco)} em relação ao
              sugerido
            </div>
          )}
        </div>
        <div className="text-right">
          <div className="text-base font-semibold text-neutral-900 tabular-nums">
            {fmtBRL(sugestao.preco)}
          </div>
          {faixa.maxPct > faixa.minPct && (
            <div className="text-sm text-neutral-700 tabular-nums">
              pode chegar a {fmtBRL(faixa.precoMax)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
