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
    // min-w-0 + quebra em qualquer ponto: no celular, endereço ou e-mail sem
    // espaço alargava a janela inteira (teste de 21/12, tela de 360 px).
    <section className="min-w-0 space-y-3 rounded-lg border border-neutral-200 p-4 text-sm [overflow-wrap:anywhere]">
      <h3 className="flex items-center gap-1.5 font-semibold text-neutral-900">
        <Phone className="size-4 text-neutral-500" />
        Antes de ligar
      </h3>
      {dados.motivo && <p className="text-neutral-900">{dados.motivo}</p>}
      {dados.gancho && (
        <p className="rounded-md bg-sky-50 px-3 py-2 text-sky-900">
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
        <ul className="divide-y divide-neutral-200 rounded-md border border-neutral-200">
          {dados.telefones.map((t, i) => (
            <li key={t.numero} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0">
                <span className="text-neutral-500">{i + 1}.</span>{' '}
                {/* No celular, tocar no número liga. */}
                <a
                  href={`tel:+55${t.numero}`}
                  className="font-medium text-neutral-900 hover:underline"
                >
                  {fmtNumero(t.numero)}
                </a>
                <span className="ml-2 text-neutral-600">
                  {t.tipo}
                  {t.whatsapp ? ' · WhatsApp' : ''}
                </span>
              </span>
              <button
                type="button"
                className="shrink-0 rounded-md px-2.5 py-1.5 font-medium text-sky-700 hover:bg-sky-50 hover:underline"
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
