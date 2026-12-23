'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { AlertTriangle, Check, ExternalLink, FileUp, Quote, Scale, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ComoFunciona } from '@/components/ui/como-funciona';
import { Spinner } from '@/components/ui/spinner';
import { MAX_ARQUIVOS, MAX_BYTES_ARQUIVO } from '@/lib/autos/envio';
import {
  RECOMENDACAO_TEXTO,
  SITUACAO_TEXTO,
  TEMAS,
  type AutosDaTela,
  type ResultadoAutos,
} from '@/lib/autos/schema';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import {
  abrirAutos,
  autosDoProcesso,
  comecarLeitura,
  desistirDoEnvio,
  prepararEnvio,
  revisarParecer,
} from './actions';

const OLHAR_DE_NOVO_MS = 5_000;
const CONFIANCA = { alta: 'alta', media: 'média', baixa: 'baixa' } as const;
const dia = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

/**
 * "Colocar os autos": o advogado envia o PDF, a Rita lê e escreve o rascunho do
 * parecer. A mesma peça no painel do Banco e na etapa do advogado.
 *
 * `aoUsarRascunho`: na operação, o texto vai para a caixa do parecer da etapa,
 * que já tem os botões de decidir. Sem ele (Banco), só o admin decide aqui.
 */
export function AutosSecao({
  numero,
  aoUsarRascunho,
  className,
}: {
  numero: string;
  aoUsarRascunho?: (texto: string) => void;
  className?: string;
}) {
  const [dados, setDados] = useState<Awaited<ReturnType<typeof autosDoProcesso>> | null>(null);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();
  const campo = useRef<HTMLInputElement>(null);

  const carregar = useCallback(() => autosDoProcesso(numero).then(setDados), [numero]);
  const autos = dados?.pode ? dados.autos : null;
  const lendo = autos?.status === 'lendo';

  useEffect(() => {
    let vivo = true;
    const olhar = () =>
      autosDoProcesso(numero).then(
        (r) => vivo && setDados(r),
        () => undefined, // rede caiu: tenta na próxima volta
      );
    void olhar();
    const t = lendo ? setInterval(olhar, OLHAR_DE_NOVO_MS) : undefined;
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, [numero, lendo]);

  if (!dados?.pode) return null;

  async function enviar(lista: File[]) {
    const pdfs = lista.filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
    if (pdfs.length === 0 || pdfs.length < lista.length) {
      toast.error('Os autos precisam ser em PDF.');
      return;
    }
    if (pdfs.length > MAX_ARQUIVOS) {
      toast.error(`Envie no máximo ${MAX_ARQUIVOS} arquivos por vez.`);
      return;
    }
    const grande = pdfs.find((f) => f.size > MAX_BYTES_ARQUIVO);
    if (grande) {
      toast.error(`"${grande.name}" passa de 50 MB. Divida em partes e envie juntas.`);
      return;
    }
    // Na ordem do nome: "volume 2" depois de "volume 1".
    pdfs.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
    setEnviando('Enviando…');
    let id: string | null = null;
    try {
      const r = await prepararEnvio({
        numero,
        arquivos: pdfs.map((f) => ({ nome: f.name, bytes: f.size })),
      });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      id = r.id;
      const sb = createClient();
      for (const [i, e] of r.envios.entries()) {
        if (pdfs.length > 1) setEnviando(`Enviando ${i + 1} de ${pdfs.length}…`);
        const { error } = await sb.storage
          .from('autos')
          .uploadToSignedUrl(e.caminho, e.token, pdfs[i], { contentType: 'application/pdf' });
        if (error) throw error;
      }
      const c = await comecarLeitura(id);
      if (!c.ok) throw new Error(c.error);
      id = null;
      await carregar();
    } catch (e) {
      console.error('[autos] envio:', e);
      toast.error('O envio não terminou. Confira a internet e tente de novo.');
      if (id) await desistirDoEnvio(id).catch(() => undefined);
    } finally {
      setEnviando(null);
    }
  }

  function tentarDeNovo(id: string) {
    iniciar(async () => {
      const r = await comecarLeitura(id);
      if (!r.ok) toast.error(r.error);
      await carregar();
    });
  }

  async function abrir(id: string, i: number) {
    // A aba abre já no clique: depois da espera o navegador bloquearia.
    const aba = window.open('', '_blank');
    const r = await abrirAutos(id, i);
    if (r.ok && aba) aba.location.href = r.url;
    else {
      aba?.close();
      toast.error(r.ok ? 'O navegador bloqueou a nova aba.' : r.error);
    }
  }

  return (
    <section className={cn('text-sm', className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-base font-semibold text-neutral-900">
          <Scale className="size-4 text-neutral-500" />
          Autos e parecer
        </h3>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={enviando !== null || lendo}
          onClick={() => campo.current?.click()}
        >
          {enviando ? <Spinner className="size-4" /> : <FileUp className="size-4" />}
          {enviando ?? (autos ? 'Colocar outros autos' : 'Colocar os autos')}
        </Button>
        <input
          ref={campo}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          className="hidden"
          aria-label="Escolher os PDFs dos autos"
          onChange={(e) => {
            const lista = [...(e.target.files ?? [])];
            e.target.value = '';
            if (lista.length > 0) void enviar(lista);
          }}
        />
      </div>

      {!autos ? (
        <div className="space-y-2">
          <p className="text-neutral-800">Envie o PDF dos autos baixado do tribunal.</p>
          <ComoFunciona>
            A Rita lê os autos e escreve o rascunho do parecer para você corrigir.
          </ComoFunciona>
        </div>
      ) : (
        <div className="space-y-5">
          <p className="text-neutral-500">
            {autos.arquivos.map((nome, i) => (
              <button
                key={i}
                type="button"
                onClick={() => void abrir(autos.id, i)}
                className="mr-3 inline-flex items-center gap-1 font-medium text-sky-700 hover:underline"
              >
                {nome}
                <ExternalLink className="size-3.5" />
              </button>
            ))}
            {autos.paginas ? `${autos.paginas.toLocaleString('pt-BR')} páginas · ` : ''}
            enviado{autos.enviadoPor ? ` por ${autos.enviadoPor}` : ''} em {dia(autos.quando)}
          </p>

          {lendo && (
            <p className="flex items-center gap-2 rounded-lg bg-neutral-50 p-4 text-neutral-800">
              <Spinner className="size-4" />A Rita está lendo os autos. Pode sair e voltar depois.
            </p>
          )}
          {autos.status === 'erro' && (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-amber-50 p-4 text-amber-900">
              <span>{autos.erro}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={ocupado}
                onClick={() => tentarDeNovo(autos.id)}
              >
                Tentar de novo
              </Button>
            </div>
          )}
          {autos.resultado && autos.status === 'pronto' && (
            <Parecer
              key={autos.id}
              autos={autos}
              resultado={autos.resultado}
              podeAprovar={dados.podeAprovar}
              aoUsarRascunho={aoUsarRascunho}
              aoDecidir={carregar}
            />
          )}
        </div>
      )}
    </section>
  );
}

function Parecer({
  autos,
  resultado: r,
  podeAprovar,
  aoUsarRascunho,
  aoDecidir,
}: {
  autos: AutosDaTela;
  resultado: ResultadoAutos;
  podeAprovar: boolean;
  aoUsarRascunho?: (texto: string) => void;
  aoDecidir: () => Promise<void>;
}) {
  const [texto, setTexto] = useState(r.parecer);
  const [gravando, iniciar] = useTransition();
  const rec = RECOMENDACAO_TEXTO[r.recomendacao];
  const varios = autos.arquivos.length > 1;
  const { revisao } = autos;

  function decidir(decisao: 'aprovado' | 'reprovado') {
    iniciar(async () => {
      const res = await revisarParecer(autos.id, decisao, texto);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success('Parecer guardado');
      await aoDecidir();
    });
  }

  return (
    <>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('rounded-md px-2 py-0.5 text-xs font-semibold', rec.cls)}>
            {rec.rotulo}
          </span>
          <span className="text-xs text-neutral-500">
            Leitura da Rita · confiança {CONFIANCA[r.confianca]}
          </span>
        </div>
        <p className="mt-2 text-base text-neutral-900">{r.resumo}</p>
      </div>

      {r.avisos.length > 0 && (
        <ul className="space-y-2 rounded-lg bg-amber-50 p-4 text-amber-900">
          {r.avisos.map((a, i) => (
            <li key={i} className="flex gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {a}
            </li>
          ))}
        </ul>
      )}

      <dl className="grid grid-cols-[110px_1fr] gap-y-2">
        <dt className="text-neutral-500">Credor</dt>
        <dd className="text-neutral-900">{r.credor || 'não identificado'}</dd>
        <dt className="text-neutral-500">Quem deve</dt>
        <dd className="text-neutral-900">{r.devedor || 'não identificado'}</dd>
        {r.valor_do_credor > 0 && (
          <>
            <dt className="text-neutral-500">Valor</dt>
            <dd className="text-neutral-900 tabular-nums">
              {r.valor_do_credor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
              {r.valor_data && <span className="text-neutral-500"> · em {r.valor_data}</span>}
            </dd>
          </>
        )}
      </dl>

      <div>
        <h4 className="mb-2 font-semibold text-neutral-900">O que os autos mostram</h4>
        <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
          {r.pontos.map((p) => (
            <li key={p.tema}>
              <details className="group px-4 py-3" open={p.situacao === 'problema'}>
                <summary className="flex cursor-pointer items-baseline justify-between gap-3">
                  <span className="text-neutral-900">
                    {TEMAS.find((t) => t.key === p.tema)?.rotulo}
                  </span>
                  <span
                    className={cn('shrink-0 text-sm font-medium', SITUACAO_TEXTO[p.situacao].cls)}
                  >
                    {SITUACAO_TEXTO[p.situacao].rotulo}
                  </span>
                </summary>
                <p className="mt-2 text-neutral-800">{p.texto}</p>
                {p.provas.map((x, i) => (
                  <p key={i} className="mt-2 rounded-md bg-neutral-50 p-3 text-neutral-800">
                    <Quote className="mr-1 inline size-3 text-neutral-400" />
                    {x.trecho}
                    <span className="mt-1 block text-sm text-neutral-500">
                      {varios && `${autos.arquivos[x.arquivo - 1] ?? `arquivo ${x.arquivo}`}, `}
                      página {x.pagina} do PDF
                      {x.confere === false && (
                        <span className="text-amber-700">
                          {' '}
                          · trecho não encontrado nesta página
                        </span>
                      )}
                      {x.confere === null && (
                        <span className="text-neutral-700">
                          {' '}
                          · folha digitalizada, confira olhando
                        </span>
                      )}
                    </span>
                  </p>
                ))}
              </details>
            </li>
          ))}
        </ul>
      </div>

      {r.falta.length > 0 && (
        <div>
          <h4 className="mb-2 font-semibold text-neutral-900">O que falta</h4>
          <ul className="list-disc space-y-1.5 pl-5 text-neutral-800">
            {r.falta.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      )}

      {revisao ? (
        <div className="rounded-lg border border-neutral-200 p-4">
          <div className="text-sm text-neutral-500">
            <span
              className={cn(
                'font-medium',
                revisao.decisao === 'aprovado' ? 'text-green-700' : 'text-red-700',
              )}
            >
              {revisao.decisao === 'aprovado'
                ? 'Compra aprovada pelo jurídico'
                : 'Jurídico não aprovou'}
            </span>
            {revisao.por && ` · ${revisao.por}`} · {dia(revisao.quando)}
          </div>
          <p className="mt-2 whitespace-pre-wrap text-neutral-800">{revisao.texto}</p>
          {aoUsarRascunho && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => aoUsarRascunho(revisao.texto)}
            >
              Usar este parecer
            </Button>
          )}
        </div>
      ) : aoUsarRascunho ? (
        <details>
          <summary className="cursor-pointer font-medium text-neutral-900">
            Rascunho do parecer
          </summary>
          <p className="mt-2 rounded-lg bg-neutral-50 p-4 whitespace-pre-wrap text-neutral-800">
            {r.parecer}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => aoUsarRascunho(r.parecer)}
          >
            Usar este rascunho
          </Button>
        </details>
      ) : podeAprovar ? (
        <div className="space-y-2">
          <label htmlFor={`parecer-${autos.id}`} className="font-medium text-neutral-900">
            Rascunho do parecer
          </label>
          <textarea
            id={`parecer-${autos.id}`}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={14}
            disabled={gravando}
            className="w-full rounded-md border border-neutral-200 bg-white p-3 text-sm outline-none focus:border-neutral-900"
          />
          <p className="text-neutral-700">Depois de decidir, o texto não muda mais.</p>
          <div className="flex gap-3">
            <Button
              type="button"
              disabled={gravando || !texto.trim()}
              onClick={() => decidir('aprovado')}
              className="h-10 flex-1"
            >
              <Check className="size-4" />
              Aprovo
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={gravando || !texto.trim()}
              onClick={() => decidir('reprovado')}
              className="h-10 flex-1"
            >
              <X className="size-4" />
              Não aprovo
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-neutral-700">O parecer é dado dentro da operação.</p>
      )}
    </>
  );
}
