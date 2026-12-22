'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Check, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { criarTarefa, atualizarStatusTarefa } from './tarefas-actions';
import { fmtDataBR } from '@/lib/formatters';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { separarLinks } from '@/lib/tarefas/links';

const LABEL_STATUS: Record<string, string> = {
  pendente: 'reaberta',
  em_andamento: 'iniciada',
  concluida: 'concluída',
  cancelada: 'cancelada',
};

export type Tarefa = {
  id: string;
  titulo: string;
  descricao: string | null;
  destinatario_perfil: string | null;
  destinatario_id: string | null;
  prazo: string | null;
  status: string;
  created_at: string;
  criado_por: { nome: string | null } | null;
  destinatario: { nome: string | null } | null;
};

export type UsuarioOpt = { id: string; nome: string | null };

const PERFIS_LABEL: Record<string, string> = {
  admin: 'Admin',
  gestao: 'Gestão',
  juridico: 'Jurídico',
  broker: 'Broker',
  comercial: 'Comercial',
};

const STATUS_LABEL: Record<string, { label: string; cor: string }> = {
  pendente: { label: 'Pendente', cor: 'bg-neutral-100 text-neutral-700' },
  em_andamento: { label: 'Em andamento', cor: 'bg-sky-50 text-sky-700' },
  concluida: { label: 'Concluída', cor: 'bg-green-50 text-green-700' },
  cancelada: { label: 'Cancelada', cor: 'bg-red-50 text-red-700' },
};

function estaAtrasada(prazo: string | null, status: string): boolean {
  if (!prazo || status === 'concluida' || status === 'cancelada') return false;
  return prazo < hojeEmSaoPaulo();
}

type Props = {
  operacaoId: string;
  tarefas: Tarefa[];
  usuarios: UsuarioOpt[];
  meuId: string;
};

export function TabTarefas({ operacaoId, tarefas, usuarios, meuId }: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [destPerfil, setDestPerfil] = useState('');
  const [destId, setDestId] = useState('');
  const [prazo, setPrazo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  // Qual tarefa está mudando de status: sem isso, todos os botões da lista
  // ficavam apagados juntos e não dava pra saber em qual você clicou.
  const [tarefaPendente, setTarefaPendente] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function criar() {
    setErro(null);
    if (!titulo.trim()) {
      setErro('Título obrigatório.');
      return;
    }
    startTransition(async () => {
      const res = await criarTarefa({
        operacaoId,
        titulo,
        descricao: descricao || undefined,
        destinatarioPerfil: destPerfil || undefined,
        destinatarioId: destId || undefined,
        prazo: prazo || undefined,
      });
      if (!res.ok) {
        setErro(res.error);
        toast.error(res.error);
        return;
      }
      const criada = titulo;
      setTitulo('');
      setDescricao('');
      setDestPerfil('');
      setDestId('');
      setPrazo('');
      setModalOpen(false);
      toast.success(`Tarefa criada: ${criada}`);
    });
  }

  function mudarStatus(id: string, status: string) {
    setErro(null);
    setTarefaPendente(id);
    startTransition(async () => {
      const res = await atualizarStatusTarefa(id, status);
      setTarefaPendente(null);
      if (!res.ok) {
        setErro(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`Tarefa ${LABEL_STATUS[status] ?? 'atualizada'}`);
    });
  }

  const abertas = tarefas.filter((t) => t.status === 'pendente' || t.status === 'em_andamento');
  const fechadas = tarefas.filter((t) => t.status === 'concluida' || t.status === 'cancelada');

  return (
    <div>
      <div className="mb-5 flex items-center justify-between gap-3">
        <span className="text-sm text-neutral-700">
          {abertas.length} tarefa{abertas.length === 1 ? '' : 's'} aberta
          {abertas.length === 1 ? '' : 's'}
          {fechadas.length > 0 &&
            ` · ${fechadas.length} fechada${fechadas.length === 1 ? '' : 's'}`}
        </span>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="size-4" />
          Nova tarefa
        </Button>
      </div>

      {erro && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {erro}
        </div>
      )}

      {tarefas.length === 0 ? (
        <p className="py-6 text-center text-sm text-neutral-500">Nenhuma tarefa nesta operação</p>
      ) : (
        <div className="space-y-3">
          {[...abertas, ...fechadas].map((t) => {
            const atrasada = estaAtrasada(t.prazo, t.status);
            const stat = STATUS_LABEL[t.status] ?? STATUS_LABEL.pendente;
            return (
              <div
                key={t.id}
                className={`rounded-lg border p-4 text-sm ${
                  atrasada ? 'border-red-300 bg-red-50/50' : 'border-neutral-200 bg-white'
                } ${tarefaPendente === t.id ? 'animate-pulse opacity-60' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${stat.cor}`}>
                        {stat.label}
                      </span>
                      {atrasada && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">
                          Atrasada
                        </span>
                      )}
                      <span className="font-medium text-neutral-900">{t.titulo}</span>
                    </div>
                    {(() => {
                      // Aqui o cartão não é link: a URL da publicação vira um
                      // link de verdade em vez de texto pra copiar.
                      const { texto, links } = separarLinks(t.descricao);
                      return (
                        <>
                          {texto && (
                            <p className="mt-1.5 text-sm whitespace-pre-wrap text-neutral-800">
                              {texto}
                            </p>
                          )}
                          {links.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-x-3 text-sm">
                              {links.map((l) => (
                                <a
                                  key={l.url}
                                  href={l.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-sky-700 underline underline-offset-2 hover:text-sky-800"
                                >
                                  {l.rotulo}
                                </a>
                              ))}
                            </div>
                          )}
                        </>
                      );
                    })()}
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-neutral-500">
                      {t.criado_por?.nome && <span>Por {t.criado_por.nome}</span>}
                      <span>
                        Para:{' '}
                        {t.destinatario?.nome ??
                          (t.destinatario_perfil ? PERFIS_LABEL[t.destinatario_perfil] : '—')}
                      </span>
                      {t.prazo && (
                        <span className={atrasada ? 'font-medium text-red-700' : ''}>
                          Prazo {fmtDataBR(t.prazo)}
                        </span>
                      )}
                    </div>
                  </div>
                  {t.status !== 'concluida' && t.status !== 'cancelada' && (
                    <div className="flex shrink-0 flex-wrap justify-end gap-2">
                      {t.status === 'pendente' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => mudarStatus(t.id, 'em_andamento')}
                          disabled={pending}
                        >
                          Iniciar
                        </Button>
                      )}
                      <Button
                        size="sm"
                        onClick={() => mudarStatus(t.id, 'concluida')}
                        disabled={pending}
                      >
                        <Check className="size-3.5" />
                        Concluir
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => mudarStatus(t.id, 'cancelada')}
                        disabled={pending}
                      >
                        Cancelar
                      </Button>
                    </div>
                  )}
                  {t.status === 'concluida' && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => mudarStatus(t.id, 'pendente')}
                      disabled={pending}
                      className="shrink-0"
                    >
                      Reabrir
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-900/40 p-4"
          onClick={() => !pending && setModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-semibold text-neutral-900">Nova tarefa</h2>

            <label className="mt-4 flex flex-col gap-1.5 text-sm">
              <span className="text-sm font-medium text-neutral-700">Título *</span>
              <input
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                disabled={pending}
                placeholder="Ex: Enviar certidão federal 2º grau"
                className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-900"
                autoFocus
              />
            </label>

            <label className="mt-4 flex flex-col gap-1.5 text-sm">
              <span className="text-sm font-medium text-neutral-700">Descrição (opcional)</span>
              <textarea
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                disabled={pending}
                rows={2}
                className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-900"
              />
            </label>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="text-sm font-medium text-neutral-700">Perfil destino</span>
                <select
                  value={destPerfil}
                  onChange={(e) => {
                    setDestPerfil(e.target.value);
                    if (e.target.value) setDestId('');
                  }}
                  disabled={pending}
                  className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-900"
                >
                  <option value="">—</option>
                  {Object.entries(PERFIS_LABEL).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="text-sm font-medium text-neutral-700">Ou pessoa</span>
                <select
                  value={destId}
                  onChange={(e) => {
                    setDestId(e.target.value);
                    if (e.target.value) setDestPerfil('');
                  }}
                  disabled={pending}
                  className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-900"
                >
                  <option value="">—</option>
                  {usuarios
                    .filter((u) => u.id !== meuId)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nome ?? '—'}
                      </option>
                    ))}
                </select>
              </label>
            </div>

            <label className="mt-4 flex flex-col gap-1.5 text-sm">
              <span className="text-sm font-medium text-neutral-700">Prazo (opcional)</span>
              <input
                type="date"
                value={prazo}
                onChange={(e) => setPrazo(e.target.value)}
                disabled={pending}
                className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-900"
              />
            </label>

            {erro && (
              <div className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                {erro}
              </div>
            )}

            <div className="mt-6 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={pending}>
                Cancelar
              </Button>
              <Button onClick={criar} disabled={pending || !titulo.trim()}>
                {pending ? 'Criando…' : 'Criar tarefa'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
