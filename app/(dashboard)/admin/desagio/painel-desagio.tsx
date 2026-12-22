'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { AlertTriangle, History, Plus, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  fatorVigente,
  fmtPercentual,
  fmtVigencia,
  ROTULO_BASE,
  faixaOferta,
  type BaseDesagio,
  type EsferaFator,
  type FatorLoa,
} from '@/lib/precificacao/desagio';

const ROTULO_ESFERA: Record<string, string> = {
  todas: 'Todas as esferas',
  federal: 'Federal',
  estadual: 'Estadual',
  municipal: 'Municipal',
};
import { salvarFator } from './actions';

export type LoaEmUso = { ano: number; operacoes: number; operacoesReais: number };

export function PainelDesagio({
  fatores,
  loasEmUso,
  hojeIso,
}: {
  fatores: FatorLoa[];
  loasEmUso: LoaEmUso[];
  /** Vem do servidor — o fuso do navegador discordaria na virada do dia. */
  hojeIso: string;
}) {
  const router = useRouter();
  const [abertoPara, setAbertoPara] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  // LOA que ainda não tem operação nem percentual. Sem isto, as LOAs 2025–2028
  // só apareciam por causa das operações de exemplo, e 2029 não tinha como ser
  // cadastrada antes de chegar a primeira operação dela (RGT-96).
  const [anosExtras, setAnosExtras] = useState<number[]>([]);
  const [novoAno, setNovoAno] = useState('');

  // Todo ano que tem operação, todo ano que já tem percentual, e os que ele abriu à mão.
  const anos = [
    ...new Set([...loasEmUso.map((l) => l.ano), ...fatores.map((f) => f.loaAno), ...anosExtras]),
  ].sort((a, b) => a - b);

  const novoAnoNum = Number(novoAno);
  const novoAnoValido = Number.isInteger(novoAnoNum) && novoAnoNum >= 2020 && novoAnoNum <= 2100;

  function abrirOutraLoa() {
    if (!novoAnoValido) return;
    if (!anos.includes(novoAnoNum)) setAnosExtras((a) => [...a, novoAnoNum]);
    setAbertoPara(novoAnoNum);
    setNovoAno('');
  }

  const semPercentual = anos.filter((a) => !fatorVigente(fatores, a, hojeIso));

  return (
    <div className="space-y-5">
      {/* O "como isto é usado" foi para o "Como funciona" do topo (page.tsx). */}
      {semPercentual.length > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <strong>
              {semPercentual.length === 1
                ? 'Uma LOA sem percentual'
                : `${semPercentual.length} LOAs sem percentual`}
            </strong>{' '}
            ({semPercentual.join(', ')}). Sem ele, a precificação não sugere preço.
          </div>
        </div>
      )}

      {anos.length === 0 && (
        <Card>
          <CardContent className="py-6 text-center text-sm text-neutral-500">
            Nenhuma LOA cadastrada
          </CardContent>
        </Card>
      )}

      {anos.map((ano) => {
        const vigente = fatorVigente(fatores, ano, hojeIso);
        const historico = fatores
          .filter((f) => f.loaAno === ano)
          .sort((a, b) => b.vigenteDesde.localeCompare(a.vigenteDesde));
        const futuros = historico.filter((f) => f.vigenteDesde > hojeIso);
        const passados = historico.filter((f) => vigente && f.vigenteDesde < vigente.vigenteDesde);
        const uso = loasEmUso.find((l) => l.ano === ano);
        // Uma vigência por esfera: a geral (todas) e as que ele separou.
        const vigentesPorEsfera = ([null, 'federal', 'estadual', 'municipal'] as const)
          .map((esf) => historico.find((f) => f.esfera === esf && f.vigenteDesde <= hojeIso))
          .filter((f): f is FatorLoa => f !== undefined);

        return (
          <Card key={ano}>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-semibold text-neutral-900">LOA {ano}</span>
                    {uso && (
                      <span className="rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
                        {uso.operacoes} {uso.operacoes === 1 ? 'operação' : 'operações'}
                        {uso.operacoesReais === 0 && uso.operacoes > 0 && ' · só exemplos'}
                      </span>
                    )}
                  </div>

                  {vigentesPorEsfera.length > 0 ? (
                    <ul className="mt-3 space-y-3">
                      {vigentesPorEsfera.map((v) => {
                        const faixa = faixaOferta(v);
                        return (
                          <li key={v.id}>
                            <div className="text-xs font-medium tracking-wide text-neutral-500 uppercase">
                              {ROTULO_ESFERA[v.esfera ?? 'todas']}
                            </div>
                            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                              <span className="text-sm text-neutral-700">
                                Oferta ao credor{' '}
                                <strong className="text-lg text-neutral-900 tabular-nums">
                                  {fmtPercentual(faixa.min)} a {fmtPercentual(faixa.max)}
                                </strong>
                              </span>
                              <span className="text-sm text-neutral-600">
                                teto da gestora {fmtPercentual(v.percentual)} · sobre o{' '}
                                <strong>{ROTULO_BASE[v.base]}</strong> · desde{' '}
                                {fmtVigencia(v.vigenteDesde)}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="mt-2 text-sm font-medium text-amber-700">
                      Percentual não cadastrado
                    </div>
                  )}

                  {vigente?.observacao && (
                    <p className="mt-2 border-l-2 border-neutral-200 pl-3 text-sm text-neutral-700 italic">
                      {vigente.observacao}
                    </p>
                  )}
                </div>

                {abertoPara !== ano && (
                  <Button size="sm" variant="outline" onClick={() => setAbertoPara(ano)}>
                    <Plus className="size-3.5" />
                    {vigente ? 'Mudar percentual' : 'Definir percentual'}
                  </Button>
                )}
              </div>

              {futuros.length > 0 && (
                <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
                  <strong>Já agendado:</strong>{' '}
                  {futuros
                    .map(
                      (f) =>
                        `${fmtPercentual(f.percentual)} a partir de ${fmtVigencia(f.vigenteDesde)}`,
                    )
                    .join(' · ')}
                </div>
              )}

              {abertoPara === ano && (
                <FormularioFator
                  ano={ano}
                  anterior={vigente}
                  hojeIso={hojeIso}
                  pending={pending}
                  onCancelar={() => setAbertoPara(null)}
                  onSalvar={(dados) =>
                    startTransition(async () => {
                      const res = await salvarFator(dados);
                      if (!res.ok) {
                        toast.error(res.error, { duration: 9000 });
                        return;
                      }
                      toast.success(
                        `LOA ${dados.loaAno}: oferta ${fmtPercentual(dados.ofertaMinPct)} a ${fmtPercentual(dados.ofertaMaxPct)}`,
                      );
                      setAbertoPara(null);
                      router.refresh();
                    })
                  }
                />
              )}

              {passados.length > 0 && (
                <details className="text-sm">
                  <summary className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-neutral-700 hover:text-neutral-950">
                    <History className="size-4" />
                    Ver {passados.length}{' '}
                    {passados.length === 1 ? 'valor anterior' : 'valores anteriores'}
                  </summary>
                  <ul className="mt-2 space-y-1.5 border-l border-neutral-200 pl-3 text-neutral-700">
                    {passados.map((f) => (
                      <li key={f.id}>
                        <span className="tabular-nums">{fmtPercentual(f.percentual)}</span> sobre o{' '}
                        {ROTULO_BASE[f.base]} · de {fmtVigencia(f.vigenteDesde)}
                        {f.observacao && <span className="italic"> — {f.observacao}</span>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </CardContent>
          </Card>
        );
      })}

      <Card>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              abrirOutraLoa();
            }}
            className="flex flex-wrap items-end gap-3"
          >
            <div>
              <Label htmlFor="outra-loa">Outra LOA</Label>
              <Input
                id="outra-loa"
                inputMode="numeric"
                placeholder="2029"
                value={novoAno}
                onChange={(e) => setNovoAno(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="mt-1 w-28"
              />
            </div>
            <Button type="submit" variant="outline" disabled={!novoAnoValido}>
              <Plus className="size-4" />
              Definir percentual
            </Button>
          </form>
        </CardContent>
      </Card>
      {/* O rodapé sobre vigências foi para o "Como funciona" do topo (page.tsx). */}
    </div>
  );
}

/**
 * O formulário.
 *
 * A pergunta da base aparece com as palavras do problema, não com o nome da
 * coluna: num precatório de R$ 1 milhão com R$ 400 mil de deduções, 55% da
 * face são R$ 550 mil e 55% do líquido são R$ 330 mil. Quem preenche tem que
 * ver essa diferença antes de escolher.
 */
function FormularioFator({
  ano,
  anterior,
  hojeIso,
  pending,
  onCancelar,
  onSalvar,
}: {
  ano: number;
  anterior: FatorLoa | null;
  hojeIso: string;
  pending: boolean;
  onCancelar: () => void;
  onSalvar: (dados: {
    loaAno: number;
    percentual: number;
    base: BaseDesagio;
    vigenteDesde: string;
    observacao: string;
    esfera: EsferaFator | null;
    ofertaMinPct: number;
    ofertaMaxPct: number;
  }) => void;
}) {
  const [percentual, setPercentual] = useState('');
  const [esfera, setEsfera] = useState<EsferaFator | 'todas'>('todas');
  const [ofertaMin, setOfertaMin] = useState('');
  const [ofertaMax, setOfertaMax] = useState('');
  const [base, setBase] = useState<BaseDesagio | ''>(anterior?.base ?? '');
  const [vigenteDesde, setVigenteDesde] = useState(hojeIso);
  const [observacao, setObservacao] = useState('');

  const num = Number(percentual.replace(',', '.'));
  const min = Number(ofertaMin.replace(',', '.'));
  const max = Number(ofertaMax.replace(',', '.'));
  const faixaPreenchida = ofertaMin !== '' && ofertaMax !== '';
  const faixaValida = faixaPreenchida && min > 0 && min <= max && max <= num;
  const valido = Number.isFinite(num) && num > 0 && num <= 100 && base !== '' && faixaValida;

  // Prévia com números redondos, pra conferir a ordem de grandeza antes de
  // salvar — é o mesmo exemplo que foi pro Renato por WhatsApp.
  const previa = valido
    ? base === 'face'
      ? (1_000_000 * min) / 100
      : (600_000 * min) / 100
    : null;

  return (
    <div className="space-y-5 rounded-lg border border-neutral-200 bg-neutral-50 p-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`pct-${ano}`}>Teto da gestora</Label>
          <div className="flex items-center gap-2">
            <Input
              id={`pct-${ano}`}
              value={percentual}
              onChange={(e) => setPercentual(e.target.value)}
              disabled={pending}
              inputMode="decimal"
              placeholder="55"
              className="w-28"
              autoFocus
            />
            <span className="text-sm text-neutral-500">%</span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`desde-${ano}`}>Vale a partir de</Label>
          <Input
            id={`desde-${ano}`}
            type="date"
            value={vigenteDesde}
            min={anterior?.vigenteDesde}
            onChange={(e) => setVigenteDesde(e.target.value)}
            disabled={pending}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`esfera-${ano}`}>Esfera</Label>
          <select
            id={`esfera-${ano}`}
            value={esfera}
            onChange={(e) => setEsfera(e.target.value as EsferaFator | 'todas')}
            disabled={pending}
            className="h-9 rounded-md border border-neutral-200 bg-white px-2 text-sm"
          >
            {Object.entries(ROTULO_ESFERA).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`min-${ano}`}>Oferta mínima</Label>
          <div className="flex items-center gap-2">
            <Input
              id={`min-${ano}`}
              value={ofertaMin}
              onChange={(e) => setOfertaMin(e.target.value)}
              disabled={pending}
              inputMode="decimal"
              placeholder="45"
              className="w-24"
            />
            <span className="text-sm text-neutral-500">%</span>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`max-${ano}`}>Oferta máxima</Label>
          <div className="flex items-center gap-2">
            <Input
              id={`max-${ano}`}
              value={ofertaMax}
              onChange={(e) => setOfertaMax(e.target.value)}
              disabled={pending}
              inputMode="decimal"
              placeholder="65"
              className="w-24"
            />
            <span className="text-sm text-neutral-500">%</span>
          </div>
        </div>
      </div>
      {/* Regra da faixa visível, curta e escura: é o que a pessoa precisa para
          preencher certo. O erro em vermelho (red, não rose: 22/12/2026). */}
      <p className="text-sm text-neutral-700">
        A proposta vai da mínima até a máxima, sem passar do teto. Estagiário e broker não veem o
        teto.
        {faixaPreenchida && !faixaValida && (
          <span className="mt-1 block font-medium text-red-700">
            A mínima tem que ser menor ou igual à máxima, e a máxima não pode passar do teto.
          </span>
        )}
      </p>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-2 text-sm font-medium text-neutral-900">
          O percentual incide sobre o quê?
        </legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <OpcaoBase
            valor="liquido"
            selecionado={base === 'liquido'}
            onSelecionar={setBase}
            disabled={pending}
            titulo="O líquido cedível"
            detalhe="O que sobra depois de PSS, IR e honorários. Res. CJF 983/2026, art. 22."
          />
          <OpcaoBase
            valor="face"
            selecionado={base === 'face'}
            onSelecionar={setBase}
            disabled={pending}
            titulo="O valor de face"
            detalhe="O valor cheio do precatório, antes de qualquer dedução."
          />
        </div>
      </fieldset>

      {previa !== null && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          <strong>Confira a ordem de grandeza:</strong> num precatório de R$ 1 milhão com R$ 400 mil
          de deduções (líquido de R$ 600 mil), a oferta mínima de {fmtPercentual(min)} sobre o{' '}
          {ROTULO_BASE[base as BaseDesagio]} dá uma proposta de{' '}
          <strong>{previa.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong>.
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`obs-${ano}`}>Por que mudou (opcional)</Label>
        <Textarea
          id={`obs-${ano}`}
          value={observacao}
          onChange={(e) => setObservacao(e.target.value)}
          rows={2}
          disabled={pending}
          placeholder="Ex: liberaram o orçamento, ente entrou em regime especial"
        />
      </div>

      <div className="flex justify-end gap-3">
        <Button variant="ghost" onClick={onCancelar} disabled={pending}>
          Cancelar
        </Button>
        <Button
          disabled={pending || !valido}
          onClick={() =>
            onSalvar({
              loaAno: ano,
              percentual: num,
              base: base as BaseDesagio,
              vigenteDesde,
              observacao,
              esfera: esfera === 'todas' ? null : esfera,
              ofertaMinPct: min,
              ofertaMaxPct: max,
            })
          }
        >
          {pending ? <Spinner size={3} /> : <TrendingUp className="size-4" />}
          Salvar
        </Button>
      </div>
    </div>
  );
}

function OpcaoBase({
  valor,
  selecionado,
  onSelecionar,
  disabled,
  titulo,
  detalhe,
}: {
  valor: BaseDesagio;
  selecionado: boolean;
  onSelecionar: (v: BaseDesagio) => void;
  disabled: boolean;
  titulo: string;
  detalhe: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelecionar(valor)}
      disabled={disabled}
      className={cn(
        'rounded-lg border p-4 text-left transition-colors',
        selecionado
          ? 'border-neutral-900 bg-white ring-1 ring-neutral-900'
          : 'border-neutral-200 bg-white hover:border-neutral-400',
      )}
    >
      <div className="text-sm font-medium text-neutral-900">{titulo}</div>
      <div className="mt-1 text-sm text-neutral-700">{detalhe}</div>
    </button>
  );
}
