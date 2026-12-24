'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CircleAlert, CircleCheck, CircleX, FileDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { faltaPuxar, type SituacaoCertidao } from '@/lib/certidoes/situacao';
import { UFS, type Uf } from '@/lib/certidoes/tipos';
import { acompanharCertidoes, puxarCertidoes } from './certidoes-actions';

/** O que as duas telas (operação e Documentos) sabem das certidões. */
export type CertidoesView = {
  lista: SituacaoCertidao[];
  /** Estagiário, gestão e admin, na DD fiscal e no cartório. */
  podePuxar: boolean;
  /** Onde o credor mora; null = a tela pergunta no clique. */
  uf: Uf | null;
  /** O que arrumar no cadastro antes de puxar. */
  impede: string | null;
  /** Quem está vendo é quem mandou puxar as que estão chegando: recebe o aviso. */
  euPedi: boolean;
};

const PERGUNTA_MS = 8_000;

/** Enquanto houver certidão chegando, pergunta ao servidor e atualiza a tela. */
function useAcompanhar(operacaoId: string, puxando: number) {
  const router = useRouter();
  useEffect(() => {
    if (puxando === 0) return;
    let vivo = true;
    let ocupado = false;
    const t = setInterval(async () => {
      if (ocupado || document.hidden) return;
      ocupado = true;
      try {
        const r = await acompanharCertidoes(operacaoId);
        if (vivo && r.ok && r.abertas !== puxando) router.refresh();
      } catch {
        // Internet oscilou: a próxima volta pergunta de novo.
      } finally {
        ocupado = false;
      }
    }, PERGUNTA_MS);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, [operacaoId, puxando, router]);
}

/** Para a tela que só mostra o andamento (a do cartório). */
export function AcompanharCertidoes({
  operacaoId,
  puxando,
}: {
  operacaoId: string;
  puxando: number;
}) {
  useAcompanhar(operacaoId, puxando);
  return null;
}

/** Clique que puxa, com a pergunta do estado quando ele falta no cadastro. */
export function usePuxar(operacaoId: string, uf: Uf | null) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [perguntando, setPerguntando] = useState<{ so?: string } | null>(null);
  const [escolhida, setEscolhida] = useState('');

  function pedir(opcoes: { uf?: string; so?: string }) {
    startTransition(async () => {
      const r = await puxarCertidoes(operacaoId, opcoes);
      if (!r.ok) {
        toast.error(r.error);
        // Outra pessoa pode ter clicado antes: mostra o que mudou.
        router.refresh();
        return;
      }
      setPerguntando(null);
      toast.success(r.quantas === 1 ? 'Puxando 1 certidão' : `Puxando ${r.quantas} certidões`);
      router.refresh();
    });
  }

  const puxar = (so?: string) => (uf ? pedir({ so }) : setPerguntando({ so }));

  const pergunta = (
    <Dialog open={perguntando !== null} onOpenChange={(a) => !a && setPerguntando(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Em que estado o credor mora?</DialogTitle>
          <DialogDescription>
            Cada estado tem a sua certidão. Está no comprovante de residência.
          </DialogDescription>
        </DialogHeader>
        <select
          aria-label="Estado em que o credor mora"
          value={escolhida}
          onChange={(e) => setEscolhida(e.target.value)}
          disabled={pending}
          className="h-10 rounded-md border border-neutral-200 bg-white px-2 text-sm"
        >
          <option value="" disabled>
            Escolha…
          </option>
          {UFS.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
        <DialogFooter>
          <Button variant="outline" onClick={() => setPerguntando(null)} disabled={pending}>
            Voltar
          </Button>
          <Button
            onClick={() => pedir({ uf: escolhida, so: perguntando?.so })}
            disabled={pending || !escolhida}
            className="font-semibold"
          >
            {pending ? <Spinner /> : <FileDown className="size-4" />}
            Puxar certidões
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { puxar, pending, pergunta };
}

/** O botão "Puxar certidões" e o andamento. Igual nas duas telas. */
export function PuxarCertidoes({
  operacaoId,
  certidoes: c,
  destaque,
}: {
  operacaoId: string;
  certidoes: CertidoesView;
  destaque: boolean;
}) {
  const puxando = c.lista.filter((x) => x.estado === 'puxando').length;
  useAcompanhar(operacaoId, puxando);
  const { puxar, pending, pergunta } = usePuxar(operacaoId, c.uf);

  const faltam = faltaPuxar(c.lista, c.uf);
  const nome = (e: SituacaoCertidao['estado']) =>
    c.lista.filter((x) => x.estado === e).map((x) => x.nome);
  const limpas = nome('limpa');
  const pendentes = nome('pendencia');
  const conferir = c.lista.filter((x) => x.estado === 'conferir');
  const deFora = nome('outro_estado');
  const vencidas = c.lista.filter((x) => x.estado === 'vencida' && !x.esperar).map((x) => x.nome);
  const esperar = c.lista.filter((x) => x.esperar).map((x) => x.nome);
  const falharam = c.lista
    .filter((x) => x.falha && !['anexada', 'limpa'].includes(x.estado))
    .map((x) => x.nome);
  const temResposta =
    [limpas, pendentes, conferir, deFora, vencidas, esperar, falharam].flat().length > 0;
  const rotulo =
    faltam.length === c.lista.length
      ? 'Puxar certidões'
      : c.lista.some((x) => x.estado === 'vazia')
        ? 'Puxar as que faltam'
        : 'Puxar de novo';
  const mostraBotao = c.podePuxar && puxando === 0 && faltam.length > 0;

  if (!mostraBotao && puxando === 0 && !temResposta) return null;

  return (
    <div className="space-y-3 rounded-lg border border-neutral-200 p-4">
      {puxando > 0 && (
        <div className="flex items-start gap-3 text-sm" role="status">
          <Spinner className="mt-0.5 text-amber-600" />
          <div>
            <div className="font-semibold text-neutral-900">
              {puxando === 1 ? 'Puxando 1 certidão' : `Puxando ${puxando} certidões`}
            </div>
            <div className="text-neutral-700">
              Leva uns 4 minutos.{c.euPedi && ' Pode sair da tela, a gente avisa.'}
            </div>
          </div>
        </div>
      )}

      {mostraBotao && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button
            variant={destaque ? 'default' : 'outline'}
            disabled={pending || c.impede !== null}
            onClick={() => puxar()}
            className="h-10 px-4 font-semibold"
          >
            {pending ? <Spinner /> : <FileDown className="size-4" />}
            {rotulo}
          </Button>
          {c.impede ? (
            <p className="flex items-center gap-2 text-sm text-amber-900">
              <CircleAlert className="size-4 shrink-0" />
              {c.impede}
            </p>
          ) : (
            <p className="text-sm text-neutral-700">
              Leva uns 4 minutos. Pode sair da tela, a gente avisa.
            </p>
          )}
        </div>
      )}

      {temResposta && (
        <ul className="space-y-1.5 text-sm text-neutral-800">
          <Resposta tom="vermelho" titulo="Tem pendência" nomes={pendentes} />
          {conferir.map((x) => (
            <Resposta
              key={x.consulta}
              tom="ambar"
              titulo={`Conferir ${x.nome}`}
              nomes={[x.motivo ?? 'abra o PDF.']}
            />
          ))}
          <Resposta tom="ambar" titulo="Saiu para outro estado" nomes={deFora} />
          <Resposta
            tom="ambar"
            titulo={c.podePuxar ? 'Precisa puxar de novo' : 'Venceu'}
            nomes={vencidas}
          />
          <Resposta tom="ambar" titulo="Vence antes do cartório" nomes={esperar} />
          <Resposta tom="ambar" titulo="Não veio" nomes={falharam} />
          <Resposta tom="verde" titulo="Nada consta" nomes={limpas} />
        </ul>
      )}
      {pergunta}
    </div>
  );
}

const TOM = {
  vermelho: { Icone: CircleX, cor: 'text-red-600', titulo: 'text-red-700' },
  ambar: { Icone: CircleAlert, cor: 'text-amber-600', titulo: 'text-amber-800' },
  verde: { Icone: CircleCheck, cor: 'text-green-600', titulo: 'text-green-700' },
} as const;

function Resposta({
  tom,
  titulo,
  nomes,
}: {
  tom: keyof typeof TOM;
  titulo: string;
  nomes: string[];
}) {
  if (nomes.length === 0) return null;
  const { Icone, cor, titulo: corTitulo } = TOM[tom];
  return (
    <li className="flex items-start gap-2">
      <Icone className={`mt-0.5 size-4 shrink-0 ${cor}`} />
      <span>
        <strong className={`font-semibold ${corTitulo}`}>{titulo}:</strong> {nomes.join(', ')}
      </span>
    </li>
  );
}
