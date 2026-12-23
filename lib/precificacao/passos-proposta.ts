/**
 * O caminho da proposta ao credor, em 3 passos (achados 10 e 11 do teste de
 * 22/12/2026):
 *
 *   1. Defina o preço  →  2. Gere e mande a proposta  →  3. Marque “Enviei”
 *
 * e a cor do preço salvo: verde quando está dentro da faixa de oferta (ou foi
 * aceito), vermelho quando está fora (ou foi recusado), neutro no resto.
 */

export type Faixa = { precoMin: number; precoMax: number };

/** Meio centavo: a faixa e o preço digitado são arredondados no centavo. */
const TOLERANCIA = 0.005;

/**
 * O valor está dentro da faixa de oferta? `null` quando não dá para julgar
 * (sem valor ou sem faixa cadastrada).
 */
export function dentroDaFaixa(valor: number | null, faixa: Faixa | null): boolean | null {
  if (valor === null || faixa === null) return null;
  return valor >= faixa.precoMin - TOLERANCIA && valor <= faixa.precoMax + TOLERANCIA;
}

export type CorDoPreco = 'verde' | 'vermelho' | 'neutro';

/**
 * A resposta do credor vence a faixa: recusado é vermelho mesmo dentro dela,
 * aceito é verde mesmo fora (o preço fora da faixa já foi justificado ao salvar).
 */
export function corDoPreco({
  preco,
  faixa,
  aceito,
}: {
  preco: number | null;
  faixa: Faixa | null;
  aceito: boolean | null;
}): CorDoPreco {
  if (aceito === false) return 'vermelho';
  if (aceito === true) return 'verde';
  const dentro = dentroDaFaixa(preco, faixa);
  if (dentro === null) return 'neutro';
  return dentro ? 'verde' : 'vermelho';
}

/**
 * O credor recusou e o preço salvo é outro: é uma proposta nova, e a resposta
 * dele volta a ficar em aberto. Antes a operação travava na recusa (achado 22
 * do teste de 23/12). Salvar o mesmo valor (só o motivo mudou) não reabre.
 */
export function reabreResposta({
  aceito,
  antes,
  novo,
}: {
  aceito: boolean | null;
  antes: number | null;
  novo: number | null;
}): boolean {
  if (aceito !== false || novo === null) return false;
  return antes === null || Math.abs(novo - antes) > TOLERANCIA;
}

export type PassoProposta = 1 | 2 | 3;

/** Sem preço: passo 1. Com preço e sem proposta gerada: 2. Gerada: 3. */
export function passoDaProposta({
  temPreco,
  gerou,
}: {
  temPreco: boolean;
  gerou: boolean;
}): PassoProposta {
  if (!temPreco) return 1;
  return gerou ? 3 : 2;
}

/**
 * O navegador guarda o preço para o qual a proposta foi gerada (copiada ou
 * aberta no WhatsApp). Se o preço mudou depois, a proposta antiga não vale:
 * volta para o passo 2.
 */
export function gerouParaEstePreco(salvo: string | null, preco: number | null): boolean {
  if (salvo === null || preco === null) return false;
  const numero = Number(salvo);
  if (salvo.trim() === '' || !Number.isFinite(numero)) return false;
  return Math.abs(numero - preco) < TOLERANCIA;
}
