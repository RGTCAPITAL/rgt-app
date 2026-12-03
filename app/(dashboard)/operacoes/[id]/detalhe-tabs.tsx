'use client';

import { labelEtapa } from '@/lib/workflow';
import { fmtDataBR } from '@/lib/formatters';
import { TabComentarios, type Comentario } from './tab-comentarios';
import { TabDocumentos, type Documento } from './tab-documentos';
import { TabTarefas, type Tarefa, type UsuarioOpt } from './tab-tarefas';
import type { ContextoCedente } from '@/lib/documentos-checklist';
import type { RedFlag } from '@/lib/judit/types';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { Info } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

function fmtRelativoBR(iso: string): string {
  const d = new Date(iso).getTime();
  const diff = Date.now() - d;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'agora mesmo';
  if (mins < 60) return `há ${mins} min`;
  const horas = Math.floor(mins / 60);
  if (horas < 24) return `há cerca de ${horas} hora${horas > 1 ? 's' : ''}`;
  const dias = Math.floor(horas / 24);
  if (dias < 30) return `há ${dias} dia${dias > 1 ? 's' : ''}`;
  return new Date(iso).toLocaleDateString('pt-BR');
}

type EtapaHistorico = {
  id: string;
  etapa: string;
  entrou_em: string;
  saiu_em: string | null;
  observacao: string | null;
  autorizado_por: { nome: string | null } | null;
};

type OperacaoDetalhes = {
  valor_total: number;
  valor_principal: number | null;
  valor_juros: number | null;
  valor_selic: number | null;
  preco_proposto: number | null;
  preco_aceito: boolean | null;
  retencao_honorarios_pct: number;
  percentual_aquisicao: number;
  pss_ativo: boolean;
  pss_pct: number | null;
  rra_ativo: boolean;
  rra_meses: number | null;
  data_base: string;
  data_autuacao: string | null;
  data_expedicao_oficio: string | null;
  loa: number | null;
  observacoes: string | null;
};

/**
 * Resumo da conta (calcularOperacao) pra aba Detalhes. Os números vêm prontos
 * do servidor: são os mesmos da tela de Precificação.
 */
export type ValorAtualizado = {
  /** Competência até a qual a conta foi atualizada ('2026-10-01'). */
  competencia: string | null;
  principal: number | null;
  total: number | null;
  honorarios: number | null;
  ir: number | null;
  pss: number | null;
  liquido: number | null;
  aviso: string | null;
  /** 'PSS', 'AL Previdência'… */
  rotuloPrevidencia: string;
  /** Por que não há conta (falta dado, falta índice). */
  erro: string | null;
};

type Props = {
  operacaoId: string;
  tipoAtivo: string;
  ctxCedente?: ContextoCedente;
  operacao: OperacaoDetalhes;
  historico: EtapaHistorico[];
  valorAtualizado: ValorAtualizado;
  comentarios: Comentario[];
  documentos: Documento[];
  tarefas: Tarefa[];
  usuariosOpt: UsuarioOpt[];
  usuarioAtualId: string;
  isAdmin: boolean;
  juditProps: {
    numeroProcesso: string;
    atualizadoEm: string | null;
    redFlags: RedFlag[];
    juditConfigurada: boolean;
  };
};

const TABS = [
  { key: 'detalhes', label: 'Detalhes' },
  { key: 'documentos', label: 'Documentos' },
  { key: 'tarefas', label: 'Tarefas' },
  { key: 'comentarios', label: 'Comentários' },
  { key: 'historico', label: 'Histórico' },
] as const;

function fmtBRL(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function fmtPct(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
}

function fmtData(iso: string | null): string {
  return fmtDataBR(iso);
}

function fmtDataHora(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR');
}

function diffDuracao(inicio: string, fim: string | null): string {
  const start = new Date(inicio).getTime();
  const end = fim ? new Date(fim).getTime() : Date.now();
  const dias = Math.floor((end - start) / (1000 * 60 * 60 * 24));
  if (dias === 0) return 'menos de 1 dia';
  if (dias === 1) return '1 dia';
  return `${dias} dias`;
}

export function DetalheTabs({
  operacaoId,
  tipoAtivo,
  ctxCedente,
  operacao,
  historico,
  comentarios,
  documentos,
  tarefas,
  usuariosOpt,
  usuarioAtualId,
  isAdmin,
  juditProps,
  valorAtualizado,
}: Props) {
  return (
    <Card className="p-0">
      <Tabs defaultValue="detalhes" className="gap-0">
        {/* Cinco abas não cabem num celular: rolam de lado em vez de cortar
            a última. O pb segura o sublinhado da aba ativa, que fica 5px
            abaixo da lista e seria cortado pela rolagem. */}
        <div className="[scrollbar-width:none] overflow-x-auto border-b border-neutral-200 pb-[5px] [&::-webkit-scrollbar]:hidden">
          <TabsList variant="line" className="min-w-full justify-start px-4 pt-2">
            {TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="flex-none">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="detalhes" className="p-4 sm:p-6">
          <TabDetalhes op={operacao} operacaoId={operacaoId} atualizado={valorAtualizado} />
        </TabsContent>
        <TabsContent value="documentos" className="p-4 sm:p-6">
          <TabDocumentos
            operacaoId={operacaoId}
            tipoAtivo={tipoAtivo}
            ctxCedente={ctxCedente}
            usuarioAtualId={usuarioAtualId}
            isAdmin={isAdmin}
            documentos={documentos}
            juditProps={juditProps}
          />
        </TabsContent>
        <TabsContent value="tarefas" className="p-4 sm:p-6">
          <TabTarefas
            operacaoId={operacaoId}
            tarefas={tarefas}
            usuarios={usuariosOpt}
            meuId={usuarioAtualId}
          />
        </TabsContent>
        <TabsContent value="comentarios" className="p-4 sm:p-6">
          <TabComentarios
            operacaoId={operacaoId}
            usuarioAtualId={usuarioAtualId}
            isAdmin={isAdmin}
            comentarios={comentarios}
          />
        </TabsContent>
        <TabsContent value="historico" className="p-4 sm:p-6">
          <TabHistorico historico={historico} />
        </TabsContent>
      </Tabs>
    </Card>
  );
}

function TabDetalhes({
  op,
  operacaoId,
  atualizado: a,
}: {
  op: OperacaoDetalhes;
  operacaoId: string;
  atualizado: ValorAtualizado;
}) {
  // Mesmo desenho da Lajedo (pedido do Mateo em 03/12/2026): o que o ofício
  // disse na data-base em cartões neutros, e o valor de hoje em cartões
  // coloridos — verde o que o crédito vale, vermelho o que sai, azul o líquido.
  const mesAno = a.competencia ? `${a.competencia.slice(5, 7)}/${a.competencia.slice(0, 4)}` : null;
  const temConta = !a.erro && a.total !== null;
  const totalBase = op.valor_total;
  // O motor corrige o crédito inteiro mês a mês; cada componente cresce na
  // mesma proporção, então a divisão de hoje é a da data-base vezes o fator.
  const fator = temConta && totalBase > 0 ? a.total! / totalBase : null;
  const hoje = (v: number | null) => (fator !== null && v !== null ? v * fator : null);
  const pctBase = (v: number | null) =>
    totalBase > 0 && v !== null ? `${((v / totalBase) * 100).toFixed(2)}% do total` : undefined;
  const pctHoje = (v: number | null) =>
    temConta && a.total! > 0 && v !== null
      ? `${((v / a.total!) * 100).toFixed(2)}% do total`
      : undefined;

  return (
    <div className="space-y-8">
      <section>
        <h3 className="mb-3 text-base font-semibold text-neutral-900">
          Na data-base ({fmtData(op.data_base)})
        </h3>
        <div className="grid grid-cols-1 gap-3 min-[440px]:grid-cols-2 xl:grid-cols-4">
          <Tile
            label="Valor principal"
            value={fmtBRL(op.valor_principal)}
            sub={pctBase(op.valor_principal)}
          />
          <Tile
            label="Valor dos juros"
            value={fmtBRL(op.valor_juros)}
            sub={pctBase(op.valor_juros)}
          />
          <Tile
            label="Valor da Selic"
            value={fmtBRL(op.valor_selic ?? 0)}
            sub={pctBase(op.valor_selic ?? 0)}
          />
          <Tile
            label="Valor total do crédito"
            value={fmtBRL(totalBase)}
            sub="100% do crédito"
            cor="azul"
          />
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 min-[440px]:grid-cols-2 xl:grid-cols-4">
          <Tile
            label="Meses RRA"
            canto={`IR: ${op.rra_ativo ? 'Sim' : 'Não'}`}
            value={op.rra_ativo ? (op.rra_meses ? String(op.rra_meses) : '0') : '—'}
            sub={
              op.rra_ativo ? (op.rra_meses ? 'meses > 0 aplica RRA' : 'IR fixo de 3%') : undefined
            }
          />
          <Tile label={a.rotuloPrevidencia} value={op.pss_ativo ? fmtPct(op.pss_pct) : '0%'} />
          <Tile label="Honorários contratuais" value={fmtPct(op.retencao_honorarios_pct)} />
          <Tile label="Percentual de aquisição" value={fmtPct(op.percentual_aquisicao)} />
        </div>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-base font-semibold text-neutral-900">
            Valor atualizado{mesAno ? ` (${mesAno})` : ''}
          </h3>
          <Link
            href={`/operacoes/${operacaoId}/precificacao`}
            className="text-sm font-medium text-emerald-700 underline-offset-2 hover:underline"
          >
            Ver conta linha a linha
          </Link>
        </div>
        {!temConta ? (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            {a.erro ?? 'Não foi possível atualizar o valor.'}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 min-[440px]:grid-cols-2 xl:grid-cols-4">
              <Tile
                label="Valor principal"
                value={fmtBRL(hoje(op.valor_principal))}
                sub={pctHoje(hoje(op.valor_principal))}
                cor="verde"
              />
              <Tile
                label="Valor dos juros"
                value={fmtBRL(hoje(op.valor_juros))}
                sub={pctHoje(hoje(op.valor_juros))}
                cor="verde"
              />
              <Tile
                label="Valor da Selic"
                value={fmtBRL(hoje(op.valor_selic ?? 0))}
                sub={pctHoje(hoje(op.valor_selic ?? 0))}
                cor="verde"
              />
              <Tile
                label="Valor total do crédito"
                value={fmtBRL(a.total)}
                sub="100% do crédito"
                cor="verde"
              />
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 min-[440px]:grid-cols-2 xl:grid-cols-4">
              <Tile
                label="Valor de honorários"
                value={fmtBRL(a.honorarios)}
                sub={pctHoje(a.honorarios)}
                cor="vermelho"
              />
              <Tile
                label="Valor de RRA (IR)"
                value={fmtBRL(a.ir)}
                sub={pctHoje(a.ir)}
                cor="vermelho"
              />
              <Tile
                label={`Valor de ${a.rotuloPrevidencia}`}
                value={fmtBRL(a.pss)}
                sub={pctHoje(a.pss)}
                cor="vermelho"
              />
              <Tile
                label="Valor líquido cedível"
                value={fmtBRL(a.liquido)}
                sub={pctHoje(a.liquido)}
                cor="azul"
              />
            </div>
          </>
        )}
        {a.aviso && (
          <p className="mt-3 flex items-start gap-1.5 text-xs text-amber-700">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            <span>{a.aviso.charAt(0).toUpperCase() + a.aviso.slice(1)}.</span>
          </p>
        )}
      </section>

      <section>
        <h3 className="mb-3 text-base font-semibold text-neutral-900">Datas</h3>
        <dl className="grid grid-cols-1 gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          <Item label="Data-base do cálculo" value={fmtData(op.data_base)} />
          <Item label="Expedição do ofício" value={fmtData(op.data_expedicao_oficio)} />
          <Item label="Autuação do processo" value={fmtData(op.data_autuacao)} />
          <Item label="LOA" value={op.loa ? String(op.loa) : '—'} />
        </dl>
      </section>

      {op.observacoes && (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-neutral-900">Observações</h3>
          <p className="rounded-md bg-neutral-50 p-3 text-sm whitespace-pre-wrap text-neutral-700">
            {op.observacoes}
          </p>
        </section>
      )}
    </div>
  );
}

const COR_TILE = {
  neutro: { box: 'bg-neutral-50', valor: 'text-neutral-900' },
  // green/red/sky de propósito: emerald/blue/rose são neutralizados no
  // globals.css (paleta P&B). Ver a exceção de 2026-12-03 lá.
  azul: { box: 'bg-sky-50', valor: 'text-sky-700' },
  verde: { box: 'bg-green-50', valor: 'text-green-700' },
  vermelho: { box: 'bg-red-50', valor: 'text-red-700' },
} as const;

function Tile({
  label,
  value,
  sub,
  canto,
  cor = 'neutro',
}: {
  label: string;
  value: string;
  sub?: string;
  canto?: string;
  cor?: keyof typeof COR_TILE;
}) {
  const c = COR_TILE[cor];
  return (
    <div className={`rounded-xl px-4 py-4 ${c.box}`}>
      <div className="flex items-start justify-between gap-2 text-sm text-neutral-600">
        <span>{label}</span>
        {canto && <span className="text-xs font-medium text-neutral-700">{canto}</span>}
      </div>
      <div className={`mt-1 text-xl font-semibold tabular-nums ${c.valor}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-neutral-500">{sub}</div>}
    </div>
  );
}

function TabHistorico({ historico }: { historico: EtapaHistorico[] }) {
  if (historico.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-neutral-300 bg-neutral-50 p-8 text-center text-sm text-neutral-500">
        Nenhum evento registrado ainda.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {historico.map((h, i) => {
        const atual = h.saiu_em === null;
        const anterior = historico[i + 1];
        return (
          <div
            key={h.id}
            className="flex gap-3 rounded-lg border border-neutral-100 bg-white p-4 transition-colors hover:bg-neutral-50/60"
          >
            <span
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-full',
                atual ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700',
              )}
            >
              <Info className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500">
                <span className="font-medium text-neutral-900">
                  {h.autorizado_por?.nome ?? 'Sistema'}
                </span>
                <span>·</span>
                <span>{fmtRelativoBR(h.entrou_em)}</span>
                <span>·</span>
                <span>{fmtDataHora(h.entrou_em)}</span>
                {atual && (
                  <span className="ml-1 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-medium text-blue-700">
                    em andamento
                  </span>
                )}
              </div>
              <div className="mt-1 text-sm text-neutral-900">
                Status alterado para{' '}
                <strong className="font-semibold">{labelEtapa(h.etapa)}</strong>
              </div>
              <div className="mt-0.5 text-xs text-neutral-600">
                {anterior
                  ? `Status alterado de "${labelEtapa(anterior.etapa)}" para "${labelEtapa(h.etapa)}"`
                  : 'Operação criada com status ' + labelEtapa(h.etapa)}
                {!atual && ` · permaneceu ${diffDuracao(h.entrou_em, h.saiu_em)}`}
              </div>
              {h.observacao && (
                <p className="mt-2 rounded-md bg-neutral-50 p-2 text-xs whitespace-pre-wrap text-neutral-700">
                  {h.observacao}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-neutral-500">{label}</dt>
      <dd className="font-medium text-neutral-900">{value}</dd>
    </>
  );
}
