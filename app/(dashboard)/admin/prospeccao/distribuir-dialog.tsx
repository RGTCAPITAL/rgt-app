'use client';

import { useMemo, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Check, Send } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { credores, separarCargo } from '@/lib/crm/pastas';
import { acimaDaMeta, dividirIgual, META_DIARIA, previa } from '@/lib/prospeccao/distribuir';
import { cn } from '@/lib/utils';
import { distribuirProcessos } from './actions';

export type PessoaEquipe = {
  id: string;
  nome: string;
  /** Credores na etapa Novo por dia de distribuição (YYYY-MM-DD). */
  novosPorDia: Record<string, number>;
};

export type DiasDistribuir = {
  hoje: string;
  proximo: string;
  /** "Amanhã" ou, na sexta, "Segunda". */
  proximoRotulo: string;
};

type Props = {
  /** Já na ordem da tela (melhores primeiro) e só os que têm nome do credor. */
  ids: string[];
  /** Selecionados que ficaram de fora por não ter nome do credor. */
  foraSemNome: number;
  equipe: PessoaEquipe[];
  dias: DiasDistribuir;
  onClose: () => void;
  onSuccess: () => void;
};

const ddmm = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7);

/**
 * Janela de distribuir (pedido do Renato em 03/12/2026): a gestão escolhe pra
 * quem e pra quando; o app divide igual e mostra antes quanto cada um recebe.
 */
export function DistribuirDialog({ ids, foraSemNome, equipe, dias, onClose, onSuccess }: Props) {
  const [escolhidos, setEscolhidos] = useState<string[]>([]);
  const [quando, setQuando] = useState<'hoje' | 'proximo'>('proximo');
  const [pending, startTransition] = useTransition();

  const dia = quando === 'hoje' ? dias.hoje : dias.proximo;
  const rotuloDia = quando === 'hoje' ? 'hoje' : dias.proximoRotulo.toLowerCase();

  const donos = useMemo(() => dividirIgual(ids, escolhidos), [ids, escolhidos]);
  const recebe = useMemo(
    () => Object.fromEntries(previa(donos, escolhidos).map((l) => [l.dono, l.recebe])),
    [donos, escolhidos],
  );
  const jaTem = useMemo(
    () => Object.fromEntries(equipe.map((p) => [p.id, p.novosPorDia[dia] ?? 0])),
    [equipe, dia],
  );
  const avisos = acimaDaMeta(
    escolhidos.map((d) => ({ dono: d, recebe: recebe[d] ?? 0 })),
    jaTem,
  );
  const nomeDe = (id: string) => separarCargo(equipe.find((p) => p.id === id)?.nome ?? '').nome;

  function alternar(id: string) {
    setEscolhidos((atual) => (atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id]));
  }

  function confirmar() {
    if (escolhidos.length === 0) {
      toast.error('Escolha pra quem mandar.');
      return;
    }
    startTransition(async () => {
      const res = await distribuirProcessos(ids, donos, dia);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const pra =
        escolhidos.length === 1 ? `pra pasta de ${nomeDe(escolhidos[0])}` : 'pras pastas da equipe';
      toast.success(
        `${credores(res.qtd)} ${res.qtd === 1 ? 'foi' : 'foram'} ${pra} (${rotuloDia}).`,
      );
      onSuccess();
    });
  }

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && !pending && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Send className="size-5 text-sky-600" />
            Distribuir {ids.length} {ids.length === 1 ? 'processo' : 'processos'}
          </DialogTitle>
          <DialogDescription>
            Cada processo vira um credor na etapa <strong>Novo</strong> do CRM, na pasta de quem
            receber.
            {foraSemNome > 0 && (
              <span className="mt-1 block text-amber-700">
                {foraSemNome} {foraSemNome === 1 ? 'selecionado ficou' : 'selecionados ficaram'} de
                fora: sem nome do credor não dá pra criar no CRM.
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-neutral-900">Pra quem</h3>
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => setEscolhidos(equipe.map((p) => p.id))}
                >
                  Todos
                </Button>
                {escolhidos.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    onClick={() => setEscolhidos([])}
                  >
                    Limpar
                  </Button>
                )}
              </div>
            </div>
            {equipe.length === 0 ? (
              <p className="rounded-lg border border-dashed border-neutral-300 p-4 text-sm text-neutral-500">
                Ninguém da equipe pode receber credores ainda. Convide em Admin → Usuários.
              </p>
            ) : (
              <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto pr-1">
                {equipe.map((p) => {
                  const ativo = escolhidos.includes(p.id);
                  const { nome, cargo } = separarCargo(p.nome);
                  const tem = jaTem[p.id] ?? 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => alternar(p.id)}
                      aria-pressed={ativo}
                      className={cn(
                        'flex items-start gap-2 rounded-xl border p-3 text-left transition-all',
                        ativo
                          ? 'border-sky-600 bg-sky-50 ring-2 ring-sky-600/20'
                          : 'border-neutral-200 bg-white hover:border-neutral-300',
                      )}
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border',
                          ativo ? 'border-sky-600 bg-sky-600 text-white' : 'border-neutral-300',
                        )}
                      >
                        {ativo && <Check className="size-3" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-neutral-900">
                          {nome}
                        </span>
                        <span className="block truncate text-[11px] text-neutral-500">
                          {cargo ?? ' '}
                        </span>
                        <span className="mt-1.5 flex flex-wrap gap-1 text-[11px] leading-none">
                          <span className="rounded-full bg-neutral-100 px-1.5 py-1 text-neutral-600">
                            {tem} {tem === 1 ? 'novo' : 'novos'} {rotuloDia}
                          </span>
                          {ativo && (
                            <span className="rounded-full bg-sky-600 px-1.5 py-1 font-semibold text-white">
                              +{recebe[p.id] ?? 0}
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {escolhidos.length > 1 && (
              <p className="mt-2 text-xs text-neutral-500">
                Dividido igual, um pra cada na vez, seguindo a ordem da lista: todo mundo recebe uma
                mistura parecida de processos bons e médios.
              </p>
            )}
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold text-neutral-900">Pra quando</h3>
            <div className="inline-flex rounded-xl bg-neutral-100 p-1">
              {(
                [
                  ['hoje', `Hoje · ${ddmm(dias.hoje)}`],
                  ['proximo', `${dias.proximoRotulo} · ${ddmm(dias.proximo)}`],
                ] as const
              ).map(([k, rotulo]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setQuando(k)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                    quando === k
                      ? 'bg-white text-neutral-900 shadow-sm'
                      : 'text-neutral-500 hover:text-neutral-800',
                  )}
                >
                  {rotulo}
                </button>
              ))}
            </div>
          </section>

          {avisos.length > 0 && (
            <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <div>
                {avisos.map((a) => (
                  <div key={a.dono}>
                    {nomeDe(a.dono)} fica com {a.total} pra {rotuloDia} (meta {META_DIARIA}).
                  </div>
                ))}
                <div className="text-xs text-amber-800">Dá pra mandar assim mesmo.</div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={confirmar} disabled={pending || escolhidos.length === 0}>
            {pending ? (
              <>
                <Spinner size={3} />
                Distribuindo…
              </>
            ) : (
              <>
                <Send className="size-3.5" />
                Distribuir {ids.length}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
