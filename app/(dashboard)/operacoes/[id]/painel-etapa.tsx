'use client';

import { useRef, useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowLeftRight,
  Check,
  CircleAlert,
  CircleCheck,
  FileUp,
  FolderOpen,
  Gavel,
  Send,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ComoFunciona } from '@/components/ui/como-funciona';
import { TEXTO } from '@/components/ui/tons';
import { Spinner } from '@/components/ui/spinner';
import type { Acao, AcaoDisponivel } from '@/lib/fluxo/passagens';
import type { BlocoResumo, Situacao } from '@/lib/fluxo/resumo-investimento';
import type { RespostaEstagiario } from '@/lib/fluxo/resposta-estagiario';
import { AutosSecao } from '../../_autos/autos-secao';
import { enviarDocumento } from './enviar-documento';
import { AgendaCartorio, type CartorioMarcado } from './agenda-cartorio';
import { CaixaRespostaEstagiario } from './caixa-resposta-estagiario';
import {
  decidirCompra,
  decidirJuridico,
  devolverAoEstagiario,
  devolverAoJuridico,
  enviarParaAnalise,
  enviarParaJuridico,
  enviarParaPagamento,
  finalizarOperacao,
} from './fluxo-actions';

/**
 * O que a etapa pede, no topo da operação (mesmo molde do painel da proposta).
 *
 * Cada pessoa vê só o que é dela agora: o advogado vê o parecer, o estagiário
 * vê o pedido devolvido, o Renato vê a decisão da compra. Quem não tem nada a
 * fazer vê com quem a operação está e o que se espera.
 */

export type Pessoa = { id: string; nome: string };
export type ParecerView = {
  id: string;
  tipo: 'juridico' | 'fiscal' | 'investimento';
  decisao: 'aprovado' | 'reprovado';
  texto: string;
  autor: string | null;
  created_at: string;
  documento: { id: string; nome: string } | null;
};

type Props = {
  operacaoId: string;
  numeroProcesso: string;
  etapa: string;
  comQuem: { nome: string; perfil: string; ehVoce: boolean };
  acoes: AcaoDisponivel[];
  advogados: Pessoa[];
  analistas: Pessoa[];
  juridicoAtualId: string | null;
  pareceres: ParecerView[];
  /** O último pedido do jurídico ao estagiário (quando a bola voltou). */
  pedidoAberto: string | null;
  /** A volta do estagiário ao advogado: pedido, resposta e arquivos (achado 17). */
  respostaEstagiario?: RespostaEstagiario | null;
  documentos: { cedenteCompleto: boolean; certidoesCompletas: boolean };
  /** Só na análise de investimento: o resumo pronto da operação. */
  resumo?: { blocos: BlocoResumo[]; texto: string } | null;
  /** Etapa Cartório: o que já foi marcado. */
  cartorio?: CartorioMarcado | null;
};

const TITULO: Record<string, string> = {
  aceite: 'Próximo passo: jurídico',
  due_diligence_juridica: 'Análise jurídica',
  due_diligence_fiscal: 'Análise fiscal',
  analise_investimento: 'Análise de investimento',
  cartorio: 'Cartório',
  pagamento: 'Pagamento',
  finalizada: 'Operação finalizada',
  cancelada: 'Operação encerrada',
};

const ESPERA: Record<string, string> = {
  due_diligence_juridica: 'está com o parecer jurídico.',
  due_diligence_fiscal: 'está juntando as certidões e o Serasa.',
  analise_investimento: 'vai decidir a compra.',
  cartorio: 'está marcando o cartório.',
  pagamento: 'está cuidando do pagamento ao cedente.',
};

export function PainelEtapa(p: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [texto, setTexto] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  // Começa em branco: vir com o primeiro da lista marcado mandou a operação para
  // o advogado errado no reteste de 21/12 (o botão fica travado até escolher).
  const [advogado, setAdvogado] = useState(p.juridicoAtualId ?? '');
  const [analista, setAnalista] = useState(
    p.analistas.find((a) => /renato/i.test(a.nome))?.id ?? p.analistas[0]?.id ?? '',
  );
  const [restricao, setRestricao] = useState(false);
  const inputArquivo = useRef<HTMLInputElement>(null);

  const tem = (a: Acao) => p.acoes.find((x) => x.acao === a);
  const nada = p.acoes.length === 0;

  function rodar(fn: () => Promise<{ ok: true } | { ok: false; error: string }>, ok: string) {
    startTransition(async () => {
      const r = await fn();
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(ok);
      setTexto('');
      setArquivo(null);
      router.refresh();
    });
  }

  /** Sobe o PDF (se houver) antes da decisão e devolve o id do documento. */
  async function subir(
    tipo: string,
  ): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
    if (!arquivo) return { ok: true, id: null };
    return enviarDocumento(arquivo, p.operacaoId, tipo);
  }

  function decidir(
    acao: (
      id: string,
      d: 'aprovado' | 'reprovado',
      t: string,
      doc: string | null,
    ) => ReturnType<typeof decidirJuridico>,
    tipoDoc: string,
    decisao: 'aprovado' | 'reprovado',
    ok: string,
  ) {
    if (!texto.trim()) {
      toast.error(decisao === 'aprovado' ? 'Escreva o parecer.' : 'Escreva o motivo.');
      return;
    }
    rodar(async () => {
      const up = await subir(tipoDoc);
      if (!up.ok) return up;
      return acao(p.operacaoId, decisao, texto, up.id);
    }, ok);
  }

  function anexar(tipo: string, file: File) {
    startTransition(async () => {
      const r = await enviarDocumento(file, p.operacaoId, tipo);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success('Arquivo anexado');
      router.refresh();
    });
  }

  const caixaTexto = (placeholder: string) => (
    <textarea
      value={texto}
      onChange={(e) => setTexto(e.target.value)}
      placeholder={placeholder}
      rows={texto.length > 600 ? 14 : 4}
      disabled={pending}
      className="w-full rounded-md border border-neutral-200 bg-white p-3 text-sm outline-none focus:border-neutral-900"
    />
  );

  const campoPdf = (rotulo: string) => (
    <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-700">
      <FileUp className="size-4" />
      {arquivo ? (
        <span className="font-medium text-neutral-900">{arquivo.name}</span>
      ) : (
        <span className="underline underline-offset-2">{rotulo}</span>
      )}
      <input
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        className="hidden"
        disabled={pending}
        onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
      />
    </label>
  );

  const selecao = (valor: string, set: (v: string) => void, opcoes: Pessoa[], label: string) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-neutral-700">{label}</span>
      <select
        value={valor}
        onChange={(e) => set(e.target.value)}
        disabled={pending}
        className="h-10 rounded-md border border-neutral-200 bg-white px-2 text-sm"
      >
        {valor === '' && (
          <option value="" disabled>
            Escolha…
          </option>
        )}
        {opcoes.map((o) => (
          <option key={o.id} value={o.id}>
            {o.nome}
          </option>
        ))}
      </select>
    </label>
  );

  const travado = (a: AcaoDisponivel | undefined) =>
    a?.trava ? (
      <p className="flex items-center gap-2 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
        <CircleAlert className="size-4 shrink-0" />
        {a.trava}
      </p>
    ) : null;

  const verDocs = (
    <Link
      href={`/operacoes/${p.operacaoId}/documentos`}
      className="inline-flex items-center gap-1.5 text-sm font-medium text-sky-700 underline-offset-2 hover:underline"
    >
      <FolderOpen className="size-4" />
      Ver documentos
    </Link>
  );

  let corpo: ReactNode = null;

  if (tem('enviar_juridico')) {
    corpo = (
      <div className="flex flex-wrap items-end gap-4">
        {/* No Aceite, a frase "O credor aceitou…" já está em cima do cartão. */}
        {p.etapa !== 'aceite' && (
          <p className="w-full text-sm text-neutral-800">Esta operação ainda não tem advogado.</p>
        )}
        <div className="min-w-60">{selecao(advogado, setAdvogado, p.advogados, 'Advogado')}</div>
        <Button
          disabled={pending || !advogado || !!tem('enviar_juridico')?.trava}
          onClick={() =>
            rodar(() => enviarParaJuridico(p.operacaoId, advogado), 'Enviado para o jurídico')
          }
          className="h-10 px-4 font-semibold"
        >
          {pending ? <Spinner /> : <Send className="size-4" />}
          Enviar para o jurídico
        </Button>
      </div>
    );
  } else if (tem('aprovar_juridico')) {
    corpo = (
      <div className="space-y-4">
        {p.respostaEstagiario && (
          <CaixaRespostaEstagiario r={p.respostaEstagiario} verDocs={verDocs} />
        )}
        <AutosSecao
          numero={p.numeroProcesso}
          className="rounded-lg border border-neutral-200 p-5"
          aoUsarRascunho={(t) => {
            const usar = () => {
              setTexto(t);
              toast.success('O texto está na caixa do parecer. Corrija e decida.');
            };
            if (!texto.trim() || texto === t) usar();
            else
              toast('A caixa do parecer já tem texto.', {
                action: { label: 'Trocar', onClick: usar },
              });
          }}
        />
        {caixaTexto('Parecer: o que foi analisado e a conclusão')}
        {campoPdf('Anexar o parecer assinado (PDF, opcional)')}
        <div className="flex flex-wrap gap-3">
          <Button
            disabled={pending}
            onClick={() =>
              decidir(decidirJuridico, 'parecer_juridico', 'aprovado', 'Parecer aprovado')
            }
            className="h-11 flex-1 font-semibold"
          >
            <Check className="size-4" />
            Aprovo
          </Button>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              decidir(decidirJuridico, 'parecer_juridico', 'reprovado', 'Operação encerrada')
            }
            className="h-11 flex-1 font-semibold"
          >
            <X className="size-4" />
            Não aprovo
          </Button>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() =>
              rodar(() => devolverAoEstagiario(p.operacaoId, texto), 'Devolvido ao estagiário')
            }
            className="h-11"
          >
            <ArrowLeftRight className="size-4" />
            Devolver ao estagiário
          </Button>
        </div>
        <ComoFunciona titulo="Como devolver ao estagiário">
          Escreva na caixa do parecer o que falta (ex.: &quot;falta a decisão da folha 183&quot;) e
          clique em <strong>Devolver ao estagiário</strong>.
        </ComoFunciona>
      </div>
    );
  } else if (tem('devolver_juridico')) {
    corpo = (
      <div className="space-y-4">
        {p.pedidoAberto && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <div className="text-xs font-semibold tracking-wide uppercase">Pedido do jurídico</div>
            <p className="mt-1 whitespace-pre-wrap">{p.pedidoAberto}</p>
          </div>
        )}
        {travado(tem('devolver_juridico'))}
        {caixaTexto('O que foi feito (ex.: anexei a decisão da folha 183)')}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {verDocs}
          <Button
            disabled={pending || !!tem('devolver_juridico')?.trava}
            onClick={() =>
              rodar(() => devolverAoJuridico(p.operacaoId, texto), 'Devolvido ao jurídico')
            }
            className="h-10 px-4 font-semibold"
          >
            {pending ? <Spinner /> : <ArrowLeftRight className="size-4" />}
            Devolver ao jurídico
          </Button>
        </div>
      </div>
    );
  } else if (tem('enviar_analise')) {
    const a = tem('enviar_analise');
    corpo = (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Item ok={p.documentos.cedenteCompleto} texto="Documentos do cedente" />
          <Item ok={p.documentos.certidoesCompletas} texto="Certidões e Serasa" />
        </div>
        {travado(a)}
        <div className="flex gap-2">
          {(
            [
              [false, 'Sem restrição'],
              [true, 'Com restrição'],
            ] as const
          ).map(([v, l]) => (
            <button
              key={l}
              type="button"
              onClick={() => setRestricao(v)}
              className={`rounded-lg border px-4 py-2 text-sm font-medium ${
                restricao === v
                  ? v
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : 'border-green-300 bg-green-50 text-green-700'
                  : 'border-neutral-200 text-neutral-700'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
        {caixaTexto(
          restricao
            ? 'Qual restrição (ex.: Serasa com dívida no banco X)'
            : 'Observação (opcional).',
        )}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-end gap-3">
            <div className="min-w-52">
              {selecao(analista, setAnalista, p.analistas, 'Quem decide a compra')}
            </div>
            <div className="pb-2">{verDocs}</div>
          </div>
          <Button
            disabled={pending || !!a?.trava || !analista}
            onClick={() =>
              rodar(
                () => enviarParaAnalise(p.operacaoId, restricao, texto, analista),
                'Enviado para análise',
              )
            }
            className="h-10 px-4 font-semibold"
          >
            {pending ? <Spinner /> : <Send className="size-4" />}
            Enviar para análise
          </Button>
        </div>
      </div>
    );
  } else if (tem('aprovar_compra')) {
    corpo = (
      <div className="space-y-4">
        {p.resumo && !texto.trim() && (
          <button
            type="button"
            onClick={() => setTexto(p.resumo!.texto)}
            className="text-sm font-medium text-sky-700 hover:underline"
          >
            Começar o parecer pelo resumo acima
          </button>
        )}
        {caixaTexto('Parecer de investimento: por que comprar (ou não).')}
        {campoPdf('Anexar o parecer de investimento (PDF, opcional)')}
        <div className="flex flex-wrap gap-3">
          <Button
            disabled={pending}
            onClick={() =>
              decidir(decidirCompra, 'parecer_investimento', 'aprovado', 'Compra aprovada')
            }
            className="h-11 flex-1 font-semibold"
          >
            <Check className="size-4" />
            Aprovar a compra
          </Button>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              decidir(decidirCompra, 'parecer_investimento', 'reprovado', 'Operação encerrada')
            }
            className="h-11 flex-1 font-semibold"
          >
            <X className="size-4" />
            Não aprovar
          </Button>
        </div>
      </div>
    );
  } else if (tem('enviar_pagamento') || tem('finalizar')) {
    const pagar = tem('finalizar');
    const a = pagar ?? tem('enviar_pagamento');
    const tipo = pagar ? 'comprovante_pagamento' : 'escritura_cessao';
    corpo = (
      <div className="space-y-4">
        {tem('agendar_cartorio') && (
          <AgendaCartorio operacaoId={p.operacaoId} atual={p.cartorio ?? null} />
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Item
            ok={!a?.trava}
            texto={pagar ? 'Comprovante do pagamento ao cedente' : 'Escritura de cessão assinada'}
          />
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => inputArquivo.current?.click()}
          >
            <FileUp className="size-4" />
            {a?.trava ? 'Anexar' : 'Anexar outro'}
          </Button>
          <input
            ref={inputArquivo}
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) anexar(tipo, f);
              e.target.value = '';
            }}
          />
        </div>
        <div className="flex justify-end">
          <Button
            disabled={pending || !!a?.trava}
            onClick={() =>
              rodar(
                () => (pagar ? finalizarOperacao(p.operacaoId) : enviarParaPagamento(p.operacaoId)),
                pagar ? 'Operação finalizada' : 'Enviado para pagamento',
              )
            }
            className="h-10 px-4 font-semibold"
          >
            {pending ? <Spinner /> : <Send className="size-4" />}
            {pagar ? 'Finalizar operação' : 'Enviar para pagamento'}
          </Button>
        </div>
      </div>
    );
  } else if (nada && ESPERA[p.etapa]) {
    corpo = (
      <p className="text-sm text-neutral-800">
        <strong className="text-neutral-900">{p.comQuem.ehVoce ? 'Você' : p.comQuem.nome}</strong>{' '}
        {ESPERA[p.etapa]}
      </p>
    );
  }

  return (
    <Card>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-neutral-900">
            <Gavel className={`size-5 ${TEXTO.operacoes}`} />
            {TITULO[p.etapa] ?? 'Etapa'}
          </h2>
        </div>

        {p.resumo && <ResumoInvestimento blocos={p.resumo.blocos} />}

        {corpo}

        {p.pareceres.length > 0 && (
          <div className="space-y-3 border-t border-neutral-100 pt-5">
            <div className="text-xs font-semibold tracking-wide text-neutral-500 uppercase">
              Pareceres
            </div>
            {p.pareceres.map((x) => (
              <div key={x.id} className="rounded-lg border border-neutral-200 p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      x.decisao === 'aprovado'
                        ? 'bg-green-50 text-green-700'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {ROTULO_PARECER[x.tipo][x.decisao]}
                  </span>
                  <span className="text-xs text-neutral-500">
                    {x.autor ?? '—'} ·{' '}
                    {new Date(x.created_at).toLocaleDateString('pt-BR', {
                      timeZone: 'America/Sao_Paulo',
                    })}
                  </span>
                  {x.documento && (
                    <span className="text-xs text-neutral-500">· PDF: {x.documento.nome}</span>
                  )}
                </div>
                <p className="mt-2 whitespace-pre-wrap text-neutral-800">{x.texto}</p>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const ROTULO_PARECER: Record<ParecerView['tipo'], Record<ParecerView['decisao'], string>> = {
  juridico: { aprovado: 'Jurídico aprovou', reprovado: 'Jurídico não aprovou' },
  fiscal: { aprovado: 'Fiscal sem restrição', reprovado: 'Fiscal com restrição' },
  investimento: { aprovado: 'Compra aprovada', reprovado: 'Compra não aprovada' },
};

function Item({ ok, texto }: { ok: boolean; texto: string }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      {ok ? (
        <CircleCheck className="size-4 text-green-600" />
      ) : (
        <CircleAlert className="size-4 text-amber-600" />
      )}
      <span className="text-neutral-900">{texto}</span>
      <span className={`text-xs ${ok ? 'text-green-700' : 'text-amber-700'}`}>
        {ok ? 'completo' : 'faltando'}
      </span>
    </div>
  );
}

const SITUACAO: Record<Situacao, { cls: string; rotulo: string }> = {
  ok: { cls: 'border-green-200 bg-green-50/60', rotulo: 'text-green-700' },
  atencao: { cls: 'border-amber-200 bg-amber-50/60', rotulo: 'text-amber-700' },
  falta: { cls: 'border-red-200 bg-red-50/60', rotulo: 'text-red-700' },
};
const ROTULO_SITUACAO: Record<Situacao, string> = {
  ok: 'em ordem',
  atencao: 'atenção',
  falta: 'falta',
};

/** Os quatro blocos do resumo pra análise de investimento. */
function ResumoInvestimento({ blocos }: { blocos: BlocoResumo[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {blocos.map((b) => (
        <div key={b.titulo} className={`rounded-lg border p-4 ${SITUACAO[b.situacao].cls}`}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-neutral-900">{b.titulo}</span>
            <span className={`text-xs font-medium ${SITUACAO[b.situacao].rotulo}`}>
              {ROTULO_SITUACAO[b.situacao]}
            </span>
          </div>
          <ul className="space-y-1.5 text-sm text-neutral-800">
            {b.linhas.map((l, i) => (
              <li key={i} className="whitespace-pre-wrap">
                {l}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
