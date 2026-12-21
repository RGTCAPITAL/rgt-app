'use client';

import { Phone } from 'lucide-react';

import type { ParaLigar } from '@/lib/crm/para-ligar';

function fmtNumero(n: string): string {
  const corte = n.length === 11 ? 7 : 6;
  return `(${n.slice(0, 2)}) ${n.slice(2, corte)}-${n.slice(corte)}`;
}

/** No cartão do credor: o que já se sabe antes de ligar. */
export function ParaLigarSecao({
  dados,
  onUsarTelefone,
}: {
  dados: ParaLigar;
  onUsarTelefone: (numero: string) => void;
}) {
  return (
    <section className="space-y-3 rounded-lg border border-neutral-200 p-3 text-xs">
      <h3 className="flex items-center gap-1.5 font-medium text-neutral-900">
        <Phone className="size-3.5 text-neutral-500" />
        Antes de ligar
      </h3>
      {dados.motivo && <p className="text-neutral-900">{dados.motivo}</p>}
      {dados.gancho && (
        <p className="rounded-md bg-green-50 px-2 py-1.5 text-green-900">
          <b className="font-semibold">Para a ligação:</b> {dados.gancho}
        </p>
      )}
      {dados.confirmar.length > 0 && (
        <div>
          <p className="font-medium text-neutral-900">Confirmar na conversa</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-neutral-700">
            {dados.confirmar.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      {dados.falta && <p className="text-amber-700">{dados.falta}.</p>}
      {dados.telefones.length > 0 && (
        <ul className="divide-y divide-neutral-200 rounded border border-neutral-200">
          {dados.telefones.map((t, i) => (
            <li key={t.numero} className="flex items-center justify-between gap-2 px-2 py-1.5">
              <span>
                <span className="text-neutral-400">{i + 1}.</span> {fmtNumero(t.numero)}
                <span className="ml-2 text-neutral-500">
                  {t.tipo}
                  {t.whatsapp ? ' · WhatsApp' : ''}
                </span>
              </span>
              <button
                type="button"
                className="text-sky-700 hover:underline"
                onClick={() => onUsarTelefone(t.numero)}
              >
                Usar
              </button>
            </li>
          ))}
        </ul>
      )}
      {dados.emails.length > 0 && (
        <p className="break-words text-neutral-700">
          <span className="font-medium text-neutral-900">E-mail:</span> {dados.emails.join(' · ')}
        </p>
      )}
      {dados.enderecos.length > 0 && (
        <div className="text-neutral-700">
          <p className="font-medium text-neutral-900">Endereço</p>
          {dados.enderecos.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </div>
      )}
    </section>
  );
}
