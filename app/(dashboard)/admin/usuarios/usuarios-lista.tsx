'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { UserPlus } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { fraseCredoresLiberados, impedimentos, type ResumoExclusao } from '@/lib/auth/conta';
import { atualizarPerfil, excluirUsuario, resumoExclusao, toggleAtivo } from './actions';
import { ConvidarDialog } from './convidar-dialog';

export type UsuarioRow = {
  id: string;
  email: string;
  nome: string | null;
  ativo: boolean;
  created_at: string;
  perfil_slug: string | null;
};

const PERFIS = [
  { value: 'comercial', label: 'Comercial' },
  { value: 'broker', label: 'Broker/Parceiro' },
  { value: 'juridico', label: 'Jurídico' },
  { value: 'gestao', label: 'Gestão' },
  { value: 'admin', label: 'Admin' },
] as const;

function fmtData(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/**
 * Perfil é categoria, não status: selo neutro para todos (22/12/2026). Antes
 * cada perfil tinha uma cor (admin vermelho, gestão azul...), e vermelho no app
 * quer dizer erro. Só "sem perfil" ganha âmbar, porque pede ação.
 */
function corPerfil(slug: string | null): string {
  if (!slug) return 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'; // NULL = sem perfil
  return 'bg-neutral-100 text-neutral-800';
}

export function UsuariosLista({ usuarios, meuId }: { usuarios: UsuarioRow[]; meuId: string }) {
  const [erro, setErro] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [convidando, setConvidando] = useState(false);
  const [_, startTransition] = useTransition();

  // Mudança de perfil só sai daqui depois de confirmada. Antes ia direto no
  // onChange do <select>, e no macOS o scroll do trackpad sobre um select
  // nativo troca a opção — dava pra promover um broker a admin sem clicar.
  const [trocaPerfil, setTrocaPerfil] = useState<{
    usuario: UsuarioRow;
    novoPerfil: string;
  } | null>(null);
  const [alvoAtivo, setAlvoAtivo] = useState<UsuarioRow | null>(null);
  // Excluir: a janela abre e pergunta ao banco o que a conta tem antes de
  // oferecer o botão. `resumo` null = ainda conferindo.
  const [alvoExcluir, setAlvoExcluir] = useState<UsuarioRow | null>(null);
  const [resumo, setResumo] = useState<ResumoExclusao | null>(null);
  const [erroResumo, setErroResumo] = useState<string | null>(null);

  function abrirExcluir(u: UsuarioRow) {
    setAlvoExcluir(u);
    setResumo(null);
    setErroResumo(null);
    startTransition(async () => {
      const res = await resumoExclusao(u.id);
      if (res.ok) setResumo(res.resumo);
      else setErroResumo(res.error);
    });
  }

  function confirmarExcluir() {
    if (!alvoExcluir) return;
    const u = alvoExcluir;
    setErro(null);
    setPendingId(u.id);
    setAlvoExcluir(null);
    startTransition(async () => {
      const res = await excluirUsuario(u.id);
      if (!res.ok) {
        setErro(res.error);
        toast.error(res.error);
      } else {
        const credores = fraseCredoresLiberados(res.credores);
        toast.success(`${u.nome ?? u.email} foi excluído.${credores ? ` ${credores}` : ''}`);
      }
      setPendingId(null);
    });
  }

  function confirmarTrocaPerfil() {
    if (!trocaPerfil) return;
    const { usuario, novoPerfil } = trocaPerfil;
    const label = PERFIS.find((p) => p.value === novoPerfil)?.label ?? novoPerfil;
    setErro(null);
    setPendingId(usuario.id);
    setTrocaPerfil(null);
    startTransition(async () => {
      const res = await atualizarPerfil(usuario.id, novoPerfil);
      if (!res.ok) {
        setErro(res.error);
        toast.error(res.error);
      } else {
        toast.success(`${usuario.nome ?? usuario.email} agora é ${label}`);
      }
      setPendingId(null);
    });
  }

  function confirmarToggleAtivo() {
    if (!alvoAtivo) return;
    const u = alvoAtivo;
    const novoAtivo = !u.ativo;
    setErro(null);
    setPendingId(u.id);
    setAlvoAtivo(null);
    startTransition(async () => {
      const res = await toggleAtivo(u.id, novoAtivo);
      if (!res.ok) {
        setErro(res.error);
        toast.error(res.error);
      } else {
        toast.success(`${u.nome ?? u.email} ${novoAtivo ? 'reativado' : 'desativado'}`);
      }
      setPendingId(null);
    });
  }

  return (
    <div>
      {erro && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {erro}
        </div>
      )}

      <div className="mb-5 flex justify-end">
        <Button onClick={() => setConvidando(true)}>
          <UserPlus className="size-4" />
          Convidar usuário
        </Button>
      </div>

      <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-left text-xs tracking-wide text-neutral-500 uppercase">
              <tr>
                <th className="px-5 py-3 font-medium">Nome</th>
                <th className="px-5 py-3 font-medium">Email</th>
                <th className="px-5 py-3 font-medium">Perfil</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Criado</th>
                <th className="px-5 py-3 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {usuarios.map((u) => {
                const eu = u.id === meuId;
                const carregando = pendingId === u.id;
                return (
                  <tr key={u.id} className={carregando ? 'opacity-50' : ''}>
                    <td className="px-5 py-4">
                      <span className="font-medium text-neutral-900">{u.nome ?? '—'}</span>
                      {eu && (
                        <span className="ml-2 rounded-md bg-neutral-100 px-1.5 py-0.5 text-xs font-medium text-neutral-700">
                          você
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-neutral-700">{u.email}</td>
                    <td className="px-5 py-4">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${corPerfil(u.perfil_slug)}`}
                      >
                        {PERFIS.find((p) => p.value === u.perfil_slug)?.label ?? 'sem perfil'}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      {u.ativo ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-green-700">
                          <span className="size-2 rounded-full bg-green-600" aria-hidden />
                          Ativo
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-neutral-500">
                          <span
                            className="size-2 rounded-full border border-neutral-400"
                            aria-hidden
                          />
                          Desativado
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-neutral-500">{fmtData(u.created_at)}</td>
                    <td className="px-5 py-4">
                      <div className="flex items-center justify-end gap-2">
                        <select
                          value={u.perfil_slug ?? ''}
                          onChange={(e) => {
                            const novo = e.target.value;
                            if (novo === u.perfil_slug) return;
                            setTrocaPerfil({ usuario: u, novoPerfil: novo });
                          }}
                          disabled={carregando}
                          aria-label={`Perfil de ${u.nome ?? u.email}`}
                          className="h-8 rounded-lg border border-neutral-300 bg-white px-2 text-sm text-neutral-900 outline-none focus:border-neutral-900"
                        >
                          {PERFIS.map((p) => (
                            <option key={p.value} value={p.value}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setAlvoAtivo(u)}
                          disabled={carregando}
                        >
                          {u.ativo ? 'Desativar' : 'Ativar'}
                        </Button>
                        {/* Só depois de desativar: dois passos pra ninguém
                            apagar uma conta sem querer. */}
                        {!u.ativo && !eu && (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => abrirExcluir(u)}
                            disabled={carregando}
                          >
                            Excluir
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {convidando && <ConvidarDialog onClose={() => setConvidando(false)} />}

      <AlertDialog
        open={trocaPerfil !== null}
        onOpenChange={(aberto) => !aberto && setTrocaPerfil(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mudar o perfil de acesso?</AlertDialogTitle>
            <AlertDialogDescription className="text-neutral-700">
              {trocaPerfil && (
                <>
                  <strong className="text-neutral-900">
                    {trocaPerfil.usuario.nome ?? trocaPerfil.usuario.email}
                  </strong>{' '}
                  deixa de ser{' '}
                  {PERFIS.find((p) => p.value === trocaPerfil.usuario.perfil_slug)?.label ??
                    'sem perfil'}{' '}
                  e passa a ser{' '}
                  <strong className="text-neutral-900">
                    {PERFIS.find((p) => p.value === trocaPerfil.novoPerfil)?.label}
                  </strong>
                  .
                  {trocaPerfil.novoPerfil === 'admin' && (
                    <span className="mt-3 block rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                      Admin enxerga e altera tudo, inclusive os perfis dos outros usuários.
                    </span>
                  )}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmarTrocaPerfil}>Mudar perfil</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={alvoAtivo !== null}
        onOpenChange={(aberto) => !aberto && setAlvoAtivo(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {alvoAtivo?.ativo ? 'Desativar este usuário?' : 'Reativar este usuário?'}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-neutral-700">
              {alvoAtivo && (
                <>
                  <strong className="text-neutral-900">{alvoAtivo.nome ?? alvoAtivo.email}</strong>{' '}
                  {alvoAtivo.ativo
                    ? 'perde o acesso na hora. As operações e os credores continuam no lugar.'
                    : 'volta a conseguir entrar no sistema com o perfil atual.'}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmarToggleAtivo}
              variant={alvoAtivo?.ativo ? 'destructive' : 'default'}
            >
              {alvoAtivo?.ativo ? 'Desativar' : 'Reativar'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={alvoExcluir !== null}
        onOpenChange={(aberto) => !aberto && setAlvoExcluir(null)}
      >
        <AlertDialogContent>
          {(() => {
            const nome = alvoExcluir?.nome ?? alvoExcluir?.email ?? '';
            const motivos = resumo ? impedimentos(resumo) : [];
            if (erroResumo || !resumo)
              return (
                <>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Excluir {nome}?</AlertDialogTitle>
                    <AlertDialogDescription className="text-neutral-700">
                      {erroResumo ?? 'Conferindo o que essa conta tem…'}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Fechar</AlertDialogCancel>
                  </AlertDialogFooter>
                </>
              );
            if (motivos.length)
              return (
                <>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Não dá para excluir {nome}</AlertDialogTitle>
                    <AlertDialogDescription render={<div />} className="text-neutral-700">
                      <p>Essa conta já tem trabalho registrado:</p>
                      <ul className="my-2 list-disc pl-5">
                        {motivos.map((m) => (
                          <li key={m}>{m}</li>
                        ))}
                      </ul>
                      <p>
                        Esses registros mostram quem fez o quê e não podem ficar sem autor. A conta
                        continua desativada, sem acesso.
                      </p>
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Fechar</AlertDialogCancel>
                  </AlertDialogFooter>
                </>
              );
            const credores = fraseCredoresLiberados(resumo.credores);
            return (
              <>
                <AlertDialogHeader>
                  <AlertDialogTitle>Excluir {nome} de vez?</AlertDialogTitle>
                  <AlertDialogDescription className="text-neutral-700">
                    Apaga o login e o cadastro. {credores ? `${credores} ` : ''}O e-mail fica livre
                    pra um convite novo. Não tem volta.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction onClick={confirmarExcluir} variant="destructive">
                    Excluir
                  </AlertDialogAction>
                </AlertDialogFooter>
              </>
            );
          })()}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
