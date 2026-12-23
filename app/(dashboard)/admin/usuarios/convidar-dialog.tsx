'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { UserPlus } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ComoFunciona } from '@/components/ui/como-funciona';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { convidarUsuario } from './actions';

const PERFIS = [
  {
    value: 'comercial',
    label: 'Comercial',
    ajuda:
      'Estagiário de vendas: só a própria pasta de credores, as conversas e as operações dele. Não vê o Banco de processos',
  },
  {
    value: 'broker',
    label: 'Broker/Parceiro',
    ajuda: 'Parceiro de fora: só os próprios credores e operações, e vê o Banco de processos',
  },
  {
    value: 'juridico',
    label: 'Jurídico',
    ajuda: 'Advogado: só vê as operações enviadas para ele. Não abre o Banco de processos',
  },
  {
    value: 'gestao',
    label: 'Gestão',
    ajuda: 'Vê tudo, importa planilhas e distribui os credores para os estagiários',
  },
  { value: 'admin', label: 'Admin', ajuda: 'Controle total, incluindo usuários' },
] as const;

export function ConvidarDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  // Quem mais entra é estagiário.
  const [perfil, setPerfil] = useState<string>('comercial');
  const [pending, startTransition] = useTransition();

  function submeter() {
    startTransition(async () => {
      const res = await convidarUsuario(email, nome, perfil);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Convite enviado para ${email.trim().toLowerCase()}`);
      router.refresh();
      onClose();
    });
  }

  const perfilInfo = PERFIS.find((p) => p.value === perfil);

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="size-5 text-neutral-700" />
            Convidar usuário
          </DialogTitle>
          <DialogDescription className="text-neutral-700">
            A pessoa recebe um e-mail para criar a senha e entrar.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="conv-nome">
              Nome <span className="text-red-500">*</span>
            </Label>
            <Input
              id="conv-nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              disabled={pending}
              placeholder="Ex: Beatriz Andrade"
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="conv-email">
              E-mail <span className="text-red-500">*</span>
            </Label>
            <Input
              id="conv-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={pending}
              placeholder="beatriz@rgtcapital.com.br"
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="conv-perfil">
              Perfil <span className="text-red-500">*</span>
            </Label>
            <select
              id="conv-perfil"
              value={perfil}
              onChange={(e) => setPerfil(e.target.value)}
              disabled={pending}
              className="h-9 rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-900"
            >
              {PERFIS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            {perfilInfo && <p className="text-sm text-neutral-700">{perfilInfo.ajuda}</p>}
          </div>

          <ComoFunciona titulo="E se o e-mail não chegar?">
            O convite chega por e-mail e vale como primeiro acesso. Se não chegar, confira o SMTP do
            projeto no painel do Supabase.
          </ComoFunciona>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={submeter} disabled={pending || !nome.trim() || !email.trim()}>
            {pending ? (
              <>
                <Spinner size={3} />
                Enviando…
              </>
            ) : (
              <>
                <UserPlus className="size-4" />
                Enviar convite
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
