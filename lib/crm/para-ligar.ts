import { telefoneParaLigar, type BuscaGravada } from '@/lib/contato/telefone-para-ligar';
import type { DecisaoIA } from '@/lib/triagem/schema';

/**
 * O que quem vai ligar precisa ver no cartão do CRM: o contato já achado e o
 * que a leitura da IA pede para confirmar. É um recorte de propósito: provas,
 * dúvidas, parentes e CPF ficam no Banco de processos, que é da gestão.
 */
export type ParaLigar = {
  telefones: { numero: string; tipo: string; whatsapp: boolean }[];
  /** Por que não há telefone para ligar; null quando há. */
  falta: string | null;
  emails: string[];
  enderecos: string[];
  /** A busca de contato já achou alguém: buscar de novo paga outra vez. */
  jaAchou: boolean;
  motivo: string | null;
  gancho: string | null;
  confirmar: string[];
};

type Leitura = Pick<DecisaoIA, 'motivo_em_uma_frase' | 'gancho_para_ligacao' | 'pendencias'>;

export function montarParaLigar(
  busca: BuscaGravada | undefined,
  leitura: Leitura | undefined,
): ParaLigar | null {
  if (!busca && !leitura) return null;
  const { telefone, falta } = telefoneParaLigar(busca);
  // Sem telefone confiável (homônimo, falecido, só parente), nada do contato vai.
  const contato = telefone ? busca!.resultado! : null;
  return {
    telefones: (contato?.telefones ?? [])
      .filter((t) => t.doCredor)
      .slice(0, 5)
      .map((t) => ({ numero: t.numero, tipo: t.tipo, whatsapp: t.whatsapp === true })),
    falta: busca ? falta : null,
    emails: (contato?.emails ?? []).slice(0, 3).map((e) => e.email),
    enderecos: (contato?.enderecos ?? []).slice(0, 3),
    jaAchou: Boolean(busca?.encontrado),
    motivo: leitura?.motivo_em_uma_frase || null,
    gancho: leitura?.gancho_para_ligacao || null,
    confirmar: leitura?.pendencias ?? [],
  };
}
