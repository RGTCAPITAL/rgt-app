'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Bot, RotateCcw, Send, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ComoFunciona } from '@/components/ui/como-funciona';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { MensagemHistorico, PlanoRobo } from '@/lib/whatsapp/robo/decidir';
import { ROTULO_DADO, valorDado, type DadosColetados } from '@/lib/whatsapp/robo/schema';
import { simularRobo } from './actions';

type Passo = { plano: PlanoRobo };

/**
 * Cor com significado (limpeza visual, 22/12): azul o caminho normal (a IA
 * respondeu), âmbar quando o código interveio, vermelho quando a IA errou ou
 * foi barrada. `anel` contorna o balão que não veio direto da IA.
 */
const FONTE: Record<
  PlanoRobo['fonte'],
  { rotulo: string; explica: string; cor: string; anel: string }
> = {
  freio_entrada: {
    rotulo: 'Freio de entrada',
    explica: 'O código respondeu sozinho. A IA nem viu a mensagem.',
    cor: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
    anel: 'ring-1 ring-amber-300',
  },
  ia: {
    rotulo: 'IA (Claude)',
    explica: 'A IA escreveu e o freio de saída aprovou.',
    cor: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200',
    anel: '',
  },
  freio_saida: {
    rotulo: 'Freio de saída',
    explica: 'A IA escreveu algo proibido. O texto dela não saiu.',
    cor: 'bg-red-50 text-red-700 ring-1 ring-red-200',
    anel: 'ring-1 ring-red-300',
  },
  erro_ia: {
    rotulo: 'Erro da IA',
    explica: 'A IA falhou. A pessoa recebeu a passagem pro broker.',
    cor: 'bg-red-50 text-red-700 ring-1 ring-red-200',
    anel: 'ring-1 ring-red-300',
  },
};

const ABERTURA_FRIA =
  'Olá! Aqui é da RGT Capital. Vimos que você tem um processo com ofício requisitório expedido. Podemos conversar sobre ele?';

export function Simulador() {
  const [credor, setCredor] = useState('José Ribamar da Silva');
  const [tribunal, setTribunal] = useState('TJAL');
  const [devedor, setDevedor] = useState('Estado de Alagoas');
  const [idade, setIdade] = useState('');
  const [frio, setFrio] = useState(false);

  const [historico, setHistorico] = useState<MensagemHistorico[]>([]);
  const [fontes, setFontes] = useState<Record<number, PlanoRobo['fonte']>>({});
  const [recusasDePreco, setRecusasDePreco] = useState(0);
  const [naoEntendidas, setNaoEntendidas] = useState(0);
  const [ultimo, setUltimo] = useState<Passo | null>(null);
  const [dados, setDados] = useState<DadosColetados | null>(null);
  const [parou, setParou] = useState<{ motivo: string; urgente: boolean; optout: boolean } | null>(
    null,
  );
  const [texto, setTexto] = useState('');
  const [pending, startTransition] = useTransition();

  const comecou = historico.length > 0;

  function recomecar() {
    setHistorico([]);
    setFontes({});
    setRecusasDePreco(0);
    setNaoEntendidas(0);
    setUltimo(null);
    setDados(null);
    setParou(null);
    setTexto('');
  }

  function enviar() {
    const conteudo = texto.trim();
    if (!conteudo || pending || parou) return;

    const base: MensagemHistorico[] =
      historico.length === 0 && frio ? [{ autor: 'humano', conteudo: ABERTURA_FRIA }] : historico;
    const comPessoa = [...base, { autor: 'contato' as const, conteudo }];
    setHistorico(comPessoa);
    setTexto('');

    startTransition(async () => {
      const r = await simularRobo({
        historico: comPessoa,
        ctx: {
          recusasDePreco,
          naoEntendidasSeguidas: naoEntendidas,
          idadeTitular: idade ? Number(idade) : null,
        },
        processo: {
          credor: credor || null,
          tribunal: tribunal || null,
          ente_devedor: devedor || null,
          numero_processo: null,
        },
      });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }

      const { plano } = r;
      setUltimo({ plano });
      if (plano.enviar) {
        setFontes((f) => ({ ...f, [comPessoa.length]: plano.fonte }));
        setHistorico([...comPessoa, { autor: 'bot', conteudo: plano.enviar }]);
      }
      if (plano.recusouPreco) setRecusasDePreco((n) => n + 1);
      setNaoEntendidas((n) => (plano.naoEntendeu ? n + 1 : 0));
      if (plano.dados) setDados(plano.dados);
      if (plano.pausar || plano.optout) {
        setParou({
          motivo: plano.pausar?.motivo ?? '',
          urgente: plano.pausar?.urgente ?? false,
          optout: plano.optout,
        });
      }
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="flex min-h-[32rem] flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
        <div className="grid gap-4 border-b border-neutral-200 p-5 sm:grid-cols-2">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 sm:col-span-2">
            <p className="text-base font-semibold text-neutral-900">O que a RGT já sabe</p>
            <ComoFunciona>
              O robô apresenta esses dados ao cliente e pede confirmação. Para testar, tente
              perguntar o preço duas vezes, dizer que é golpe ou contar que o titular faleceu.
            </ComoFunciona>
          </div>
          <Campo rotulo="Credor" valor={credor} onChange={setCredor} travado={comecou} />
          <Campo rotulo="Tribunal" valor={tribunal} onChange={setTribunal} travado={comecou} />
          <Campo rotulo="Devedor" valor={devedor} onChange={setDevedor} travado={comecou} />
          <Campo
            rotulo="Idade do titular (opcional)"
            valor={idade}
            onChange={(v) => setIdade(v.replace(/\D/g, '').slice(0, 3))}
            travado={comecou}
          />
          <label className="flex items-center gap-2 text-sm text-neutral-700 sm:col-span-2">
            <input
              type="checkbox"
              checked={frio}
              disabled={comecou}
              onChange={(e) => setFrio(e.target.checked)}
            />
            A RGT escreveu primeiro (contato frio, não veio do site)
          </label>
        </div>

        <ol className="flex flex-1 flex-col gap-4 overflow-y-auto bg-neutral-50 p-5">
          {!comecou && (
            <li className="m-auto max-w-sm text-center text-base text-neutral-700">
              Escreva como se fosse o cliente.
            </li>
          )}
          {historico.map((m, i) => {
            const daRgt = m.autor !== 'contato';
            const fonte = fontes[i];
            return (
              <li
                key={i}
                className={cn('flex flex-col gap-1', daRgt ? 'items-end' : 'items-start')}
              >
                {daRgt && (
                  <span className="flex items-center gap-1 text-xs text-neutral-500">
                    {m.autor === 'bot' ? (
                      <Bot className="size-3.5" />
                    ) : (
                      <UserRound className="size-3.5" />
                    )}
                    {m.autor === 'bot' ? 'Robô' : 'Equipe RGT'}
                    {fonte && <span>· {FONTE[fonte].rotulo}</span>}
                  </span>
                )}
                <div
                  className={cn(
                    'max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap',
                    daRgt
                      ? 'rounded-br-md bg-neutral-100 text-neutral-800'
                      : 'rounded-bl-md bg-white text-neutral-900 ring-1 ring-neutral-200',
                    fonte && FONTE[fonte].anel,
                  )}
                >
                  {m.conteudo}
                </div>
              </li>
            );
          })}
          {pending && (
            <li className="flex items-center gap-2 self-end text-sm text-neutral-700">
              <Spinner /> o robô está pensando…
            </li>
          )}
        </ol>

        {parou ? (
          <div
            className={cn(
              'flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4 text-sm',
              parou.urgente
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-amber-200 bg-amber-50 text-amber-900',
            )}
          >
            <p>
              <span className="font-semibold">
                {parou.optout ? 'Pediu pra sair.' : 'O robô parou.'}
              </span>{' '}
              {parou.motivo}
              {!parou.optout && ' Numa conversa real, ela iria agora pro broker.'}
              {parou.urgente && ' Urgente: avisaria o Renato.'}
            </p>
            <Button size="sm" variant="outline" onClick={recomecar}>
              <RotateCcw className="size-3.5" /> Recomeçar
            </Button>
          </div>
        ) : (
          <form
            className="flex items-end gap-3 border-t border-neutral-200 p-4"
            onSubmit={(e) => {
              e.preventDefault();
              enviar();
            }}
          >
            <Textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  enviar();
                }
              }}
              rows={2}
              placeholder="Escreva como o cliente… (Enter envia, Shift+Enter quebra linha)"
              className="min-h-0 flex-1 resize-none"
              disabled={pending}
            />
            <Button type="submit" disabled={pending || !texto.trim()}>
              {pending ? <Spinner /> : <Send className="size-4" />}
              Enviar
            </Button>
          </form>
        )}
      </div>

      <aside className="flex flex-col gap-4">
        <Painel titulo="Última decisão">
          {ultimo ? (
            <div className="flex flex-col gap-3 text-sm">
              <span
                className={cn(
                  'w-fit rounded-full px-2.5 py-1 text-xs font-medium',
                  FONTE[ultimo.plano.fonte].cor,
                )}
              >
                {FONTE[ultimo.plano.fonte].rotulo}
              </span>
              <p className="text-neutral-700">{FONTE[ultimo.plano.fonte].explica}</p>
              {ultimo.plano.gatilho && (
                <p>
                  <span className="text-neutral-500">Gatilho:</span>{' '}
                  <span className="text-neutral-900">{ultimo.plano.gatilho}</span>
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-neutral-500">Nada ainda.</p>
          )}
        </Painel>

        <Painel titulo="Dados anotados">
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2.5 text-sm">
            {(Object.keys(ROTULO_DADO) as (keyof DadosColetados)[]).map((k) => (
              <div key={k} className="contents">
                <dt className="text-neutral-600">{ROTULO_DADO[k]}</dt>
                <dd className="text-right font-medium text-neutral-900">
                  {valorDado(dados?.[k] ?? null)}
                </dd>
              </div>
            ))}
          </dl>
        </Painel>
      </aside>
    </div>
  );
}

function Campo({
  rotulo,
  valor,
  onChange,
  travado,
}: {
  rotulo: string;
  valor: string;
  onChange: (v: string) => void;
  travado: boolean;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-medium text-neutral-700">{rotulo}</span>
      <Input value={valor} onChange={(e) => onChange(e.target.value)} disabled={travado} />
    </label>
  );
}

function Painel({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
      <h2 className="mb-3 text-base font-semibold text-neutral-900">{titulo}</h2>
      {children}
    </section>
  );
}
