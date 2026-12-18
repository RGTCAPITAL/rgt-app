'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import {
  buscaSchema,
  DEVEDORES,
  DIAS_DA_SEMANA,
  FASES,
  REPETICOES,
  type Busca,
} from '@/lib/busca-programada/busca';
import { ASSUNTOS } from '@/lib/djen/assunto';
import { TRIBUNAIS_DJEN } from '@/lib/djen/tribunais';
import { cn } from '@/lib/utils';
import { criarBusca } from './actions';

const CAMPO = 'h-9 w-full rounded-md border border-neutral-200 bg-white px-2 text-sm';

const VAZIO = {
  nome: '',
  devedor: 'inss' as Busca['devedor'],
  assunto: '' as NonNullable<Busca['assunto']> | '',
  tribunais: [] as string[],
  fase: 'todas' as Busca['fase'],
  valorMinimo: '',
  quantos: '2000',
  repetir: 'semanal' as Busca['repetir'],
  diaDaSemana: 5,
  hora: 22,
  limiteReais: '20',
};

/** "1.500,50" vira 1500.5; vazio, null; o que não é número, NaN (o schema recusa). */
function numero(v: string): number | null {
  const limpo = v.trim().replace(/\./g, '').replace(',', '.');
  if (limpo === '') return null;
  return /^\d+(\.\d+)?$/.test(limpo) ? Number(limpo) : NaN;
}

function Campo({
  id,
  rotulo,
  ajuda,
  className,
  children,
}: {
  id: string;
  rotulo: string;
  ajuda?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <Label htmlFor={id}>{rotulo}</Label>
      {children}
      {ajuda && <span className="text-xs text-neutral-500">{ajuda}</span>}
    </div>
  );
}

function Escolha({
  id,
  valor,
  opcoes,
  aoMudar,
  disabled,
}: {
  id: string;
  valor: string;
  opcoes: readonly { key: string; rotulo: string }[];
  aoMudar: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <select
      id={id}
      className={CAMPO}
      value={valor}
      disabled={disabled}
      onChange={(e) => aoMudar(e.target.value)}
    >
      {opcoes.map((o) => (
        <option key={o.key} value={o.key}>
          {o.rotulo}
        </option>
      ))}
    </select>
  );
}

const DIAS = DIAS_DA_SEMANA.map((d, i) => ({
  key: String(i),
  rotulo: d[0].toUpperCase() + d.slice(1),
}));
const HORAS = Array.from({ length: 24 }, (_, h) => ({ key: String(h), rotulo: `${h}h` }));

export function FormBusca({ limiteDia }: { limiteDia: number }) {
  const [pending, startTransition] = useTransition();
  const [f, setF] = useState(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const mudar = (x: Partial<typeof VAZIO>) => {
    setErro(null);
    setF((a) => ({ ...a, ...x }));
  };
  const alagoas = f.devedor === 'alagoas';
  const limiteDiaTexto = limiteDia.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    const lida = buscaSchema.safeParse({
      ...f,
      assunto: f.assunto || null,
      valorMinimo: numero(f.valorMinimo),
      quantos: numero(f.quantos) ?? 0,
      limiteReais: numero(f.limiteReais) ?? 0,
    });
    if (!lida.success) {
      const p = lida.error.issues[0];
      setErro(p.code === 'invalid_type' ? 'Confira os números: algum não é válido.' : p.message);
      return;
    }
    startTransition(async () => {
      const r = await criarBusca(lida.data);
      if (!r.ok) {
        setErro(r.error);
        return;
      }
      toast.success('Busca criada');
      setF(VAZIO);
    });
  }

  return (
    <Card>
      <CardContent>
        <form onSubmit={enviar} className="space-y-5">
          <h2 className="text-sm font-semibold text-neutral-900">Nova busca</h2>
          <Campo id="busca-nome" rotulo="Nome da busca">
            <Input
              id="busca-nome"
              value={f.nome}
              maxLength={80}
              placeholder="INSS, auxílio-acidente"
              onChange={(e) => mudar({ nome: e.target.value })}
            />
          </Campo>

          <div className="grid grid-cols-2 gap-3">
            <Campo id="busca-devedor" rotulo="Quem deve">
              <Escolha
                id="busca-devedor"
                valor={f.devedor}
                opcoes={DEVEDORES}
                aoMudar={(v) =>
                  mudar({
                    devedor: v as Busca['devedor'],
                    // Alagoas: só TJAL e só precatório já expedido.
                    ...(v === 'alagoas'
                      ? { tribunais: [], fase: 'precatorio' as const }
                      : alagoas && { fase: 'todas' as const }),
                  })
                }
              />
            </Campo>
            <Campo id="busca-assunto" rotulo="Assunto">
              <Escolha
                id="busca-assunto"
                valor={f.assunto}
                opcoes={[{ key: '', rotulo: 'Qualquer assunto' }, ...ASSUNTOS]}
                aoMudar={(v) => mudar({ assunto: v as typeof f.assunto })}
              />
            </Campo>
            <Campo id="busca-fase" rotulo="Fase">
              <Escolha
                id="busca-fase"
                valor={f.fase}
                opcoes={FASES}
                disabled={alagoas}
                aoMudar={(v) => mudar({ fase: v as Busca['fase'] })}
              />
            </Campo>
            <Campo id="busca-valor" rotulo="Valor a partir de (R$)">
              <Input
                id="busca-valor"
                inputMode="decimal"
                value={f.valorMinimo}
                placeholder="Qualquer valor"
                onChange={(e) => mudar({ valorMinimo: e.target.value })}
              />
            </Campo>
          </div>

          {alagoas ? (
            <p className="text-xs text-neutral-500">
              Dívida do Estado de Alagoas: só no TJAL e só com o precatório já expedido.
            </p>
          ) : (
            <details className="rounded-md border border-neutral-200 px-3 py-2">
              <summary className="cursor-pointer text-sm text-neutral-800">
                Tribunais:{' '}
                <span className="font-medium">
                  {f.tribunais.length === 0 ? 'todos' : f.tribunais.join(', ')}
                </span>
              </summary>
              <div className="mt-3 space-y-3">
                {TRIBUNAIS_DJEN.map((g) => (
                  <fieldset key={g.titulo}>
                    <legend className="mb-1.5 text-xs text-neutral-500">{g.titulo}</legend>
                    <div className="flex flex-wrap gap-1.5">
                      {g.siglas.map((s) => {
                        const marcado = f.tribunais.includes(s);
                        return (
                          <button
                            key={s}
                            type="button"
                            aria-pressed={marcado}
                            onClick={() =>
                              mudar({
                                tribunais: marcado
                                  ? f.tribunais.filter((x) => x !== s)
                                  : [...f.tribunais, s],
                              })
                            }
                            className={cn(
                              'rounded-md border px-2 py-1 text-xs transition',
                              marcado
                                ? 'border-neutral-900 bg-neutral-900 text-white'
                                : 'border-neutral-200 text-neutral-700 hover:border-neutral-400',
                            )}
                          >
                            {s}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                ))}
              </div>
            </details>
          )}

          <div className="grid grid-cols-2 gap-3 border-t border-neutral-100 pt-5">
            <Campo id="busca-quantos" rotulo="Quantos processos">
              <Input
                id="busca-quantos"
                inputMode="numeric"
                value={f.quantos}
                onChange={(e) => mudar({ quantos: e.target.value })}
              />
            </Campo>
            <Campo id="busca-repetir" rotulo="Repetir">
              <Escolha
                id="busca-repetir"
                valor={f.repetir}
                opcoes={REPETICOES}
                aoMudar={(v) => mudar({ repetir: v as Busca['repetir'] })}
              />
            </Campo>
            <Campo id="busca-dia" rotulo="Dia">
              <Escolha
                id="busca-dia"
                valor={String(f.diaDaSemana)}
                opcoes={DIAS}
                aoMudar={(v) => mudar({ diaDaSemana: Number(v) })}
              />
            </Campo>
            <Campo id="busca-hora" rotulo="Hora">
              <Escolha
                id="busca-hora"
                valor={String(f.hora)}
                opcoes={HORAS}
                aoMudar={(v) => mudar({ hora: Number(v) })}
              />
            </Campo>
            <Campo
              id="busca-limite"
              rotulo="A Rita pode gastar até (R$), por vez"
              ajuda={`Com 0, só separa e a Rita não lê. Hoje a leitura automática inteira para em ${limiteDiaTexto} por dia.`}
              className="col-span-2"
            >
              <Input
                id="busca-limite"
                inputMode="decimal"
                value={f.limiteReais}
                onChange={(e) => mudar({ limiteReais: e.target.value })}
              />
            </Campo>
          </div>

          {erro && (
            <p role="alert" className="text-sm text-red-700">
              {erro}
            </p>
          )}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? <Spinner /> : <Plus className="size-4" />}
            Criar busca
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
