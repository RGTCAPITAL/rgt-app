'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { ArrowRight, Pause, Play, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { filtrosEmTexto, quandoEmTexto } from '@/lib/busca-programada/busca';
import type { BuscaDaTela } from '@/lib/busca-programada/resumo';
import type { Fim } from '@/lib/busca-programada/rodar';
import { cn } from '@/lib/utils';
import { excluirBusca, ligarBusca } from './actions';

const dataHora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});
const quando = (iso: string) => dataHora.format(new Date(iso));
const inteiro = (v: number) => v.toLocaleString('pt-BR');

const FIM: Record<Fim, string> = {
  quantidade: 'Chegou na quantidade pedida.',
  acabou: 'Olhou todo o Banco: não há mais processos que combinem.',
  so_busca: 'Só separou, sem a Rita ler.',
  pausada: 'Foi pausada no meio.',
  nova_vez: 'Chegou a vez seguinte: o que faltou ler passou para ela.',
};

/** Passou da hora por mais que isso e não começou: a rotina está desligada. */
const ATRASO_MS = 30 * 60_000;

export function CartaoBusca({ busca: b }: { busca: BuscaDaTela }) {
  const [pending, startTransition] = useTransition();
  const [excluir, setExcluir] = useState(false);
  const [abertaEm] = useState(() => Date.now());
  const u = b.ultima;
  const rodando = u?.status === 'rodando';
  const acabou = !b.proximaEm && !rodando;
  const atrasada =
    b.ativa && !rodando && !!b.proximaEm && abertaEm - Date.parse(b.proximaEm) > ATRASO_MS;
  const selo = acabou ? 'Terminada' : b.ativa ? 'Ligada' : 'Pausada';

  const agir = (acao: () => Promise<{ ok: true } | { ok: false; error: string }>, feito: string) =>
    startTransition(async () => {
      const r = await acao();
      if (r.ok) toast.success(feito);
      else toast.error(r.error);
    });

  const ver = (visao: string) => `/admin/prospeccao?visao=${visao}&busca=${b.id}`;

  return (
    <Card>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-60">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold break-words text-neutral-900">
                {b.campos.nome}
              </h3>
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-xs font-medium',
                  selo === 'Ligada'
                    ? 'bg-green-50 text-green-700'
                    : 'bg-neutral-100 text-neutral-700',
                )}
              >
                {selo}
              </span>
            </div>
            <p className="mt-1 text-sm text-neutral-700">
              {quandoEmTexto(b.campos)} · até {inteiro(b.campos.quantos)} processos
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            {!acabou && (
              <Button
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() =>
                  agir(() => ligarBusca(b.id, !b.ativa), b.ativa ? 'Busca pausada' : 'Busca ligada')
                }
              >
                {b.ativa ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                {b.ativa ? 'Pausar' : 'Ligar'}
              </Button>
            )}
            <Button
              variant="destructive"
              size="sm"
              disabled={pending}
              onClick={() => setExcluir(true)}
            >
              <Trash2 className="size-3.5" />
              Excluir
            </Button>
          </div>
        </div>

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {filtrosEmTexto(b.campos).map((f) => (
            <div key={f.rotulo} className="contents">
              <dt className="text-neutral-500">{f.rotulo}</dt>
              <dd className="text-neutral-800">{f.valor}</dd>
            </div>
          ))}
        </dl>

        {atrasada && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Não rodou em {quando(b.proximaEm!)}: a rotina das buscas está desligada.
          </p>
        )}
        {b.ativa && b.proximaEm && !atrasada && (
          <p className="text-sm text-neutral-700">Próxima vez: {quando(b.proximaEm)}</p>
        )}

        {u ? (
          <div className="space-y-4 border-t border-neutral-100 pt-5">
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Numero rotulo="Encontrados" valor={inteiro(u.encontrados)} />
              <Numero rotulo="Lidos pela Rita" valor={inteiro(u.lidos)} />
              <Numero rotulo="Vale ligar" valor={inteiro(u.vale_ligar)} />
            </dl>
            <p className="text-sm text-neutral-700">
              {rodando ? 'Em andamento desde' : 'Última vez:'} {quando(u.iniciada_em)}.{' '}
              {u.parou === 'amanha'
                ? 'A Rita continua amanhã com os que faltam.'
                : u.parou && FIM[u.parou as Fim]}
              {u.erro && <span className="text-amber-800">{u.erro}</span>}
            </p>
            {b.semAssunto !== null && b.semAssunto > 0 && (
              <p className="text-sm text-neutral-700">
                {inteiro(b.semAssunto)} ficaram de fora: o Diário não diz o assunto. Para incluir,
                marque &quot;Assunto não identificado&quot;.
              </p>
            )}
          </div>
        ) : (
          <p className="border-t border-neutral-100 pt-5 text-sm text-neutral-700">
            Ainda não rodou nenhuma vez.
          </p>
        )}

        {(b.prontos > 0 || b.semTelefone > 0) && (
          <div className="flex flex-wrap items-center gap-3">
            {b.prontos > 0 && (
              <Link href={ver('prontos')} className={buttonVariants({ size: 'sm' })}>
                {b.prontos === 1 ? 'Ver o aprovado' : `Ver os ${b.prontos} aprovados`}
                <ArrowRight className="size-3.5" />
              </Link>
            )}
            {b.semTelefone > 0 && (
              <Link
                href={ver('sem-telefone')}
                className="text-sm font-medium text-sky-700 underline underline-offset-2"
              >
                {b.semTelefone} {b.semTelefone === 1 ? 'bom' : 'bons'}, sem telefone
              </Link>
            )}
          </div>
        )}
      </CardContent>

      <AlertDialog open={excluir} onOpenChange={setExcluir}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir a busca {b.campos.nome}?</AlertDialogTitle>
            <AlertDialogDescription>
              Ela não roda mais e os números dela somem. Os processos que ela trouxe continuam no
              Banco. Não dá para desfazer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() => {
                setExcluir(false);
                agir(() => excluirBusca(b.id), 'Busca excluída');
              }}
            >
              Excluir busca
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function Numero({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div>
      <dt className="text-sm text-neutral-600">{rotulo}</dt>
      <dd className="text-2xl font-semibold text-neutral-900 tabular-nums">{valor}</dd>
    </div>
  );
}
