'use client';

import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

/**
 * Mesmo critério do acompanhamento do Diário (cnj20): só número com os 20
 * dígitos do CNJ entra na fila. "123/2019" mostraria a opção do ofício e nunca
 * seria olhado.
 */
export const temProcessoNoDiario = (numero: string | null) =>
  (numero ?? '').replace(/\D/g, '').length === 20;

/** Motivo da perda e "ainda não saiu o ofício": iguais no quadro e na ficha do credor. */
export function CamposPerda({
  id,
  motivo,
  onMotivo,
  semOficio,
  onSemOficio,
  temProcesso,
  desligado,
}: {
  id: string;
  motivo: string;
  onMotivo: (v: string) => void;
  semOficio: boolean;
  onSemOficio: (v: boolean) => void;
  temProcesso: boolean;
  desligado?: boolean;
}) {
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>Motivo *</Label>
        <Textarea
          id={id}
          value={motivo}
          onChange={(e) => onMotivo(e.target.value)}
          rows={3}
          placeholder="Ex: cliente desistiu, valor abaixo do mínimo, fora do ICP"
          disabled={desligado}
          autoFocus
        />
      </div>

      {temProcesso && (
        <div className="flex flex-col gap-1">
          <label className="flex items-start gap-2 text-sm text-neutral-800">
            <input
              type="checkbox"
              checked={semOficio}
              disabled={desligado}
              onChange={(e) => {
                onSemOficio(e.target.checked);
                if (e.target.checked && !motivo.trim()) {
                  onMotivo('Ainda não saiu o ofício requisitório.');
                }
              }}
              className="mt-0.5 size-4 shrink-0 accent-neutral-900"
            />
            <span>Ainda não saiu o ofício requisitório</span>
          </label>
          <p className="pl-6 text-sm text-neutral-700">
            A RGT avisa quando o Diário citar o ofício (regra Processo andou).
          </p>
        </div>
      )}
    </>
  );
}
