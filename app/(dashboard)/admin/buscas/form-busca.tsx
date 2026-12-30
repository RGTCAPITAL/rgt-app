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
  ASSUNTOS_DA_BUSCA,
  buscaSchema,
  DEVEDORES,
  DIAS_DA_SEMANA,
  FASES,
  REPETICOES,
  type Repeticao,
} from '@/lib/busca-programada/busca';
import { TRIBUNAIS_DJEN } from '@/lib/djen/tribunais';
import { cn } from '@/lib/utils';
import { criarBusca } from './actions';
import { EscolhaVarios } from './escolha-varios';

const CAMPO = 'h-9 w-full rounded-md border border-neutral-200 bg-white px-2 text-sm';

const VAZIO = {
  nome: '',
  devedores: [] as string[],
  assuntos: [] as string[],
  tribunais: [] as string[],
  fases: [] as string[],
  valorMinimo: '',
  valorMaximo: '',
  quantos: '2000',
  repetir: 'semanal' as Repeticao,
  dias: [5],
  hora: 22,
};

const TRIBUNAIS = TRIBUNAIS_DJEN.flatMap((g) =>
  g.siglas.map((s) => ({ key: s, rotulo: s, grupo: g.titulo })),
);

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
  children,
}: {
  id: string;
  rotulo: string;
  ajuda?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{rotulo}</Label>
      {children}
      {ajuda && <span className="text-sm text-neutral-700">{ajuda}</span>}
    </div>
  );
}

export function FormBusca() {
  const [pending, startTransition] = useTransition();
  const [f, setF] = useState(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const mudar = (x: Partial<typeof VAZIO>) => {
    setErro(null);
    setF((a) => ({ ...a, ...x }));
  };

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    const lida = buscaSchema.safeParse({
      ...f,
      valorMinimo: numero(f.valorMinimo),
      valorMaximo: numero(f.valorMaximo),
      quantos: numero(f.quantos) ?? 0,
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

  /** Uma vez só roda num dia: escolher outro troca. */
  function virarDia(d: number) {
    if (f.repetir === 'uma_vez') mudar({ dias: [d] });
    else mudar({ dias: f.dias.includes(d) ? f.dias.filter((x) => x !== d) : [...f.dias, d] });
  }

  return (
    <Card>
      <CardContent>
        <form onSubmit={enviar} className="space-y-5">
          <h2 className="text-lg font-semibold text-neutral-900">Nova busca</h2>
          <Campo id="busca-nome" rotulo="Nome da busca">
            <Input
              id="busca-nome"
              value={f.nome}
              maxLength={80}
              placeholder="INSS, auxílio-acidente"
              onChange={(e) => mudar({ nome: e.target.value })}
            />
          </Campo>

          <Campo
            id="busca-devedor"
            rotulo="Quem deve"
            ajuda="Municípios, outros estados e Correios não entram: a RGT não compra."
          >
            <EscolhaVarios
              id="busca-devedor"
              opcoes={DEVEDORES}
              valor={f.devedores}
              aoMudar={(devedores) => mudar({ devedores })}
              textoTodos="Todos que a RGT compra"
            />
          </Campo>
          <Campo id="busca-assunto" rotulo="Assunto">
            <EscolhaVarios
              id="busca-assunto"
              opcoes={ASSUNTOS_DA_BUSCA}
              valor={f.assuntos}
              aoMudar={(assuntos) => mudar({ assuntos })}
              textoTodos="Todos os assuntos"
            />
          </Campo>
          <Campo id="busca-tribunal" rotulo="Tribunal">
            <EscolhaVarios
              id="busca-tribunal"
              opcoes={TRIBUNAIS}
              valor={f.tribunais}
              aoMudar={(tribunais) => mudar({ tribunais })}
              textoTodos="Todos os tribunais"
            />
          </Campo>
          <Campo
            id="busca-fase"
            rotulo="Fase"
            ajuda={
              f.devedores.includes('alagoas')
                ? 'Do Estado de Alagoas só entra precatório já pedido.'
                : f.fases.length === 0
                  ? 'Já pagos e sem conta aprovada ficam de fora.'
                  : undefined
            }
          >
            <EscolhaVarios
              id="busca-fase"
              opcoes={FASES}
              valor={f.fases}
              aoMudar={(fases) => mudar({ fases })}
              textoTodos="Todas as fases"
            />
          </Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo id="busca-valor" rotulo="Valor a partir de (R$)">
              <Input
                id="busca-valor"
                inputMode="decimal"
                value={f.valorMinimo}
                placeholder="Qualquer"
                onChange={(e) => mudar({ valorMinimo: e.target.value })}
              />
            </Campo>
            <Campo id="busca-valor-ate" rotulo="Valor até (R$)">
              <Input
                id="busca-valor-ate"
                inputMode="decimal"
                value={f.valorMaximo}
                placeholder="Qualquer"
                onChange={(e) => mudar({ valorMaximo: e.target.value })}
              />
            </Campo>
          </div>

          <div className="space-y-4 border-t border-neutral-100 pt-5">
            <Campo id="busca-quantos" rotulo="Quantos processos">
              <Input
                id="busca-quantos"
                inputMode="numeric"
                value={f.quantos}
                onChange={(e) => mudar({ quantos: e.target.value })}
              />
            </Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo id="busca-repetir" rotulo="Repetir">
                <select
                  id="busca-repetir"
                  className={CAMPO}
                  value={f.repetir}
                  onChange={(e) => {
                    const repetir = e.target.value as Repeticao;
                    mudar({ repetir, dias: repetir === 'uma_vez' ? f.dias.slice(0, 1) : f.dias });
                  }}
                >
                  {REPETICOES.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.rotulo}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo id="busca-hora" rotulo="Hora">
                <select
                  id="busca-hora"
                  className={CAMPO}
                  value={f.hora}
                  onChange={(e) => mudar({ hora: Number(e.target.value) })}
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {h}h
                    </option>
                  ))}
                </select>
              </Campo>
            </div>
            {f.repetir !== 'diaria' && (
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-neutral-900">
                  {f.repetir === 'uma_vez' ? 'Dia' : 'Dias'}
                </legend>
                <div className="grid grid-cols-7 gap-1">
                  {DIAS_DA_SEMANA.map((d, i) => {
                    const marcado = f.dias.includes(i);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={marcado}
                        aria-label={d}
                        onClick={() => virarDia(i)}
                        className={cn(
                          'h-9 rounded-md border text-sm transition',
                          marcado
                            ? 'border-neutral-900 bg-neutral-900 text-white'
                            : 'border-neutral-200 text-neutral-700 hover:border-neutral-400',
                        )}
                      >
                        {d.slice(0, 3)}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}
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
