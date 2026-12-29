import { Card, CardContent } from '@/components/ui/card';
import type { PrecoSugerido, SituacaoProposta } from '@/lib/precificacao/desagio';
import { AcoesEtapa } from './acoes-etapa';
import { CampoPreco } from './precificacao/campo-preco';
import { GerarProposta } from './gerar-proposta';
import { PassosProposta } from './passos-proposta';

/**
 * A proposta ao credor, no topo da operação, enquanto ela está em
 * Precificação ou Aceite.
 *
 * Pedido do Renato em 03/12/2026: "quando eu tô mudando a etapa aqui ele não
 * tá mudando nada na tela". Aqui fica tudo o que a etapa pede, num cartão só:
 * a faixa de oferta, o preço, gerar a proposta e a resposta do credor.
 * O líquido aparece no cabeçalho da operação; a conta linha a linha, na
 * memória de cálculo.
 *
 * Na precificação, para quem toca a proposta, o cartão mostra o caminho em 3
 * passos numerados (achado 11 do teste de 22/12): negociar o preço, gerar a
 * proposta e confirmar que enviou, com o passo da vez em destaque.
 */
export function PainelProposta({
  operacaoId,
  etapa,
  liquido,
  erroConta,
  preco,
  podeEditar,
  verTeto,
  loa,
  desagio,
  proposta,
}: {
  operacaoId: string;
  etapa: 'precificacao' | 'aceite';
  liquido: number | null;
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
  proposta: { texto: string | null; telefone: string | null; motivoBloqueio: string | null };
}) {
  const status =
    preco.aceito === true
      ? { texto: 'Aceita pelo credor', cls: 'bg-green-50 text-green-700' }
      : preco.aceito === false
        ? { texto: 'Recusada pelo credor', cls: 'bg-red-50 text-red-700' }
        : etapa === 'aceite'
          ? { texto: 'Aguardando o credor', cls: 'bg-amber-50 text-amber-700' }
          : null;

  // Precificação para quem toca a proposta: os 3 passos (o "Gerar proposta"
  // sai do canto e vira o passo 2).
  const comPassos = etapa === 'precificacao' && podeEditar;
  // No Aceite o "Gerar proposta" do canto sai quando o credor aceita: depois
  // disso ele competiria com o próximo passo (o jurídico). Na recusa ele fica,
  // porque renegociar o preço pede uma proposta nova.
  const gerarNoCanto = !comPassos && preco.aceito !== true;

  const campoPreco = (
    <CampoPreco
      // Preço apagado ou refeito por outra pessoa: o campo recomeça com o de agora.
      key={`${preco.atual}:${preco.definidoEm}`}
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
      variante="painel"
      destaque={(comPassos && preco.atual === null) || preco.aceito === false}
    />
  );

  return (
    <Card>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-neutral-900">Proposta ao credor</h2>
            {status && (
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${status.cls}`}>
                {status.texto}
              </span>
            )}
          </div>
          {gerarNoCanto && (
            <GerarProposta
              texto={proposta.texto}
              telefone={proposta.telefone}
              motivoBloqueio={proposta.motivoBloqueio}
            />
          )}
        </div>

        {erroConta && (
          <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">{erroConta}</p>
        )}

        {comPassos ? (
          <PassosProposta
            operacaoId={operacaoId}
            precoAtual={preco.atual}
            podeResponder={podeEditar}
            proposta={proposta}
          >
            {campoPreco}
          </PassosProposta>
        ) : (
          <>
            {campoPreco}
            <AcoesEtapa
              operacaoId={operacaoId}
              etapaAtual={etapa}
              podeAvancar={false}
              precoAceito={preco.aceito}
              precoProposto={preco.atual}
              variante="resposta"
              podeResponder={podeEditar}
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}
