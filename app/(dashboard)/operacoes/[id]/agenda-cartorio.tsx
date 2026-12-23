'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CalendarCheck, CalendarClock, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { TEXTO } from '@/components/ui/tons';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { erroDataCartorio, minimoDoCampo } from '@/lib/fluxo/cartorio';
import { agendarCartorio } from './fluxo-actions';

export type CartorioMarcado = {
  em: string | null; // ISO
  nome: string | null;
  endereco: string | null;
};

/** "aaaa-mm-ddThh:mm" no horário de Brasília, pro campo datetime-local. */
function paraCampo(iso: string): string {
  const d = new Date(new Date(iso).getTime() - 3 * 3600 * 1000);
  return d.toISOString().slice(0, 16);
}

function quandoBR(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Etapa Cartório: marcar data, hora e local (pedido do Renato em 03/12/2026).
 * Depois de marcado mostra o compromisso, com "Remarcar".
 */
export function AgendaCartorio({
  operacaoId,
  atual,
}: {
  operacaoId: string;
  atual: CartorioMarcado | null;
}) {
  const router = useRouter();
  const marcado = atual?.em ? atual : null;
  const [editando, setEditando] = useState(!marcado);
  const [quando, setQuando] = useState(marcado?.em ? paraCampo(marcado.em) : '');
  const [cartorio, setCartorio] = useState(marcado?.nome ?? '');
  const [endereco, setEndereco] = useState(marcado?.endereco ?? '');
  const [pending, startTransition] = useTransition();

  function salvar() {
    // Achado 20 (22/12): data que já passou é recusada antes de ir ao servidor.
    const erro = erroDataCartorio(quando, Date.now());
    if (erro) {
      toast.error(erro);
      return;
    }
    startTransition(async () => {
      const r = await agendarCartorio(operacaoId, { quando, cartorio, endereco });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(marcado ? 'Cartório remarcado' : 'Cartório marcado');
      setEditando(false);
      router.refresh();
    });
  }

  if (!editando && marcado?.em) {
    return (
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-green-200 bg-green-50 p-4">
        <div className="space-y-1 text-sm">
          <div className="flex items-center gap-2 font-semibold text-green-800">
            <CalendarCheck className="size-4" />
            Marcado para {quandoBR(marcado.em)}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-neutral-800">
            {marcado.nome}
            {marcado.endereco && (
              <span className="flex items-center gap-1 text-neutral-700">
                <MapPin className="size-3.5" />
                {marcado.endereco}
              </span>
            )}
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => setEditando(true)}>
          Remarcar
        </Button>
      </div>
    );
  }

  const campo =
    'h-10 w-full rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-sky-600';

  return (
    <div className="space-y-4 rounded-lg border border-neutral-200 p-5">
      <div className="flex items-center gap-2 text-base font-semibold text-neutral-900">
        <CalendarClock className={`size-4 ${TEXTO.operacoes}`} />
        {marcado ? 'Remarcar o cartório' : 'Marcar o cartório'}
      </div>
      <div className="grid gap-3 sm:grid-cols-[200px_minmax(0,1fr)]">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-neutral-700">Dia e hora</span>
          <input
            type="datetime-local"
            min={minimoDoCampo(hojeEmSaoPaulo())}
            value={quando}
            onChange={(e) => setQuando(e.target.value)}
            disabled={pending}
            className={campo}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-neutral-700">Cartório</span>
          <input
            value={cartorio}
            onChange={(e) => setCartorio(e.target.value)}
            placeholder="Ex.: 2º Tabelionato de Notas de Maceió"
            disabled={pending}
            className={campo}
          />
        </label>
        <label className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="text-sm font-medium text-neutral-700">Endereço (opcional)</span>
          <input
            value={endereco}
            onChange={(e) => setEndereco(e.target.value)}
            placeholder="Rua, número, bairro"
            disabled={pending}
            className={campo}
          />
        </label>
      </div>
      <div className="flex justify-end gap-2">
        {marcado && (
          <Button variant="ghost" onClick={() => setEditando(false)} disabled={pending}>
            Cancelar
          </Button>
        )}
        <Button
          onClick={salvar}
          disabled={pending || !quando || !cartorio.trim()}
          className="font-semibold"
        >
          {pending ? <Spinner /> : <CalendarCheck className="size-4" />}
          {marcado ? 'Salvar nova data' : 'Marcar cartório'}
        </Button>
      </div>
    </div>
  );
}
