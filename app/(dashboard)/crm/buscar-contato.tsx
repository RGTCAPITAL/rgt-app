'use client';

import { useState, useTransition } from 'react';

import { Button } from '@/components/ui/button';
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
    <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-sm">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-semibold text-neutral-900">Contato do credor</p>
          {/* A busca é paga: a frase fica à vista, curta e escura. */}
          <p className="mt-0.5 text-neutral-700">
            {r?.ok ? `${NOME_FONTE[r.fonte]} · ` : ''}
            {jaAchou && !r ? 'Já temos o contato. Cada busca é cobrada.' : 'Cada busca é cobrada.'}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={buscar} disabled={pending}>
          {pending ? 'Buscando…' : r || jaAchou ? 'Buscar de novo' : 'Buscar contato'}
        </Button>
      </div>

      {r && !r.ok && <p className="mt-3 text-red-700">{r.erro}</p>}

      {r?.ok && !r.encontrado && (
        <p className="mt-3 text-amber-700">
          Não achou{r.motivo ? `: ${r.motivo}` : ''}.{' '}
          {r.buscaPor === 'nome' ? 'Foi pelo nome: com o CPF a chance é bem maior.' : ''}
        </p>
      )}

      {r?.ok && r.encontrado && r.contato && (
        <div className="mt-3 space-y-2.5">
          <p className="text-neutral-700">
            {r.buscaPor === 'cpf' ? (ORIGEM[r.cpfOrigem ?? ''] ?? 'pelo CPF') : 'pelo nome'}
            {r.nomeAchado ? ` · ${r.nomeAchado}` : ''}
            {r.contato.idade !== null ? ` · ${r.contato.idade} anos` : ''}
            {r.contato.idoso ? ' (prioridade por idade)' : ''}
            {r.situacaoReceita ? ` · Receita: ${r.situacaoReceita}` : ''}
          </p>
          {r.aConfirmar && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-800">
              {r.buscaPor === 'cpf'
                ? 'O CPF do cadastro está no nome de outra pessoa. Confira o CPF antes de ligar.'
                : 'Achado só pelo nome: pode ser outra pessoa com o mesmo nome. Confirme antes de ligar.'}
            </p>
          )}
          {r.contato.obito === 'sim' && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900">
              Credor falecido{r.contato.obitoData ? ` em ${r.contato.obitoData}` : ''}: o precatório
              é do espólio. Falar com os herdeiros.
            </p>
          )}
          {r.cpfAchado && r.cpfOrigem !== 'cadastro' && !r.aConfirmar && (
            <button
              type="button"
              className="font-medium text-sky-700 underline"
              onClick={() => onUsarCpf(r.cpfAchado!)}
            >
              Pôr este CPF no cadastro
            </button>
          )}
          <ul className="divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white">
            {r.contato.telefones.slice(0, 8).map((t, i) => (
              <li key={t.numero} className="flex items-center justify-between gap-2 px-3 py-2">
                <span>
                  <span className="text-neutral-500">{i + 1}.</span>{' '}
                  <span className="font-medium text-neutral-900">{fmtNumero(t.numero)}</span>
                  <span className="ml-2 text-neutral-600">
                    {t.tipo}
                    {t.whatsapp ? ' · WhatsApp' : ''}
                    {t.estrelas !== null ? ` · ${t.estrelas}★` : ''}
                    {t.doCredor ? ' · do credor' : ` · ${t.deQuem ?? 'outra pessoa'}`}
                  </span>
                </span>
                <button
                  type="button"
                  className="shrink-0 font-medium text-sky-700 underline"
                  onClick={() => onUsarTelefone(t.numero)}
                >
                  Usar
                </button>
              </li>
            ))}
          </ul>
          {r.contato.telefones.length === 0 && (
            <p className="text-neutral-700">Achou a pessoa, mas sem telefone.</p>
          )}
        </div>
      )}
    </div>
  );
}
