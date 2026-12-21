'use client';

import { useState, useTransition } from 'react';

import type { ResultadoBusca } from '@/lib/contato/buscar';
import { NOME_FONTE } from '@/lib/contato/tipos';

import { buscarContatoDoCredor } from './contato-action';

function fmtNumero(n: string): string {
  const d = n.replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return n;
}

const ORIGEM: Record<string, string> = {
  cadastro: 'CPF do cadastro',
  diario: 'CPF achado no Diário',
  judit: 'CPF da consulta ao tribunal',
  credilink_nome: 'achado pelo nome',
};

/**
 * Busca o contato do credor e mostra os telefones na ordem de
 * ligação. "Usar" põe o número (e o CPF, se faltava) no formulário; quem salva
 * é o botão Salvar do cartão, como qualquer edição.
 */
export function BuscarContato({
  leadId,
  jaAchou,
  onUsarTelefone,
  onUsarCpf,
}: {
  leadId: string;
  /** Já existe contato achado: buscar de novo paga outra vez. */
  jaAchou: boolean;
  onUsarTelefone: (numero: string) => void;
  onUsarCpf: (cpf: string) => void;
}) {
  const [r, setR] = useState<ResultadoBusca | null>(null);
  const [pending, startTransition] = useTransition();

  function buscar() {
    startTransition(async () => {
      setR(await buscarContatoDoCredor(leadId));
    });
  }

  return (
    <div className="rounded-md border border-neutral-200 bg-neutral-50 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="font-medium">Contato do credor</p>
          <p className="text-xs text-neutral-500">
            {r?.ok ? `${NOME_FONTE[r.fonte]} · ` : ''}
            {jaAchou && !r
              ? 'já temos o contato; só busque de novo se os números não servirem'
              : 'cada busca é cobrada'}
          </p>
        </div>
        <button
          type="button"
          onClick={buscar}
          disabled={pending}
          className="h-8 rounded-md bg-neutral-900 px-3 text-xs font-medium text-white disabled:opacity-60"
        >
          {pending ? 'Buscando…' : r || jaAchou ? 'Buscar de novo' : 'Buscar contato'}
        </button>
      </div>

      {r && !r.ok && <p className="mt-2 text-red-600">{r.erro}</p>}

      {r?.ok && !r.encontrado && (
        <p className="mt-2 text-amber-700">
          Não achou{r.motivo ? `: ${r.motivo}` : ''}.{' '}
          {r.buscaPor === 'nome' ? 'Foi pelo nome: com o CPF a chance é bem maior.' : ''}
        </p>
      )}

      {r?.ok && r.encontrado && r.contato && (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-neutral-600">
            {r.buscaPor === 'cpf' ? (ORIGEM[r.cpfOrigem ?? ''] ?? 'pelo CPF') : 'pelo nome'}
            {r.nomeAchado ? ` · ${r.nomeAchado}` : ''}
            {r.contato.idade !== null ? ` · ${r.contato.idade} anos` : ''}
            {r.contato.idoso ? ' (prioridade por idade)' : ''}
            {r.situacaoReceita ? ` · Receita: ${r.situacaoReceita}` : ''}
          </p>
          {r.aConfirmar && (
            <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
              {r.buscaPor === 'cpf'
                ? 'O CPF do cadastro está no nome de outra pessoa. Confira o CPF antes de ligar.'
                : 'Achado só pelo nome: pode ser outra pessoa com o mesmo nome. Confirme antes de ligar.'}
            </p>
          )}
          {r.contato.obito === 'sim' && (
            <p className="rounded bg-red-50 px-2 py-1 text-xs text-red-700">
              Credor falecido{r.contato.obitoData ? ` em ${r.contato.obitoData}` : ''}: o precatório
              é do espólio. Falar com os herdeiros.
            </p>
          )}
          {r.cpfAchado && r.cpfOrigem !== 'cadastro' && !r.aConfirmar && (
            <button
              type="button"
              className="text-xs text-blue-700 underline"
              onClick={() => onUsarCpf(r.cpfAchado!)}
            >
              Pôr este CPF no cadastro
            </button>
          )}
          <ul className="divide-y divide-neutral-200 rounded border border-neutral-200 bg-white">
            {r.contato.telefones.slice(0, 8).map((t, i) => (
              <li key={t.numero} className="flex items-center justify-between gap-2 px-2 py-1.5">
                <span>
                  <span className="text-neutral-400">{i + 1}.</span> {fmtNumero(t.numero)}
                  <span className="ml-2 text-xs text-neutral-500">
                    {t.tipo}
                    {t.whatsapp ? ' · WhatsApp' : ''}
                    {t.estrelas !== null ? ` · ${t.estrelas}★` : ''}
                    {t.doCredor ? ' · do credor' : ` · ${t.deQuem ?? 'outra pessoa'}`}
                  </span>
                </span>
                <button
                  type="button"
                  className="text-xs text-blue-700 underline"
                  onClick={() => onUsarTelefone(t.numero)}
                >
                  Usar
                </button>
              </li>
            ))}
          </ul>
          {r.contato.telefones.length === 0 && (
            <p className="text-xs text-neutral-500">Achou a pessoa, mas sem telefone.</p>
          )}
        </div>
      )}
    </div>
  );
}
