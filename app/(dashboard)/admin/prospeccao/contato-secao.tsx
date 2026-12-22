'use client';

import { useEffect, useState } from 'react';
import { Phone } from 'lucide-react';

import { NOME_FONTE } from '@/lib/contato/tipos';

import { contatoDoProcesso, type ContatoDoProcesso } from './contato-action';

function fmtNumero(n: string): string {
  const d = n.replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return n;
}

const ORIGEM: Record<string, string> = {
  cadastro: 'pelo CPF do cadastro',
  diario: 'pelo CPF achado no Diário',
  judit: 'pelo CPF da consulta ao tribunal',
  credilink_nome: 'só pelo nome (a confirmar)',
};

/**
 * Painel do processo: o contato que a Rita (ou o botão do CRM) já achou.
 * Ao distribuir, o telefone do credor vai junto pro cartão no CRM.
 */
export function ContatoSecao({ prospeccaoId }: { prospeccaoId: string }) {
  const [c, setC] = useState<ContatoDoProcesso | undefined>(undefined);

  useEffect(() => {
    let vivo = true;
    contatoDoProcesso(prospeccaoId).then((r) => vivo && setC(r));
    return () => {
      vivo = false;
    };
  }, [prospeccaoId]);

  if (!c) return null; // ainda carregando, ou ninguém buscou

  const tels = c.contato?.telefones ?? [];
  return (
    <section className="border-t border-neutral-200 px-6 py-5 text-sm">
      <h3 className="mb-3 flex items-center gap-1.5 font-semibold text-neutral-900">
        <Phone className="size-4 text-neutral-500" />
        Contato do credor
      </h3>
      {!c.encontrado ? (
        <p className="text-amber-700">Não achou{c.motivo ? `: ${c.motivo}` : ''}.</p>
      ) : (
        <div className="space-y-3">
          <p className="text-neutral-700">
            Achado{' '}
            {c.buscaPor === 'cpf'
              ? (ORIGEM[c.cpfOrigem ?? ''] ?? 'pelo CPF')
              : ORIGEM.credilink_nome}
            {c.contato?.idade != null ? ` · ${c.contato.idade} anos` : ''}
            {c.contato?.idoso ? ' (prioridade por idade)' : ''}
            {' · '}
            {new Date(c.quando).toLocaleDateString('pt-BR')} · {NOME_FONTE[c.fonte]}
          </p>
          {c.contato?.obito === 'sim' && (
            <p className="rounded-lg bg-amber-50 px-3 py-2.5 text-amber-900">
              Credor falecido: o precatório é do espólio. Falar com os herdeiros.
            </p>
          )}
          {tels.length === 0 ? (
            <p className="text-neutral-700">Achou a pessoa, mas sem telefone.</p>
          ) : (
            <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200">
              {tels.slice(0, 5).map((t, i) => (
                <li key={t.numero} className="px-3 py-2.5">
                  <span className="text-neutral-500">{i + 1}.</span>{' '}
                  <span className="font-medium text-neutral-900 tabular-nums">
                    {fmtNumero(t.numero)}
                  </span>
                  <span className="ml-2 text-xs text-neutral-500">
                    {t.tipo}
                    {t.whatsapp ? ' · WhatsApp' : ''}
                    {t.doCredor ? ' · do credor' : ` · ${t.deQuem ?? 'outra pessoa'}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {(c.contato?.emails ?? []).length > 0 && (
            <p className="text-neutral-700">
              <span className="font-medium text-neutral-900">E-mail:</span>{' '}
              {c
                .contato!.emails.slice(0, 3)
                .map((e) => e.email)
                .join(' · ')}
            </p>
          )}
          {(c.contato?.enderecos ?? []).length > 0 && (
            <div className="text-neutral-700">
              <p className="font-medium text-neutral-900">Endereço</p>
              <ul>
                {c.contato!.enderecos!.slice(0, 3).map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
