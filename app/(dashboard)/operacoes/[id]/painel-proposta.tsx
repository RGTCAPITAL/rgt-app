import Link from 'next/link';
import { FileText } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import type { PrecoSugerido, SituacaoProposta } from '@/lib/precificacao/desagio';
import { CampoPreco } from './precificacao/campo-preco';

/**
 * A proposta ao credor, no topo da operação, enquanto ela está em
 * Precificação ou Aceite.
 *
 * Pedido do Renato em 03/12/2026: "quando eu tô mudando a etapa aqui ele não
 * tá mudando nada na tela". O preço só podia ser definido numa página à parte
 * (a memória de cálculo), que ninguém achava. Aqui ele aparece onde o trabalho
 * da etapa acontece: o líquido, a faixa de oferta pra negociar e o preço.
 * A conta linha a linha continua na memória de cálculo, pra quem quer conferir.
 */
export function PainelProposta({
  operacaoId,
  etapa,
  liquido,
  competencia,
  erroConta,
  preco,
  podeEditar,
  verTeto,
  loa,
  desagio,
}: {
  operacaoId: string;
  etapa: 'precificacao' | 'aceite';
  liquido: number | null;
  /** Até quando a conta foi atualizada ('2026-10-01'). */
  competencia: string | null;
  erroConta: string | null;
  preco: {
    atual: number | null;
    justificativa: string | null;
    aceito: boolean | null;
    definidoEm: string | null;
    definidoPor: string | null;
  };
  podeEditar: boolean;
  verTeto: boolean;
  loa: number | null;
  desagio: { situacao: SituacaoProposta; sugestao: PrecoSugerido | null };
}) {
  const mesAno = competencia ? `${competencia.slice(5, 7)}/${competencia.slice(0, 4)}` : null;

  return (
    <Card className="border-emerald-200">
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-neutral-900">Proposta ao credor</h2>
            <p className="mt-0.5 text-xs text-neutral-500">
              {etapa === 'precificacao'
                ? 'Defina o preço dentro da faixa de oferta. Depois, mude a etapa para Aceite.'
                : 'Negocie dentro da faixa e registre a resposta do credor logo abaixo.'}
            </p>
          </div>
          <div className="text-right">
            <div className="text-[10px] font-medium tracking-wide text-neutral-500 uppercase">
              Líquido cedível{mesAno ? ` (${mesAno})` : ''}
            </div>
            <div className="text-2xl font-semibold text-neutral-900 tabular-nums">
              {liquido !== null
                ? liquido.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
                : '—'}
            </div>
            <Link
              href={`/operacoes/${operacaoId}/precificacao`}
              className="text-xs font-medium text-neutral-600 underline-offset-2 hover:underline"
            >
              Ver a conta linha a linha
            </Link>
          </div>
        </div>

        {erroConta && (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800 ring-1 ring-amber-200">
            {erroConta}
          </p>
        )}

        <CampoPreco
          operacaoId={operacaoId}
          precoAtual={preco.atual}
          justificativaAtual={preco.justificativa}
          liquido={liquido}
          precoAceito={preco.aceito}
          definidoEm={preco.definidoEm}
          definidoPor={preco.definidoPor}
          podeEditar={podeEditar}
          verTeto={verTeto}
          loa={loa}
          desagio={desagio}
        />

        <div className="flex items-center gap-2 rounded-md border border-dashed border-neutral-300 p-3 text-xs text-neutral-500">
          <FileText className="size-4 shrink-0" />
          <span>
            <strong className="text-neutral-700">Gerar proposta</strong> (resumo com os dados do
            processo, valores e preço, pronto pra mandar no WhatsApp) é o próximo passo e vai
            aparecer aqui.
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
