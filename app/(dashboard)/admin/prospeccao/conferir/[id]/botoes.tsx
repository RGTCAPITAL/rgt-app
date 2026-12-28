'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowRight, CircleCheck, Download, Landmark, RotateCcw, Trash2 } from 'lucide-react';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { classeBotaoTopo } from '@/components/ui/section-hero';
import { Spinner } from '@/components/ui/spinner';
import { SITUACAO_TEXTO, type Fatia, type Situacao } from '@/lib/conferencia/tipos';
import { cn } from '@/lib/utils';
import { apagarConferencia, mandarParaBanco, tentarDeNovo } from '../actions';
import { BOTAO_BANCO, CAMINHO, fmtBRL, fmtNum } from '../textos';

/** Ação que não chegou no servidor: diz isso em vez de deixar o botão mudo. */
const CAIU = 'Não consegui falar com a plataforma. Tente de novo.';

export function BaixarPlanilha({
  href,
  faltam,
  total,
}: {
  href: string;
  faltam: number;
  total: number;
}) {
  return (
    <a
      href={href}
      // Aba nova: se o Excel falhar, o resultado continua aberto aqui.
      target="_blank"
      rel="noreferrer"
      onClick={() => {
        if (faltam > 0)
          toast.info(
            `Ainda está conferindo: a planilha vai com ${fmtNum(total - faltam)} de ${fmtNum(total)} linhas respondidas.`,
          );
      }}
      className="inline-flex items-center justify-center gap-2 rounded-lg bg-white/15 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/25 active:scale-[0.97]"
    >
      <Download className="size-4" />
      Baixar planilha
    </a>
  );
}

type Opcao = Fatia & { situacao: Situacao };
type Mandados = {
  novos: number;
  jaEstavam: number;
  semNome: number;
  mudaram: number;
  lote: string;
};

export function MandarParaBanco({
  id,
  opcoes,
  faltam,
}: {
  id: string;
  opcoes: Opcao[];
  faltam: number;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [fora, setFora] = useState<Situacao[]>([]);
  const [mandados, setMandados] = useState<Mandados | null>(null);
  const [pending, startTransition] = useTransition();

  const vao = opcoes.filter((o) => o.qtd > 0 && !fora.includes(o.situacao));
  const qtd = vao.reduce((n, o) => n + o.qtd, 0);
  const soma = vao.reduce((n, o) => n + Math.round(o.soma * 100), 0) / 100;

  function abrir() {
    setFora([]);
    setMandados(null);
    setAberto(true);
  }

  function mandar() {
    startTransition(async () => {
      try {
        const r = await mandarParaBanco(
          id,
          vao.map((o) => o.situacao),
        );
        if (!r.ok) {
          toast.error(r.error);
          return;
        }
        setMandados(r);
        router.refresh();
      } catch {
        toast.error(CAIU);
      }
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        disabled={opcoes.every((o) => o.qtd === 0)}
        title={opcoes.every((o) => o.qtd === 0) ? 'Nada novo para mandar agora' : undefined}
        className={cn(classeBotaoTopo('banco'), 'justify-center disabled:opacity-60')}
      >
        <Landmark className="size-4" />
        Mandar para o Banco
      </button>
      <Dialog open={aberto} onOpenChange={(a) => !pending && setAberto(a)}>
        <DialogContent className="sm:max-w-lg">
          {mandados ? (
            <Mandou r={mandados} onFechar={() => setAberto(false)} />
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Mandar para o Banco de processos</DialogTitle>
                <DialogDescription>
                  Vão só os que não têm venda do credor no Diário. A venda feita só no papel, ou
                  antes de 2025, pode não aparecer lá: pergunte ao credor na primeira conversa.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                {opcoes.map((o) => (
                  <label
                    key={o.situacao}
                    className="flex cursor-pointer items-start gap-3 rounded-xl border border-neutral-200 p-3 has-checked:border-[#2f5fe3] has-checked:bg-[#eef3ff] has-disabled:cursor-default has-disabled:opacity-60"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 accent-[#2f5fe3]"
                      checked={vao.includes(o)}
                      disabled={o.qtd === 0 || pending}
                      onChange={() =>
                        setFora((f) =>
                          f.includes(o.situacao)
                            ? f.filter((s) => s !== o.situacao)
                            : [...f, o.situacao],
                        )
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex justify-between gap-3 text-sm font-semibold text-neutral-900">
                        {SITUACAO_TEXTO[o.situacao].rotulo}
                        <span className="tabular-nums">{fmtNum(o.qtd)}</span>
                      </span>
                      <span className="block text-sm text-neutral-700 tabular-nums">
                        {fmtBRL(o.soma)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="text-sm text-neutral-700">
                Vão{' '}
                <b className="font-semibold text-neutral-900 tabular-nums">
                  {fmtNum(qtd)} {qtd === 1 ? 'linha' : 'linhas'}, {fmtBRL(soma)}
                </b>
                . O precatório com uma linha por ano vira um processo só, com o valor somado.
                {faltam > 0 &&
                  ' Ainda está conferindo: no fim, dá para mandar o resto sem repetir.'}
              </p>
              <DialogFooter>
                <Button
                  variant="ghost"
                  className="h-11"
                  onClick={() => setAberto(false)}
                  disabled={pending}
                >
                  Cancelar
                </Button>
                <Button onClick={mandar} disabled={pending || qtd === 0} className={BOTAO_BANCO}>
                  {pending ? <Spinner /> : <Landmark className="size-4" />}
                  {pending ? 'Mandando…' : 'Mandar para o Banco'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

const naoForam = (n: number) => `${fmtNum(n)} ${n === 1 ? 'não foi' : 'não foram'}`;

function Mandou({ r, onFechar }: { r: Mandados; onFechar: () => void }) {
  const nada = r.novos + r.jaEstavam + r.semNome + r.mudaram === 0;
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <CircleCheck className="size-5 text-green-600" aria-hidden />
          {r.novos > 0
            ? `${fmtNum(r.novos)} ${r.novos === 1 ? 'processo novo' : 'processos novos'} no Banco`
            : 'Nenhum processo novo'}
        </DialogTitle>
        <DialogDescription>
          {r.novos > 0
            ? 'Abra a lista para marcar e distribuir para a equipe.'
            : nada
              ? 'Todos já tinham ido para o Banco.'
              : 'Nada novo para distribuir desta vez.'}
        </DialogDescription>
      </DialogHeader>
      {r.jaEstavam + r.semNome + r.mudaram > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-800">
          {r.jaEstavam > 0 && (
            <li>
              {fmtNum(r.jaEstavam)} {r.jaEstavam === 1 ? 'já estava' : 'já estavam'} no Banco.
            </li>
          )}
          {r.semNome > 0 && <li>{naoForam(r.semNome)}: o Diário não diz o nome do credor.</li>}
          {r.mudaram > 0 && (
            <li>{naoForam(r.mudaram)}: uma conferência mais nova mudou a resposta.</li>
          )}
        </ul>
      )}
      <DialogFooter>
        <Button variant="ghost" className="h-11" onClick={onFechar}>
          Fechar
        </Button>
        {r.novos > 0 && (
          <Link
            href={`/admin/prospeccao?lote=${encodeURIComponent(r.lote)}&visao=distribuir`}
            className={cn(buttonVariants(), BOTAO_BANCO)}
          >
            Ver no Banco
            <ArrowRight className="size-4" />
          </Link>
        )}
      </DialogFooter>
    </>
  );
}

export function TentarDeNovo({ id }: { id: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          try {
            const r = await tentarDeNovo(id);
            if (!r.ok) toast.error(r.error);
            router.refresh();
          } catch {
            toast.error(CAIU);
          }
        })
      }
    >
      {pending ? <Spinner /> : <RotateCcw className="size-4" />}
      Tentar de novo
    </Button>
  );
}

export function Apagar({ id, nome }: { id: string; nome: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <>
      <Button variant="ghost" className="text-red-700" onClick={() => setAberto(true)}>
        <Trash2 className="size-4" />
        Apagar conferência
      </Button>
      <AlertDialog open={aberto} onOpenChange={(a) => !pending && setAberto(a)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="[overflow-wrap:anywhere]">Apagar {nome}?</AlertDialogTitle>
            <AlertDialogDescription>
              Some a lista e o que o Diário disse de cada precatório. O que já foi para o Banco
              continua lá. Não dá para desfazer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancelar</AlertDialogCancel>
            <Button
              variant="nao"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  try {
                    const r = await apagarConferencia(id);
                    if (!r.ok) {
                      toast.error(r.error);
                      return;
                    }
                    toast.success('Conferência apagada.');
                    router.push(CAMINHO);
                  } catch {
                    toast.error(CAIU);
                  }
                })
              }
            >
              {pending && <Spinner />}
              Apagar
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
