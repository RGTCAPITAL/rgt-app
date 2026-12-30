import { hojeEmSaoPaulo, somarDias } from '@/lib/datas';
import {
  PDF_NAO_ABRIU,
  CONSULTAS,
  DOCUMENTOS_DA_CONSULTA,
  EM_ANDAMENTO,
  lugarDa,
  mesmoLugar,
  nomeComLugar,
  NOME_CONSULTA,
  faltaOutra,
  motivoDaFalta,
  SITE_DOS_IMPOSTOS,
  soAMao,
  type Consulta,
  type ConsultaFeita,
  type FaltaOutra,
  type Uf,
} from './tipos';

/**
 * Em que pé está cada certidão da operação, juntando o que a plataforma puxou
 * com o que foi anexado à mão. Puro: a tela, o resumo do Renato e a trava do
 * "Sem restrição" usam esta mesma conta.
 */

export type EstadoCertidao =
  /** Ninguém puxou nem anexou. */
  | 'vazia'
  /** Anexada à mão, sem consulta nossa que diga o contrário. */
  | 'anexada'
  | 'puxando'
  | 'limpa'
  | 'conferir'
  | 'pendencia'
  /** Não vale no dia que importa: hoje, ou o dia marcado no cartório. */
  | 'vencida'
  /** Saiu para um estado onde o credor não mora. */
  | 'outro_estado';

export type SituacaoCertidao = {
  consulta: Consulta;
  nome: string;
  /** Estado para o qual foi puxada (null = nunca foi). */
  uf: Uf | null;
  estado: EstadoCertidao;
  motivo: string | null;
  detalhes: string[];
  validaAte: string | null;
  /** A última tentativa falhou; `estado` é o que valia antes dela. */
  falha: string | null;
  /**
   * A última tentativa disse que esta só sai no site do órgão: puxar não adianta.
   * É o nome da que falta, que pode não ser o da que já veio (outro estado).
   */
  soNoSite: string | null;
  /** Com `soNoSite`: o endereço, quando a plataforma sabe. */
  site: string | null;
  /** A que veio não olha tudo, e ninguém anexou a outra ainda. */
  falta: FaltaOutra | null;
  /**
   * O órgão já respondeu com pendência, e depois anexaram outro arquivo ou
   * puxaram para outro lugar. Segue marcando "Com restrição" até alguém explicar.
   */
  tinhaPendencia: boolean;
  /** Saiu para onde o credor mora (ou ainda não se sabe onde ele mora). */
  noLugar: boolean;
  /** Não vale até o cartório, e outra puxada hoje também não valeria. */
  esperar: boolean;
  /** Com `esperar`: a partir de que dia adianta puxar de novo. */
  puxarDesde: string | null;
  /** O órgão disse algo que quem decide a compra precisa saber. */
  problema: boolean;
  /** Quem mandou puxar a que está chegando (só ele recebe o aviso do sino). */
  pedidaPor: string | null;
  /** Desde quando o órgão responde isto. Renovar e vir igual não é novidade. */
  desde: string | null;
};

type Arquivo = { id: string; tipo: string; uploaded_at: string };

/**
 * Por estes dias não adianta pedir outra certidão, e cada pedido é pago. A
 * Receita é pior: devolve a mesma até ela vencer (teste de 24/12/2026).
 */
const DIAS_DE_ESPERA = 3;

const porData = (a: { created_at: string }, b: { created_at: string }) =>
  Date.parse(b.created_at) - Date.parse(a.created_at);
export const respondida = (c: ConsultaFeita) => c.concluida_em ?? c.created_at;
/** O PDF que não abriu é problema nosso, não muda o que o órgão respondeu. */
const semAvisoDoPdf = (c: ConsultaFeita) => (c.resumo ?? '').split(` ${PDF_NAO_ABRIU}`)[0];
const mesmaResposta = (a: ConsultaFeita, b: ConsultaFeita) =>
  a.resultado === b.resultado &&
  semAvisoDoPdf(a) === semAvisoDoPdf(b) &&
  JSON.stringify(a.detalhes) === JSON.stringify(b.detalhes);

const diasEntre = (de: string, ate: string) =>
  Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000);

/**
 * A partir de quando uma certidão nova valeria até o dia que importa (null = já).
 * Conta com o mesmo prazo que o órgão deu na última.
 */
function puxarAPartirDe(c: ConsultaFeita, hojeIso: string, diaIso: string): string | null {
  if (!c.valida_ate) return null;
  const respondeu = hojeEmSaoPaulo(new Date(respondida(c)));
  const prazo = Math.max(0, diasEntre(c.emitida_em ?? respondeu, c.valida_ate));
  const serve = somarDias(diaIso, -prazo);
  const saiOutra =
    c.valida_ate < hojeIso
      ? hojeIso
      : c.consulta === 'tributos_federais'
        ? somarDias(c.valida_ate, 1)
        : somarDias(respondeu, DIAS_DE_ESPERA);
  const [, desde] = [serve, saiOutra].sort();
  const dia = desde < diaIso ? desde : diaIso;
  return dia > hojeIso ? dia : null;
}

export function situacaoDasCertidoes(p: {
  consultas: readonly ConsultaFeita[];
  arquivos: readonly Arquivo[];
  hojeIso: string;
  /** Dia em que a certidão precisa estar valendo: hoje, ou o do cartório. */
  diaIso: string;
  /** Onde o credor mora, pelo cadastro (null = ainda não preenchido). */
  uf: Uf | null;
}): SituacaoCertidao[] {
  const nossos = new Set(p.consultas.flatMap((c) => c.documento_ids));

  return CONSULTAS.map((consulta): SituacaoCertidao => {
    const tipos = DOCUMENTOS_DA_CONSULTA[consulta];
    const feitas = p.consultas.filter((c) => c.consulta === consulta).sort(porData);
    const arquivos = p.arquivos.filter((a) => tipos.includes(a.tipo));
    const completo = tipos.every((t) => arquivos.some((a) => a.tipo === t));

    const ultima = feitas[0];
    const andando = feitas.find((c) => EM_ANDAMENTO.includes(c.status));
    const prontas = feitas.filter((c) => c.status === 'pronta');
    // A que vale é a mais nova do lugar onde o credor mora.
    const { uf } = p;
    const daqui = uf ? prontas.find((c) => mesmoLugar(consulta, c.uf, uf)) : prontas[0];
    const pronta = daqui ?? prontas[0];
    const vale = andando ?? pronta ?? ultima;
    const base = {
      consulta,
      nome: vale ? nomeComLugar(consulta, vale.uf) : NOME_CONSULTA[consulta],
      uf: vale?.uf ?? null,
      motivo: null,
      detalhes: [] as string[],
      validaAte: null,
      falha:
        !andando && ultima?.status === 'falhou' ? (ultima.erro ?? 'Não deu para puxar.') : null,
      soNoSite:
        !andando &&
        ultima?.status === 'falhou' &&
        soAMao(ultima.erro) &&
        (!uf || mesmoLugar(consulta, ultima.uf, uf))
          ? nomeComLugar(consulta, ultima.uf)
          : null,
      site: null as string | null,
      falta: null,
      tinhaPendencia: false,
      noLugar: !pronta || !uf || !!daqui,
      esperar: false,
      puxarDesde: null,
      problema: false,
      pedidaPor: andando?.criado_por ?? null,
      desde: null,
    };

    if (base.soNoSite && consulta === 'tributos_estaduais' && ultima)
      base.site = SITE_DOS_IMPOSTOS[ultima.uf] ?? null;

    if (andando) return { ...base, estado: 'puxando' };
    if (!pronta) return { ...base, estado: completo ? 'anexada' : 'vazia' };

    /** Chegou outro arquivo à mão, em todas as linhas, neste intervalo. */
    const anexaram = (de: number, ate = Infinity) =>
      tipos.every((t) =>
        arquivos.some((a) => {
          const quando = Date.parse(a.uploaded_at);
          return a.tipo === t && !nossos.has(a.id) && quando > de && quando < ate;
        }),
      );
    const hora = (c: ConsultaFeita) => Date.parse(respondida(c));
    /**
     * Desde quando o órgão daquele lugar responde a mesma coisa. Se no meio
     * alguém anexou outra dizendo que estava resolvido, a resposta igual é nova.
     */
    const desde = (c: ConsultaFeita) => {
      const antes = prontas.filter((x) => mesmoLugar(consulta, x.uf, c.uf) && porData(x, c) >= 0);
      let i = 0;
      while (
        antes[i + 1] &&
        mesmaResposta(antes[i + 1], c) &&
        !anexaram(hora(antes[i + 1]), hora(antes[i]))
      )
        i++;
      return respondida(antes[i] ?? c);
    };
    const trocada = anexaram(hora(pronta));
    // `erro` numa pronta: nada consta, só o PDF não abriu. O anexo à mão resolve.
    const resultado = trocada && pronta.erro ? 'limpa' : pronta.resultado;
    const lugar = lugarDa(consulta, pronta.uf);
    const foraDoLugar = base.noLugar ? null : `Saiu para ${lugar}, mas o credor mora em ${uf}.`;
    const juntar = (...partes: (string | null)[]) => partes.filter(Boolean).join(' ') || null;
    // A outra cobre os dois graus: basta um arquivo à mão, em qualquer das linhas.
    // Se o PDF da que veio não abriu, os primeiros anexos são ela mesma.
    const outra = base.noLugar ? faltaOutra(consulta, pronta.uf) : null;
    const aMao = arquivos.filter(
      (a) => !nossos.has(a.id) && Date.parse(a.uploaded_at) > hora(pronta),
    );
    const juntouOutra = aMao.length > (pronta.erro ? tipos.length : 0);
    const lida = {
      ...base,
      motivo: resultado === 'limpa' ? semAvisoDoPdf(pronta) || null : pronta.resumo,
      detalhes: pronta.detalhes,
      validaAte: pronta.valida_ate,
      falta: juntouOutra ? null : outra,
      desde: desde(pronta),
    };

    // Uma certidão do TRF3 não diz nada sobre um processo no TRF5: a pendência
    // achada em outro lugar continua à vista.
    const deFora = prontas.find(
      (c, i) =>
        c.resultado === 'pendencia' &&
        !mesmoLugar(consulta, c.uf, pronta.uf) &&
        prontas.findIndex((x) => mesmoLugar(consulta, x.uf, c.uf)) === i,
    );
    const lembrete = deFora
      ? `Puxada antes para ${lugarDa(consulta, deFora.uf)}: ${deFora.resumo ?? 'tem pendência.'}`
      : null;
    /** A mais nova das respostas que contam para quem já aprovou a compra. */
    const maisNova = (...quais: (ConsultaFeita | null | undefined | false)[]) =>
      quais
        .flatMap((c) => (c ? [desde(c)] : []))
        .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? lida.desde;

    if (resultado === 'pendencia' && !trocada)
      return {
        ...lida,
        estado: 'pendencia',
        problema: true,
        motivo: juntar(foraDoLugar, pronta.resumo, lembrete),
        desde: maisNova(pronta, deFora),
      };
    if (trocada && resultado !== 'limpa')
      return {
        ...lida,
        estado: 'conferir',
        problema: true,
        tinhaPendencia: resultado === 'pendencia' || !!deFora,
        motivo: juntar(
          `Anexaram outro arquivo depois. O órgão tinha respondido: ${semAvisoDoPdf(pronta) || 'tem pendência.'}`,
          lembrete,
        ),
        desde: maisNova(pronta, deFora),
      };

    const duvida = resultado === 'conferir' ? pronta.resumo : null;
    const comLembrete = {
      ...lida,
      motivo: juntar(duvida, lembrete),
      detalhes: deFora?.detalhes ?? pronta.detalhes,
      // Só faltar o PDF não é novidade para quem decidiu.
      desde: maisNova(duvida !== null && !pronta.erro && pronta, deFora),
      tinhaPendencia: !!deFora,
      problema: !!deFora || (duvida !== null && !pronta.erro),
    };
    if (deFora && trocada) return { ...comLembrete, estado: 'conferir' };
    // O anexo à mão só fica no lugar da limpa que já não servia quando ele chegou.
    const jaNaoServia =
      foraDoLugar !== null ||
      (!uf && lugar !== null) ||
      (pronta.valida_ate !== null && anexaram(Date.parse(`${pronta.valida_ate}T23:59:59-03:00`)));
    // Sem o PDF, a tela pediu para baixar justo a do outro estado: pode ser ela.
    const talvezDeFora = trocada && !!pronta.erro && foraDoLugar !== null;
    if (trocada && jaNaoServia && !talvezDeFora)
      return { ...base, estado: 'anexada', noLugar: true };
    if (foraDoLugar)
      return {
        ...comLembrete,
        estado: 'outro_estado',
        motivo: juntar(
          foraDoLugar,
          talvezDeFora ? 'Anexaram outro arquivo: confira de onde ele é.' : null,
          comLembrete.motivo,
        ),
      };
    if (pronta.valida_ate && pronta.valida_ate < p.diaIso) {
      const puxarDesde = puxarAPartirDe(pronta, p.hojeIso, p.diaIso);
      return {
        ...comLembrete,
        estado: 'vencida',
        motivo: juntar(
          comLembrete.motivo,
          trocada ? 'Anexaram outro arquivo: confira até quando ele vale.' : null,
        ),
        esperar: puxarDesde !== null,
        puxarDesde,
      };
    }
    const semUf = !uf && lugar ? 'Falta no cadastro o estado do credor.' : null;
    if (comLembrete.motivo || semUf || resultado === 'conferir')
      return { ...comLembrete, estado: 'conferir', motivo: juntar(semUf, comLembrete.motivo) };
    // Limpa, mas apagaram o PDF: a linha volta a ficar por fazer.
    if (!completo) return { ...base, estado: 'vazia' };
    // "Nada consta" que não olhou tudo não é "nada consta".
    if (lida.falta)
      return {
        ...lida,
        estado: 'conferir',
        motivo: juntar('Nada consta.', motivoDaFalta(lida.falta)),
      };
    return { ...lida, estado: 'limpa' };
  });
}

/**
 * O que o botão "Puxar certidões" busca: só o que falta, o que venceu e o que
 * saiu para outro estado. Pendência e "conferir" não: a resposta já veio e só
 * muda se alguém resolver; aí se puxa uma por uma.
 */
export function faltaPuxar(s: readonly SituacaoCertidao[], uf: Uf | null): Consulta[] {
  return s
    .filter((c) => {
      if (c.estado === 'puxando' || c.estado === 'anexada' || c.esperar || c.soNoSite) return false;
      if (['vazia', 'vencida', 'outro_estado'].includes(c.estado)) return true;
      return uf !== null && c.uf !== null && !mesmoLugar(c.consulta, c.uf, uf);
    })
    .map((c) => c.consulta);
}

/**
 * Linhas que o órgão respondeu com pendência sem dar papel: não há o que anexar.
 * A pendência de outro estado não conta, porque a do estado certo ainda falta.
 */
export function documentosSemPapel(s: readonly SituacaoCertidao[]): string[] {
  return s
    .filter((c) => c.estado === 'pendencia' && c.noLugar)
    .flatMap((c) => [...DOCUMENTOS_DA_CONSULTA[c.consulta]]);
}

/** "Cível federal (TRF5) e Impostos do estado (AL)". */
export function juntarNomes(nomes: readonly string[]): string {
  if (nomes.length < 2) return nomes[0] ?? '';
  return `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`;
}

/** As pendências por escrito, uma por linha ("" = não há). */
export function rascunhoRestricao(s: readonly SituacaoCertidao[]): string {
  return s
    .filter((c) => c.estado === 'pendencia' || c.tinhaPendencia)
    .map((c) => `${c.nome}: ${c.motivo ?? 'tem pendência.'}`)
    .join('\n');
}

/** O que a pessoa escreveu, sem as linhas que a plataforma pôs na caixa. */
function escritoPelaPessoa(texto: string, s: readonly SituacaoCertidao[]): string {
  const nossas = new Set(rascunhoRestricao(s).split('\n'));
  return texto
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !nossas.has(l))
    .join(' ');
}

/**
 * Põe no texto da pessoa as pendências que ainda não estão lá, e tira as que a
 * plataforma tinha posto e já não valem.
 */
export function juntarRascunho(texto: string, rascunho: string, anterior = ''): string {
  const linhas = rascunho.split('\n').filter(Boolean);
  const velhas = new Set(anterior.split('\n').filter((l) => !linhas.includes(l)));
  const fica = texto
    .split('\n')
    .filter((l) => !l.trim() || !velhas.has(l.trim()))
    .join('\n');
  const novas = linhas.filter((l) => !fica.includes(l));
  return [fica.trimEnd(), ...novas].filter(Boolean).join('\n');
}

/** Enquanto chega certidão a operação não anda (null = não há nenhuma chegando). */
export function travaDaEspera(s: readonly SituacaoCertidao[]): string | null {
  const puxando = s.filter((c) => c.estado === 'puxando').map((c) => c.nome);
  return puxando.length ? `Ainda está puxando: ${juntarNomes(puxando)}. Espere terminar.` : null;
}

/**
 * Por que a operação não pode ir para análise com esta marcação (null = pode).
 * Antes a trava só via se o arquivo existia: uma certidão positiva passava como
 * "Sem restrição". A mesma regra roda na tela e no servidor.
 */
export function travaDaRestricao(
  s: readonly SituacaoCertidao[],
  comRestricao: boolean,
  texto: string,
): string | null {
  const nomes = (f: (c: SituacaoCertidao) => boolean) => s.filter(f).map((c) => c.nome);
  const espera = travaDaEspera(s);
  if (espera) return espera;
  if (comRestricao) return null;

  const pendentes = nomes((c) => c.estado === 'pendencia');
  if (pendentes.length)
    return `Tem pendência em ${juntarNomes(pendentes)}. Marque "Com restrição" e conte qual é.`;
  const deFora = nomes((c) => c.estado === 'outro_estado');
  if (deFora.length) return `Saiu para outro estado: ${juntarNomes(deFora)}. Puxe de novo.`;

  if (escritoPelaPessoa(texto, s)) return null;
  const tinham = nomes((c) => c.tinhaPendencia);
  if (tinham.length)
    return `O órgão tinha achado pendência em ${juntarNomes(tinham)}. Escreva por que está resolvida.`;
  const vencidas = nomes((c) => c.estado === 'vencida');
  if (vencidas.length)
    return `Venceu: ${juntarNomes(vencidas)}. Puxe de novo ou escreva por que segue assim.`;
  const incompletas = s.filter((c) => c.estado === 'conferir' && c.falta !== null);
  if (incompletas.length) {
    const quais = [...new Set(incompletas.map((c) => c.falta!.qual))];
    return `Em ${juntarNomes(incompletas.map((c) => c.nome))}, falta ${juntarNomes(quais)}. Anexe ou escreva por que segue assim.`;
  }
  const conferir = nomes((c) => c.estado === 'conferir');
  if (conferir.length) return `Escreva o que você conferiu em ${juntarNomes(conferir)}.`;
  return null;
}

export const dataBR = (iso: string) => iso.split('-').reverse().join('/');

/** Nada aqui deixa a certidão "em ordem": pendência, dúvida, vencida, outro estado. */
export const precisaDeGente = (c: SituacaoCertidao): boolean =>
  ['pendencia', 'conferir', 'vencida', 'outro_estado'].includes(c.estado);

/** As linhas do bloco Fiscal no resumo do Renato. Vazio = nada foi puxado. */
export function linhasDoResumo(s: readonly SituacaoCertidao[]): string[] {
  const linhas = s.filter(precisaDeGente).map((c) => {
    const venceu = c.estado === 'vencida' && c.validaAte && `Venceu em ${dataBR(c.validaAte)}.`;
    const resta = c.falta && !c.motivo?.includes(c.falta.porque) && c.falta.porque;
    const diz = [venceu, c.motivo, resta].filter(Boolean).join(' ') || 'conferir';
    return `${c.nome}: ${diz.replace(/\.$/, '')}`;
  });
  const limpas = s.filter((c) => c.estado === 'limpa');
  if (limpas.length) linhas.push(`Nada consta em ${juntarNomes(limpas.map((c) => c.nome))}`);
  const primeira = limpas
    .map((c) => c.validaAte)
    .filter((v): v is string => v !== null)
    .sort()[0];
  if (primeira) linhas.push(`A primeira a vencer vale até ${dataBR(primeira)}`);
  return linhas;
}

/** O que ainda precisa ser feito com as certidões antes do dia do cartório. */
export function certidoesParaOCartorio(s: readonly SituacaoCertidao[]): {
  puxando: string[];
  refazer: string[];
  esperar: string[];
} {
  const doDia = (dia: string) =>
    juntarNomes(s.filter((c) => c.puxarDesde === dia).map((c) => c.nome));
  const dias = [...new Set(s.flatMap((c) => c.puxarDesde ?? []))].sort();
  return {
    puxando: s.filter((c) => c.estado === 'puxando').map((c) => c.nome),
    refazer: s
      .filter((c) => !c.noLugar || (c.estado === 'vencida' && !c.esperar))
      .filter((c) => c.estado !== 'puxando')
      .map((c) =>
        !c.noLugar
          ? `${c.nome}, de outro estado`
          : `${c.nome} (até ${c.validaAte ? dataBR(c.validaAte) : '?'})`,
      ),
    esperar: dias.map((dia) => `${doDia(dia)}, a partir de ${dataBR(dia)}`),
  };
}

/**
 * O que os órgãos responderam de ruim depois de um momento (a compra aprovada).
 * null = não há momento: tudo o que está ruim conta.
 */
export function novidadesDepoisDe(
  s: readonly SituacaoCertidao[],
  quandoIso: string | null,
): string[] {
  return s
    .filter(
      (c) =>
        c.problema &&
        (quandoIso === null || (c.desde !== null && Date.parse(c.desde) > Date.parse(quandoIso))),
    )
    .map((c) => `${c.nome}: ${c.motivo ?? 'tem pendência.'}`);
}

/** Contagem para o aviso do sino. */
export function contarResultados(
  linhas: readonly {
    consulta: Consulta;
    uf: Uf;
    status: string;
    resultado: string | null;
    erro: string | null;
  }[],
) {
  const prontas = (r: string) => linhas.filter((l) => l.status === 'pronta' && l.resultado === r);
  const falhas = linhas.filter((l) => l.status === 'falhou');
  const limpas = prontas('limpa');
  const incompletas = limpas.filter((l) => faltaOutra(l.consulta, l.uf)).length;
  const aMao = falhas.filter((l) => soAMao(l.erro)).length;
  return {
    limpas: limpas.length - incompletas,
    /** Nada consta, mas falta outra certidão. */
    incompletas,
    pendencias: prontas('pendencia').length,
    conferir: prontas('conferir').length,
    /** Só saem no site do órgão. */
    aMao,
    falhas: falhas.length - aMao,
  };
}
