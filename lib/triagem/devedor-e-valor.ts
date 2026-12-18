import { devedorCurto } from '@/lib/prospeccao/devedor-curto';
import type { DecisaoIA } from './schema';

export type Cadastro = { ente_devedor_nome: string | null; valor_face: number | null };
export type Lido = Pick<DecisaoIA, 'devedor' | 'valor_do_credor'>;

/**
 * Devedor e valor que valem depois da leitura da IA. O cadastro sai só do
 * texto do Diário e às vezes traz outro devedor (ação de acidente contra o
 * INSS chega como "Estado de São Paulo"), e quase nunca traz valor.
 *   - devedor: o da leitura, quando é outro de verdade; variação do mesmo nome
 *     fica como está, pra não multiplicar devedor no filtro do CRM;
 *   - valor: o do cadastro manda; sem ele, o do credor citado no processo.
 */
export function devedorEValor(
  cadastro: Cadastro,
  lido: Lido | undefined,
): { devedor: string | null; valor: number | null; valorDoTexto: boolean } {
  const doCadastro = cadastro.ente_devedor_nome?.trim() || null;
  const daLeitura = lido?.devedor?.trim() || null;
  const mesmo = devedorCurto(doCadastro) === devedorCurto(daLeitura);
  const valorLido = lido && lido.valor_do_credor > 0 ? lido.valor_do_credor : null;
  const valorFace = cadastro.valor_face === null ? null : Number(cadastro.valor_face);
  return {
    devedor: daLeitura && !mesmo ? daLeitura : doCadastro,
    valor: valorFace ?? valorLido,
    valorDoTexto: valorFace === null && valorLido !== null,
  };
}
