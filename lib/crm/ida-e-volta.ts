/**
 * Mudança de etapa desfeita no mesmo dia pela mesma pessoa não é movimento.
 *
 * lead_atividades é imutável: o clique errado e o Desfazer ficam lá como duas
 * mudanças, e é assim que devem aparecer no histórico do credor e na página da
 * pessoa. No Dashboard, que conta resultado, um "Não quer vender" desfeito
 * virava "marcou como perdido" e uma proposta nova.
 *
 * Puro. Devolve as mesmas linhas, na mesma ordem, sem os pares A→B e B→A.
 * `ehEngano` aperta a regra: diz se aquele par é mesmo clique errado.
 */
import { diaSP } from './registro-hoje';

export function semIdaEVolta<
  T extends {
    tipo: string;
    de: string | null;
    para: string | null;
    lead_id: string;
    autor_id: string | null;
    created_at: string;
  },
>(atividades: readonly T[], ehEngano: (ida: T, volta: T) => boolean = () => true): T[] {
  const fora = new Set<T>();
  const andando = new Map<string, T[]>();
  const etapas = atividades
    .filter((a) => a.tipo === 'etapa')
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  for (const a of etapas) {
    const pilha = andando.get(a.lead_id) ?? [];
    const ida = pilha.at(-1);
    if (
      ida &&
      a.autor_id &&
      ida.autor_id === a.autor_id &&
      ida.para === a.de &&
      ida.de === a.para &&
      diaSP(ida.created_at) === diaSP(a.created_at) &&
      ehEngano(ida, a)
    ) {
      pilha.pop();
      fora.add(ida).add(a);
    } else pilha.push(a);
    andando.set(a.lead_id, pilha);
  }
  return atividades.filter((a) => !fora.has(a));
}
