'use client';

import { useRouter } from 'next/navigation';
import { Eye } from 'lucide-react';

/** Admin e gestão: de quem é a pasta que está na tela. */
export function SeletorPessoa({
  atual,
  meuId,
  pessoas,
}: {
  atual: string;
  meuId: string;
  pessoas: { id: string; nome: string }[];
}) {
  const router = useRouter();
  return (
    <label className="mb-3 flex items-center gap-2 text-sm text-neutral-600">
      <Eye className="size-4 text-neutral-400" />
      <span>Vendo a pasta de</span>
      <select
        value={atual}
        onChange={(e) =>
          router.push(
            e.target.value === meuId
              ? '/hoje'
              : `/hoje?pessoa=${encodeURIComponent(e.target.value)}`,
          )
        }
        className="h-8 rounded-md border border-neutral-200 bg-white px-2 text-sm font-medium text-neutral-900 outline-none focus:border-neutral-900"
      >
        {pessoas.map((p) => (
          <option key={p.id} value={p.id}>
            {p.id === meuId ? `${p.nome} (você)` : p.nome}
          </option>
        ))}
      </select>
    </label>
  );
}
