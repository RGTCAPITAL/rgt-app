import type { SituacaoIA } from './situacao';

/** Em que estado a faixa "Preencher com IA" está, e o que ela mostra. Puro. */

export type Faixa = {
  texto: string;
  /** Pede atenção: vai com o ícone de aviso. */
  alerta: boolean;
  lendo: boolean;
  /** "novos" lê os arquivos. "lidos" só traz de volta o que já foi lido, sem ler de novo. */
  ler: 'novos' | 'lidos' | null;
  salvar: boolean;
  /** Vai com os avisos, embaixo: o texto da faixa já está ocupado. */
  nota: string | null;
};

const arquivos = (n: number) => `${n} ${n === 1 ? 'arquivo' : 'arquivos'}`;

/** null = a faixa não aparece. */
export function faixaDe(e: {
  /** null = quem abriu não usa a IA, ou ela está desligada. */
  situacao: SituacaoIA | null;
  pessoaFisica: boolean;
  /** Do clique até a proposta chegar. */
  esperando: boolean;
  erro: string | null;
  /** A IA preencheu algo que ainda não foi salvo. */
  aSalvar: boolean;
  /** O que dizer da última proposta quando ela não preencheu nada. */
  resultado: 'nada' | 'avisos' | 'achados' | null;
  /** A proposta já chegou uma vez nesta tela. */
  recebeu: boolean;
}): Faixa | null {
  const { situacao: s, aSalvar } = e;
  if (!s || !e.pessoaFisica || !(s.temArquivo || aSalvar)) return null;

  if (e.esperando)
    return {
      texto: s.lendo > 0 ? `Lendo ${arquivos(s.lendo)}…` : 'Lendo…',
      alerta: false,
      lendo: true,
      ler: null,
      salvar: aSalvar,
      nota: null,
    };

  // Com algo para salvar, o botão de ler só volta se houver o que ler.
  const leNovos = !s.limite && s.temArquivo && (!aSalvar || s.novos > 0 || e.erro !== null);
  const trazLidos = s.limite !== null && s.prontos > 0 && !e.recebeu;
  // Com arquivo, mas nenhum para ler nem lido: todos falharam. O botão diz quais.
  const parada =
    s.novos > 0
      ? `${arquivos(s.novos)} para ler`
      : s.prontos > 0
        ? `${arquivos(s.prontos)} ${s.prontos === 1 ? 'lido' : 'lidos'}`
        : 'Não deu para ler. Envie outra foto.';
  const daProposta = {
    nada: 'Nada novo para preencher.',
    avisos: 'Nada preenchido. Veja o aviso.',
    achados: 'Veja o que a IA achou.',
  };
  return {
    texto:
      e.erro ??
      (aSalvar
        ? 'Confira e salve.'
        : (s.limite ?? (e.resultado && s.novos === 0 ? daProposta[e.resultado] : parada))),
    alerta: e.erro !== null || (s.limite !== null && !aSalvar),
    lendo: false,
    ler: leNovos ? 'novos' : trazLidos ? 'lidos' : null,
    salvar: aSalvar,
    nota: aSalvar || e.erro ? s.limite : null,
  };
}
