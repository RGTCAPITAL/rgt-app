'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Plus, Upload } from 'lucide-react';
import { Kanban, type LeadCard } from './kanban';
import type { ModeloMensagem } from '@/lib/crm/mensagem';
import type { DonoOption } from './lead-form';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Props = {
  leads: LeadCard[];
  modelos: ModeloMensagem[];
  donos: DonoOption[];
  meuId: string;
  isAdmin: boolean;
  podeTrocarDono: boolean;
  podeImportar: boolean;
  leadParaAbrir: string | null;
};

export function CrmShell({
  leads,
  modelos,
  donos,
  meuId,
  isAdmin,
  podeTrocarDono,
  podeImportar,
  leadParaAbrir,
}: Props) {
  const [novoAberto, setNovoAberto] = useState(false);

  return (
    <>
      <div className="mb-4 flex justify-end gap-2">
        {podeImportar && (
          <Link href="/crm/importar" className={cn(buttonVariants({ variant: 'outline' }))}>
            <Upload className="size-4" />
            Importar CSV
          </Link>
        )}
        <button
          type="button"
          onClick={() => setNovoAberto(true)}
          className={cn(buttonVariants({ variant: 'default' }))}
        >
          <Plus className="size-4" />
          Novo credor
        </button>
      </div>

      <Kanban
        leads={leads}
        modelos={modelos}
        donos={donos}
        meuId={meuId}
        isAdmin={isAdmin}
        podeTrocarDono={podeTrocarDono}
        abrirNovo={novoAberto}
        onNovoFechado={() => setNovoAberto(false)}
        leadParaAbrir={leadParaAbrir}
      />
    </>
  );
}
