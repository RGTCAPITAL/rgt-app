'use client';

import { useState } from 'react';
import { CalendarClock, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogRetorno } from '../crm/dialog-retorno';
import { DialogDisparo } from '../crm/dialog-disparo';

/**
 * Atalhos do painel do credor. Reaproveitam os diálogos do CRM tal como são
 * (mesmas actions): marcar retorno sem sair da conversa, e mandar o modelo
 * aprovado quando a janela de 24h fechou.
 */
export function BotaoRetorno({
  lead,
  desligado,
}: {
  lead: { id: string; nome: string };
  desligado?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        className="w-full"
        disabled={desligado}
        onClick={() => setAberto(true)}
      >
        <CalendarClock className="size-3.5" />
        Marcar retorno
      </Button>
      <DialogRetorno lead={aberto ? lead : null} onFechar={() => setAberto(false)} />
    </>
  );
}

export function BotaoModelo({
  lead,
  desligado,
  rotulo = 'Mandar modelo aprovado',
}: {
  lead: { id: string; nome: string };
  desligado?: boolean;
  rotulo?: string;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Button size="sm" disabled={desligado} onClick={() => setAberto(true)}>
        <Send className="size-3.5" />
        {rotulo}
      </Button>
      <DialogDisparo lead={aberto ? lead : null} onFechar={() => setAberto(false)} />
    </>
  );
}
