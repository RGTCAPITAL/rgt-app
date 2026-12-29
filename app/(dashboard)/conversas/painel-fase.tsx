import { labelOrigem } from '@/lib/leads';
import { caixaTitulo, devedorCurto } from '@/lib/prospeccao/devedor-curto';
import { CAMPOS_OBRIGATORIOS } from '@/lib/whatsapp/robo/schema';
import { AtribuirDono } from './atribuir-dono';
import { ChecklistDaFase, RodapeDaFase, type PropsFase } from './checklist-fase';
import { CopiarNumero } from './copiar-numero';
import { Linha, SecaoDados, SecaoRetorno, fmtBRL } from './pecas-painel';
import type { ConversaLinha, CredorContexto } from './tipos';

/**
 * A coluna da direita da equipe, em três andares (Mateo, 29/12/2026): o resumo
 * do negócio em cima, as fases no meio (só elas rolam) e os botões embaixo.
 */

function Valor({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-neutral-600">{rotulo}</dt>
      <dd className="text-base font-semibold whitespace-nowrap text-neutral-900 tabular-nums">
        {children}
      </dd>
    </div>
  );
}

/** Processo, devedor e valores. Já é operação: vale o que está nela, não no CRM. */
export function ResumoNegocio({ credor }: { credor: CredorContexto }) {
  const op = credor.operacao;
  const numero = op?.numero_processo ?? credor.numero_processo;
  const devedor = devedorCurto(op?.ente_devedor?.nome ?? credor.ente_devedor);
  // "TJAL - Tribunal de Justiça de Alagoas" → "TJAL": cabe na linha do devedor.
  const tribunal = (op?.tribunal ?? credor.processo?.tribunal)?.split(' - ')[0] ?? null;
  const valor = op?.valor_total ?? credor.valor_processo;
  const proposta = op?.preco_proposto ?? credor.valor_proposta_indicativa;
  return (
    <div className="shrink-0 border-b border-neutral-200 px-4 py-3 text-sm">
      {valor === null && proposta === null && !numero && !devedor ? (
        <p className="text-neutral-600">Sem processo ligado</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-4">
            {valor !== null && <Valor rotulo="Valor do processo">{fmtBRL(Number(valor))}</Valor>}
            {proposta !== null ? (
              <Valor rotulo="Proposta">{fmtBRL(Number(proposta))}</Valor>
            ) : (
              tribunal && <Valor rotulo="Tribunal">{tribunal}</Valor>
            )}
          </dl>
          <dl className="mt-1 grid grid-cols-[4.25rem_minmax(0,1fr)] items-center">
            {numero && (
              <>
                <dt className="text-neutral-600">Processo</dt>
                <dd>
                  <CopiarNumero numero={numero} />
                </dd>
              </>
            )}
            {devedor && (
              <>
                <dt className="self-start text-neutral-600">Devedor</dt>
                <dd className="text-neutral-900">
                  {devedor}
                  {proposta !== null && tribunal && `, ${tribunal}`}
                </dd>
              </>
            )}
          </dl>
        </>
      )}
    </div>
  );
}

export function PainelFase({
  c,
  credor,
  donos,
  hoje,
  ...fase
}: PropsFase & {
  c: ConversaLinha;
  credor: CredorContexto;
  donos: { id: string; nome: string | null }[] | null;
  /** aaaa-mm-dd. */
  hoje: string;
}) {
  const lead = c.lead!;
  const { processo } = credor;
  const qualificando = fase.checklist.situacao === 'andando' && !credor.operacao;
  return (
    <aside
      data-fases
      className="hidden min-h-0 flex-col border-l border-neutral-200 text-sm xl:flex"
    >
      <ResumoNegocio credor={credor} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="border-b border-neutral-100 px-4 py-3">
          <ChecklistDaFase {...fase} />
        </div>
        <SecaoRetorno lead={lead} retornos={credor.retornos} hoje={hoje} demo={fase.demo} />
        {c.dados_coletados && (
          <SecaoDados
            titulo="O que o credor contou"
            dados={c.dados_coletados}
            menos={qualificando ? CAMPOS_OBRIGATORIOS : undefined}
          />
        )}
        <dl className="space-y-2.5 p-5">
          <Linha rotulo="Origem">{labelOrigem(credor.origem)}</Linha>
          {processo?.natureza_credito && (
            <Linha rotulo="Natureza">{caixaTitulo(processo.natureza_credito)}</Linha>
          )}
          {processo?.vencimento_ano && (
            <Linha rotulo="LOA">
              <span className="tabular-nums">{processo.vencimento_ano}</span>
            </Linha>
          )}
          {donos && (
            <div>
              <dt className="sr-only">Dono</dt>
              <dd>
                <AtribuirDono
                  leadId={lead.id}
                  donoId={lead.dono_id}
                  donos={donos}
                  desligado={fase.demo}
                />
              </dd>
            </div>
          )}
        </dl>
      </div>
      <RodapeDaFase {...fase} />
    </aside>
  );
}
