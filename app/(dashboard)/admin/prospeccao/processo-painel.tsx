'use client';

import { toast } from 'sonner';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Link2,
  Minus,
  Send,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { Button } from '@/components/ui/button';
import { ComoFunciona } from '@/components/ui/como-funciona';
import { infoRedFlag, ordenarFlagsParaExibir, temAlertaGrave } from '@/lib/djen/red-flags';
import { emQuePe } from '@/lib/prospeccao/em-que-pe';
import { proximoPasso } from '@/lib/prospeccao/fila';
import { faixaNota, notaProcesso } from '@/lib/prospeccao/nota';
import { caixaTitulo, devedorCurto } from '@/lib/prospeccao/devedor-curto';
import { cn } from '@/lib/utils';
import { NOTA_CLS } from './nota-cls';
import { ObservacaoCelula } from './observacao-celula';
import { SEM_QUEM_RECEBA } from './quem-recebe';
import { devedorEValor } from '@/lib/triagem/devedor-e-valor';
import { ESFERA_TEXTO, type TriagemDaTela } from '@/lib/triagem/schema';
import { AutosSecao } from '../../_autos/autos-secao';
import { ContatoSecao } from './contato-secao';
import { TriagemSecao } from './triagem-secao';
import { SITUACAO_TEXTO, type Situacao } from '@/lib/conferencia/tipos';
import type { LinhaBanco } from './client-table';

/** Verde e azul dá para comprar do credor; vermelho já foi; âmbar alguém tem que ler. */
export const VENDA_CLS: Record<Situacao, string> = {
  livre: 'bg-green-50 text-green-700',
  so_advogado: 'bg-sky-50 text-sky-700',
  credor_vendeu: 'bg-red-50 text-red-700',
  em_analise: 'bg-amber-50 text-amber-800',
  conferir: 'bg-amber-50 text-amber-800',
  sem_publicacao: 'bg-amber-50 text-amber-800',
  outro_tribunal: 'bg-amber-50 text-amber-800',
};

type Props = {
  row: LinhaBanco;
  /** Última leitura da IA por processo; null = não mostra a análise. */
  triagens: Record<string, TriagemDaTela> | null;
  /** A nota de 0 a 100 não aparece pra gestão. */
  mostraNota: boolean;
  /** Posição (1-based) na lista da tela e o total, pro "2 de 200". */
  posicao: number;
  total: number;
  anoAtual: number;
  situacao: { label: string; color: string } | undefined;
  /** "Foi pro CRM · Fulana": nome de quem recebeu. */
  responsavelNome: string | null;
  podeEditar: boolean;
  podeDistribuir: boolean;
  /** Nenhum estagiário ativo: o Distribuir fica desligado e diz o motivo. */
  semQuemReceba: boolean;
  /** Com um diálogo aberto por cima (descartar, CRM, distribuir), o Esc é
   *  dele: o painel não pode fechar junto. */
  travado: boolean;
  onFechar: () => void;
  onAnterior: () => void;
  onProxima: () => void;
  onDescartar: () => void;
  onMandarCRM: () => void;
  onDistribuir: () => void;
};

function fmtBRL(v: number): string {
  return v.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
  });
}

function dataCurta(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    timeZone: 'America/Maceio',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/**
 * Painel lateral do Banco (redesign 16/12/2026, maquete banco-3): abre ao
 * clicar na linha e mostra tudo que saiu da linha densa (advogado,
 * observação, por que a nota, o que o Diário disse) sem trocar de página.
 * Não-modal: a tabela continua clicável atrás, então dá pra ir de linha em
 * linha com o painel aberto (J/K ou clique).
 */
export function ProcessoPainel({
  row,
  triagens,
  mostraNota,
  posicao,
  total,
  anoAtual,
  situacao,
  responsavelNome,
  podeEditar,
  podeDistribuir,
  semQuemReceba,
  travado,
  onFechar,
  onAnterior,
  onProxima,
  onDescartar,
  onMandarCRM,
  onDistribuir,
}: Props) {
  const n = notaProcesso(row, anoAtual);
  const nota = row.nota ?? n.nota;
  const cedente = row.cedente_nome_provavel?.trim();
  // O mesmo devedor e valor que vão pro CRM: os da leitura, quando ela corrige.
  const lida = triagens?.[row.id]?.resultado;
  const certo = devedorEValor(row, lida);
  const devedor = devedorCurto(certo.devedor);
  const esfera = (lida && ESFERA_TEXTO[lida.esfera]) || row.esfera;
  const terminal = row.status === 'lead_criado' || row.status === 'descartado';
  const situacaoPe = emQuePe(row);
  const flags = ordenarFlagsParaExibir(row.red_flags);
  const passo = terminal ? null : proximoPasso(row);
  const doDiario = row.fonte_lote.startsWith('diario:');
  const dataLote = doDiario ? row.fonte_lote.slice(7).split('-').reverse().join('/') : null;
  const semNomePendente = !cedente && row.judit_status === 'pendente';
  // Só chega para admin e gestão (page.tsx); a segunda trava é aqui.
  const venda = podeDistribuir ? row.venda_situacao : null;
  const jaVendido = venda === 'credor_vendeu';

  function copiar(texto: string, aviso: string) {
    navigator.clipboard.writeText(texto).then(
      () => toast.success(aviso),
      () => toast.error('Não deu pra copiar.'),
    );
  }

  return (
    <DialogPrimitive.Root
      open
      modal={false}
      // Clicar em outra linha troca o processo; não fecha o painel.
      disablePointerDismissal
      onOpenChange={(aberto) => {
        if (!aberto && !travado) onFechar();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Popup
          className="data-open:animate-in data-open:slide-in-from-right-8 data-open:fade-in-0 fixed inset-y-0 right-0 z-40 flex w-full max-w-[560px] flex-col border-l border-neutral-200 bg-white shadow-2xl outline-none"
          // Os atalhos ficam no client-table (funcionam com o foco na tabela).
          initialFocus={false}
        >
          {/* Barra do topo: fechar, navegar e copiar link */}
          <div className="flex h-12 shrink-0 items-center gap-1 border-b border-neutral-200 px-3 text-sm">
            <DialogPrimitive.Close
              render={<Button variant="ghost" size="icon-sm" aria-label="Fechar (Esc)" />}
            >
              <X />
            </DialogPrimitive.Close>
            <span className="mx-1 h-5 w-px bg-neutral-200" />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Anterior (K)"
              onClick={onAnterior}
              disabled={posicao <= 1}
            >
              <ChevronUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Próximo (J)"
              onClick={onProxima}
              disabled={posicao >= total}
            >
              <ChevronDown />
            </Button>
            <span className="ml-1 text-neutral-600 tabular-nums">
              {posicao} de {total}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto text-neutral-700"
              onClick={() => copiar(window.location.href, 'Link copiado.')}
            >
              <Link2 className="size-3.5" />
              Copiar link
            </Button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {/* Cabeçalho: situação, nome, CNJ, tribunal e vara */}
            <section className="px-6 pt-5 pb-5">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {situacao && (
                  <span
                    className={cn('rounded-md px-2 py-0.5 text-xs font-medium', situacao.color)}
                  >
                    {situacao.label}
                    {responsavelNome && ` · ${responsavelNome}`}
                  </span>
                )}
                <span className="text-neutral-600">
                  Chegou em {dataCurta(row.created_at)} ·{' '}
                  {doDiario ? `Diário de ${dataLote}` : 'planilha'}
                </span>
              </div>
              <DialogPrimitive.Title className="mt-3 text-xl font-semibold text-neutral-900">
                {cedente ? (
                  caixaTitulo(cedente)
                ) : (
                  <span className="flex items-center gap-1.5 text-amber-700 italic">
                    <AlertTriangle className="size-4" />
                    Credor não identificado
                  </span>
                )}
              </DialogPrimitive.Title>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-neutral-600">
                <span className="flex items-center gap-1 font-mono text-sm text-neutral-800">
                  {row.numero_processo}
                  <button
                    type="button"
                    aria-label="Copiar número do processo"
                    onClick={() => copiar(row.numero_processo, 'Número copiado.')}
                    className="rounded p-0.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800"
                  >
                    <Copy className="size-3.5" />
                  </button>
                </span>
                <span>
                  {row.tribunal}
                  {row.vara_origem && ` · ${row.vara_origem}`}
                </span>
              </div>

              {venda && (
                <p className={cn('mt-4 rounded-lg px-3 py-2.5 text-sm', VENDA_CLS[venda])}>
                  {/* Sem frase própria, vale o nome da situação. */}
                  {row.venda_resumo || `${SITUACAO_TEXTO[venda].rotulo}.`}
                  {row.venda_conferida_em &&
                    ` Conferido no Diário em ${dataCurta(row.venda_conferida_em)}.`}
                </p>
              )}

              {/* Os 3 números */}
              <div className="mt-5 grid grid-cols-3 divide-x divide-neutral-200 rounded-xl border border-neutral-200">
                <div className="p-4">
                  <div className="text-xs text-neutral-500">
                    {certo.valorDoTexto ? 'Valor do credor' : 'Valor de face'}
                  </div>
                  <div className="mt-1 text-base font-semibold text-neutral-900 tabular-nums">
                    {certo.valor !== null ? fmtBRL(certo.valor) : 'sem valor ainda'}
                  </div>
                  {certo.valorDoTexto && (
                    <div className="mt-0.5 text-xs text-neutral-500">citado no processo</div>
                  )}
                  {row.qtd_rps > 1 && (
                    <div className="mt-0.5 text-xs text-neutral-500">{row.qtd_rps} RPs somados</div>
                  )}
                </div>
                <div className="p-4">
                  <div className="text-xs text-neutral-500">Paga em</div>
                  <div className="mt-1 text-base font-semibold text-neutral-900">
                    {row.vencimento_ano ? `LOA ${row.vencimento_ano}` : '—'}
                  </div>
                  {/* Ordem na fila do tribunal ainda não é guardada no banco. */}
                  {!row.vencimento_ano && (
                    <div className="mt-0.5 text-xs text-neutral-500">ainda não sabemos</div>
                  )}
                </div>
                <div className="p-4">
                  <div className="text-xs text-neutral-500">Devedor</div>
                  <div
                    className="mt-1 truncate text-base font-semibold text-neutral-900"
                    title={certo.devedor ?? undefined}
                  >
                    {devedor || '—'}
                  </div>
                  {(esfera || row.natureza_credito) && (
                    <div className="mt-0.5 text-xs text-neutral-500">
                      {[esfera, row.natureza_credito].filter(Boolean).join(' · ')}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {triagens && (
              <TriagemSecao
                key={row.id}
                prospeccaoId={row.id}
                triagem={triagens[row.id]}
                podeAnalisar={podeDistribuir}
              />
            )}

            {triagens && (
              <AutosSecao
                key={`a-${row.id}`}
                numero={row.numero_processo}
                className="border-t border-neutral-200 px-6 py-5"
              />
            )}

            {triagens && <ContatoSecao key={`c-${row.id}`} prospeccaoId={row.id} />}

            {/* Por que a nota */}
            {mostraNota && (
              <section className="border-t border-neutral-200 px-6 py-5">
                <div className="flex items-start gap-3">
                  <span
                    className={cn(
                      'inline-flex h-10 min-w-11 items-center justify-center rounded-lg px-2 text-lg font-bold tabular-nums',
                      NOTA_CLS[faixaNota(nota, n.bloqueado)],
                    )}
                  >
                    {n.bloqueado ? <AlertTriangle className="size-5" /> : nota}
                  </span>
                  <div>
                    <div className="font-semibold text-neutral-900">
                      {n.bloqueado ? 'Por que fica no fim da lista' : `Por que nota ${nota}`}
                    </div>
                    <ComoFunciona titulo="Como a nota é feita" className="mt-1">
                      A nota conta só com o que já está no banco, antes da leitura da IA. Os pesos
                      de cada sinal ficam em Regras.
                    </ComoFunciona>
                  </div>
                </div>
                {n.sinais.length === 0 ? (
                  <p className="mt-3 text-sm text-neutral-700">
                    Nenhum sinal bom ainda: sem nome, ofício ou devedor.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2 text-sm">
                    {n.sinais.map((s) => (
                      <li key={s.texto} className="flex items-center gap-2">
                        {s.pontos > 0 ? (
                          <Check className="size-4 shrink-0 text-green-600" />
                        ) : s.pontos < 0 ? (
                          <XCircle className="size-4 shrink-0 text-red-600" />
                        ) : (
                          <Minus className="size-4 shrink-0 text-neutral-400" />
                        )}
                        <span className={s.pontos === 0 ? 'text-neutral-700' : 'text-neutral-900'}>
                          {s.texto}
                        </span>
                        <span className="ml-auto text-neutral-500 tabular-nums">
                          {s.pontos > 0 ? `+${s.pontos}` : s.pontos < 0 ? `−${-s.pontos}` : '0'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {/* Pessoas */}
            <section className="border-t border-neutral-200 px-6 py-5 text-sm">
              {/* Contato (telefone do credor) entra aqui na próxima etapa. */}
              {passo && (
                <p
                  className={cn(
                    'mb-4 rounded-lg px-3 py-2.5 text-sm',
                    temAlertaGrave(row.red_flags) || /^esp[óo]lio/i.test(passo)
                      ? 'bg-amber-50 text-amber-900'
                      : 'bg-neutral-50 text-neutral-700',
                  )}
                >
                  {passo}
                </p>
              )}
              <dl className="grid grid-cols-[110px_1fr] gap-y-3">
                <dt className="text-neutral-500">Advogado</dt>
                <dd className="text-neutral-900">
                  {row.advogado_nome ? (
                    <>
                      {caixaTitulo(row.advogado_nome)}
                      {row.advogado_oab && (
                        <span className="text-neutral-500"> · OAB {row.advogado_oab}</span>
                      )}
                    </>
                  ) : (
                    <span className="text-neutral-500">não identificado</span>
                  )}
                </dd>
                <dt className="text-neutral-500">Partes</dt>
                <dd className="text-neutral-900">
                  {cedente ? caixaTitulo(cedente) : 'Credor não identificado'}
                  <span className="mx-1 text-neutral-400">×</span>
                  {devedor || 'devedor não identificado'}
                </dd>
                {row.tipo_requisicao && (
                  <>
                    <dt className="text-neutral-500">Tipo</dt>
                    <dd className="text-neutral-900">{row.tipo_requisicao}</dd>
                  </>
                )}
              </dl>
            </section>

            {/* O que saiu no Diário: o que a linha já tem (os alertas lidos
                nas publicações). O texto das publicações não vem pra tela. */}
            <section className="border-t border-neutral-200 px-6 py-5 text-sm">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-semibold text-neutral-900">O que saiu no Diário</h3>
                {dataLote && <span className="text-xs text-neutral-500">lido em {dataLote}</span>}
              </div>
              <p className="font-medium text-neutral-900">{situacaoPe.frase}</p>
              {flags.length > 0 ? (
                <ul className="mt-2 space-y-2 border-l border-neutral-200 pl-4">
                  {flags.map((f) => {
                    const info = infoRedFlag(f);
                    return (
                      <li key={f} className="relative">
                        <span
                          className={cn(
                            'absolute top-1.5 -left-[21px] size-2.5 rounded-full ring-2 ring-white',
                            info.cor === 'vermelho'
                              ? 'bg-red-600'
                              : info.cor === 'amarelo'
                                ? 'bg-amber-500'
                                : 'bg-neutral-300',
                          )}
                        />
                        <span className="text-neutral-700">{info.descricaoHumana}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-1 text-neutral-700">Nenhum alerta nas publicações lidas.</p>
              )}
            </section>

            <section className="border-t border-neutral-200 px-6 py-5">
              <h3 className="mb-3 text-sm font-semibold text-neutral-900">Observações</h3>
              {/* key: o painel troca de processo sem desmontar; a observação
                  guarda o texto em estado e precisa recomeçar. */}
              <ObservacaoCelula
                key={row.id}
                id={row.id}
                texto={row.observacao}
                podeEditar={podeEditar}
              />
            </section>
          </div>

          {/* Rodapé de ações */}
          {podeEditar && !terminal && (
            <div className="shrink-0 border-t border-neutral-200 px-4 py-3">
              {/* Por que um botão está apagado: à vista, não só no "passar o mouse". */}
              {(semNomePendente || (podeDistribuir && !cedente)) && (
                <p className="mb-3 flex items-center gap-1.5 text-sm text-amber-800">
                  <AlertTriangle className="size-4 shrink-0" />
                  {semNomePendente
                    ? 'Sem nome do credor: enriqueça pelo Diário antes.'
                    : 'Sem nome do credor não dá para distribuir.'}
                </p>
              )}
              {jaVendido && (
                <p className="mb-3 flex items-center gap-1.5 text-sm text-amber-800">
                  <AlertTriangle className="size-4 shrink-0" />O credor já vendeu: não dá para
                  distribuir nem mandar para o CRM.
                </p>
              )}
              {podeDistribuir && semQuemReceba && (
                <p className="mb-3 flex items-center gap-1.5 text-sm text-amber-800">
                  <AlertTriangle className="size-4 shrink-0" />
                  {SEM_QUEM_RECEBA}
                </p>
              )}
              <div className="flex items-center gap-2">
                <Button variant="destructive" onClick={onDescartar}>
                  <XCircle className="size-4" />
                  Descartar
                </Button>
                <Button
                  variant="outline"
                  className="ml-auto"
                  onClick={onMandarCRM}
                  disabled={semNomePendente || jaVendido}
                  title={
                    semNomePendente ? 'Enriqueça pelo DJEN primeiro pra ter o nome' : undefined
                  }
                >
                  <UserPlus className="size-4" />
                  Mandar pro CRM
                </Button>
                {podeDistribuir && (
                  <Button
                    onClick={onDistribuir}
                    disabled={!cedente || jaVendido || semQuemReceba}
                    title={!cedente ? 'Sem nome do credor não dá pra distribuir' : undefined}
                  >
                    <Send className="size-4" />
                    Distribuir
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
