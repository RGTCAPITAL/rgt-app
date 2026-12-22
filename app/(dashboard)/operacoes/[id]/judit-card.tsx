'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { CheckCircle, RefreshCw, Search, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ComoFunciona } from '@/components/ui/como-funciona';
import { TEXTO } from '@/components/ui/tons';
import { Spinner } from '@/components/ui/spinner';
import { rodarConsultaJudit } from './judit-actions';
import { RED_FLAG_LABEL, type RedFlag } from '@/lib/judit/types';
import { fmtDataBR } from '@/lib/formatters';

type Props = {
  operacaoId: string;
  numeroProcesso: string;
  atualizadoEm: string | null;
  redFlags: RedFlag[];
  juditConfigurada: boolean;
};

function fmtRel(iso: string): string {
  const dias = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (dias === 0) return 'hoje';
  if (dias === 1) return 'ontem';
  return `há ${dias} dias`;
}

export function JuditCard({
  operacaoId,
  numeroProcesso,
  atualizadoEm,
  redFlags,
  juditConfigurada,
}: Props) {
  const [pending, startTransition] = useTransition();
  const [ultimasFlags, setUltimasFlags] = useState<RedFlag[]>(redFlags);
  const [ultimaConsulta, setUltimaConsulta] = useState<string | null>(atualizadoEm);

  function rodar() {
    startTransition(async () => {
      const res = await rodarConsultaJudit(operacaoId);
      if (!res.ok) {
        toast.error(res.erro);
        return;
      }
      setUltimasFlags(res.redFlags);
      setUltimaConsulta(new Date().toISOString());
      toast.success(
        res.redFlags.length === 0
          ? 'Consulta Judit OK · nenhum red flag'
          : `Consulta Judit OK · ${res.redFlags.length} red flag${res.redFlags.length === 1 ? '' : 's'}`,
      );
    });
  }

  // Sem chave real, o cartão não aparece. Antes mostrava um aviso pedindo a
  // JUDIT_API_KEY no .env.local — jargão de dev na tela do Renato, e sobre uma
  // integração que decidimos não contratar (RGT-80: o DJEN cobre 99%).
  if (!juditConfigurada) return null;

  const semConsulta = !ultimaConsulta;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-3 text-base font-semibold">
          <span className="flex items-center gap-2">
            <Search className={`size-4 ${TEXTO.operacoes}`} />
            Consulta Judit
          </span>
          <Button variant="outline" size="sm" onClick={rodar} disabled={pending}>
            {pending ? (
              <>
                <Spinner size={3} />
                Consultando…
              </>
            ) : (
              <>
                <RefreshCw className="size-3.5" />
                {semConsulta ? 'Rodar consulta' : 'Atualizar dados'}
              </>
            )}
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {semConsulta ? (
          <p className="text-sm text-neutral-700">Nenhuma consulta feita ainda.</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm text-neutral-500">
              <CheckCircle className="size-4 text-green-600" />
              Última consulta{' '}
              <span className="font-medium text-neutral-900">{fmtRel(ultimaConsulta!)}</span> ·{' '}
              {fmtDataBR(ultimaConsulta!)}
            </div>

            {ultimasFlags.length === 0 ? (
              <div className="flex items-center gap-2 text-sm font-medium text-green-700">
                <CheckCircle className="size-4 shrink-0" />
                Nenhum red flag
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-sm font-medium text-neutral-800">
                  {ultimasFlags.length} red flag{ultimasFlags.length === 1 ? '' : 's'} detectado
                  {ultimasFlags.length === 1 ? '' : 's'}
                </div>
                <ul className="space-y-2">
                  {ultimasFlags.map((flag) => (
                    <li
                      key={flag}
                      className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
                    >
                      <XCircle className="size-4 shrink-0" />
                      <span>{RED_FLAG_LABEL[flag] ?? flag}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        <ComoFunciona>
          A consulta traz do CNJ as partes, movimentações, penhoras e o status do processo{' '}
          <span className="font-mono">{numeroProcesso}</span>. O Robson valida cada red flag e
          decide se a operação avança.
        </ComoFunciona>
      </CardContent>
    </Card>
  );
}
