/**
 * Classifica o polo passivo de um processo pela esfera do devedor.
 *
 * Por que isso existe: busca por nome no DJEN devolve ruído inutilizável — um
 * nome comum como "Maria Antonia dos Santos" rendeu 77 processos entre TRT19,
 * TJAL e TRF5 (RGT-95). O que separa prospect de ruído não é o nome, é **quem
 * deve**: precatório só existe contra Fazenda Pública. Dos 9 processos dela no
 * TRT19, todos eram contra empresa ou pessoa física — nenhum podia virar
 * operação, qualquer que fosse a Maria Antonia certa.
 *
 * Por que é heurística e não consulta a `entes_devedores`: aquela tabela tem 21
 * linhas (15 federais, 6 estaduais, **zero municipais**). Ela é um master de
 * cadastro, não um dicionário de reconhecimento. Usar como fonte primária daria
 * falso negativo em quase todo ente real. A tabela continua útil pra enriquecer
 * depois que o broker aceita o prospect — aqui o trabalho é triagem.
 *
 * A classificação segue o enum `esfera_ativo` do banco, de propósito: o que sai
 * daqui alimenta `prospeccao_precatorios` e depois `operacoes`.
 */

/**
 * `estatal` é separada de propósito. Sociedade de economia mista e empresa
 * pública **não pagam por precatório** na regra geral (art. 173 §1º CF) — são
 * executadas como empresa privada. A exceção clássica é a ECT/Correios, que o
 * STF reconheceu como fazenda pública pra fins de precatório (RE 220.906). Sem
 * essa separação, um processo contra o Banco do Brasil viraria prospect.
 */
export type ClasseDevedor = 'federal' | 'estadual' | 'municipal' | 'estatal' | 'privado';

export interface DevedorClassificado {
  /** O nome como veio do DJEN, sem normalizar. */
  nome: string;
  classe: ClasseDevedor;
  /**
   * A esfera pode ser comprada? Federal e estadual sim; municipal está
   * bloqueada (pouco volume, paga mal — e há trigger no banco barrando
   * cadastro). Ver as regras de negócio no OS.
   *
   * Desde 17/12/2026 (Renato) a RGT só compra dívida estadual do Estado de
   * Alagoas. Aqui o estadual continua `true` de propósito: este campo decide o
   * que o robô do Diário traz pro Banco, e a regra do estado é aplicada depois,
   * na nota (fim da fila) e na triagem. Ver `estadoPeloNome`.
   */
  comprado: boolean;
  /** O padrão que decidiu, pro broker conferir em vez de confiar cego. */
  motivo: string;
}

interface Regra {
  classe: ClasseDevedor;
  motivo: string;
  re: RegExp;
}

/**
 * Ordem importa: a primeira regra que casar vence. As mais específicas vêm
 * antes — "Defensoria Pública do Estado" tem que cair em estadual antes de
 * qualquer regra genérica de "defensoria".
 */
const REGRAS: Regra[] = [
  // --- Empresa ou entidade privada pelo nome, antes de tudo ---------------
  // "VIAÇÃO UNIÃO LTDA" não é a União; "SINTEAL - SINDICATO ... DO ESTADO DE
  // ALAGOAS" e "FEDERAÇÃO DOS TRABALHADORES ... DE ALAGOAS" não são o Estado;
  // nem "CRUZ VERMELHA ... FILIAL DO ESTADO DO RS", o "SESC" ou uma "OBRA" de
  // caridade "do Estado do RJ". Nenhum ente público tem essas palavras no nome.
  {
    classe: 'privado',
    motivo: 'empresa ou entidade privada',
    re: /\b(LTDA|EIRELI|EPP|SINDICATO|SIND|ASSOCIA[ÇC][ÃA]O|COOPERATIVA|FEDERA[ÇC][ÃA]O|CONFEDERA[ÇC][ÃA]O|CONDOM[ÍI]NIO|OBRA|CRUZ VERMELHA|SESC|SENAC|SESI|SENAI|SENAR|SEBRAE|SERVI[ÇC]O SOCIAL D[OA])\b/,
  },

  // --- Marcadores municipais inequívocos ---------------------------------
  // Vêm primeiro porque nenhum ente federal ou estadual tem "Município de" ou
  // "Prefeitura" no nome, e sem isso "Município de União" (que existe, no
  // Piauí) cairia na regra da União e viraria federal.
  { classe: 'municipal', motivo: 'Município', re: /\bMUNIC[ÍI]PIO D[OEA]\s/ },
  { classe: 'municipal', motivo: 'prefeitura', re: /\bPREFEITURA\b/ },
  { classe: 'municipal', motivo: 'câmara municipal', re: /C[ÂA]MARA MUNICIPAL/ },
  { classe: 'municipal', motivo: 'fazenda municipal', re: /FAZENDA (P[ÚU]BLICA )?MUNICIPAL/ },

  {
    classe: 'municipal',
    motivo: 'instituto ou fundo municipal',
    re: /\b(INSTITUTO|FUNDO|CAIXA|SERVI[ÇC]O|FUNDA[ÇC][ÃA]O|AUTARQUIA)\b.*\bMUNIC[ÍI]P/,
  },

  // --- Federal -----------------------------------------------------------
  // "UNIÃO FEDERAL (AGU)" é como o TRT19 escreve. Exige limite de palavra pra
  // não casar com "UNIÃO DOS PALMARES", que é município de Alagoas e apareceu
  // no levantamento da RGT-95.
  { classe: 'federal', motivo: 'União', re: /\bUNI[ÃA]O\b(?!\s+D[OE]S?\s)/ },
  { classe: 'federal', motivo: 'AGU', re: /ADVOCACIA[-\s]GERAL DA UNI[ÃA]O|\bAGU\b/ },
  { classe: 'federal', motivo: 'Fazenda Nacional', re: /FAZENDA NACIONAL/ },
  // Também com o nome trocado: "de Seguridade Social", "de Previdência Social".
  {
    classe: 'federal',
    motivo: 'INSS',
    re: /\bINSS\b|INSTITUTO NACIONAL D[EO] (SEGURO|SEGURIDADE|PREVID[ÊE]NCIA) SOCIAL/,
  },
  {
    classe: 'federal',
    motivo: 'autarquia ou fundação federal',
    re: /UNIVERSIDADE FEDERAL|INSTITUTO FEDERAL|\bIBAMA\b|\bINCRA\b|\bDNIT\b|\bDNOCS\b|\bFUNAI\b|\bFUNASA\b|\bANVISA\b|\bANEEL\b|\bANATEL\b|\bANS\b|\bANP\b|\bANTT\b|\bCADE\b|\bCVM\b/,
  },
  {
    classe: 'federal',
    motivo: 'conselho de fiscalização profissional (autarquia federal)',
    re: /CONSELHO (REGIONAL|FEDERAL) DE/,
  },

  // --- Estadual ----------------------------------------------------------
  // "ESTADO DE ALAGOAS" / "ESTADO DO RIO". Casa só com a preposição pra não
  // pegar "ESTADO DE CONSERVAÇÃO" num texto qualquer.
  // Companhia de saneamento "do Estado de SP" é estatal, não o Estado.
  {
    classe: 'estatal',
    motivo: 'companhia de saneamento — estatal, não gera precatório',
    re: /COMPANHIA DE SANEAMENTO|\bCIA\.? DE SANEAMENTO|\bSABESP\b|\bCASAL\b/,
  },
  { classe: 'estadual', motivo: 'Estado', re: /\bESTADO D[OEA]\s+[A-ZÀ-Ú]/ },
  { classe: 'estadual', motivo: 'governo estadual', re: /GOVERNO D[OEA] ESTADO/ },
  { classe: 'estadual', motivo: 'fazenda estadual', re: /FAZENDA (P[ÚU]BLICA )?ESTADUAL/ },
  {
    classe: 'estadual',
    motivo: 'órgão ou autarquia estadual',
    re: /DEFENSORIA P[ÚU]BLICA DO ESTADO|PROCURADORIA[-\s]GERAL DO ESTADO|ASSEMBLEIA LEGISLATIVA|POL[ÍI]CIA (MILITAR|CIVIL)|CORPO DE BOMBEIROS|UNIVERSIDADE ESTADUAL|\bDETRAN\b|\bDER ?[-/( ] ?(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b|\bDER D[EO] ALAGOAS\b|DEPARTAMENTO ESTADUAL DE TR[ÂA]NSITO|DEPARTAMENTO DE ESTRADAS DE RODAGEM/,
  },
  // Autarquias e fundações de Alagoas pelo nome próprio, como aparecem na lista
  // de precatórios do TJAL (a regra do Renato inclui as autarquias do Estado).
  {
    classe: 'estadual',
    motivo: 'autarquia ou fundação de Alagoas',
    re: /ALAGOAS PREVID[ÊE]NCIA|\bAL PREVID[ÊE]NCIA\b|\b(UNCISAL|UNEAL|IPASEAL|FAPEAL|ITERAL|ADEAL|ARSAL)\b|INSTITUTO DE TERRAS E REFORMA AGR[ÁA]RIA DE ALAGOAS|AG[ÊE]NCIA DE DEFESA E INSPE[ÇC][ÃA]O AGROPECU[ÁA]RIA DE ALAGOAS|FUNDA[ÇC][ÃA]O UNIVERSIT[ÁA]RIA DE CI[ÊE]NCIAS DA SA[ÚU]DE DE ALAGOAS/,
  },

  // --- Estatal (não gera precatório, salvo as que pagam por precatório) ---
  {
    classe: 'federal',
    motivo: 'ECT — estatal que o STF equiparou a fazenda pública (RE 220.906)',
    re: /EMPRESA BRASILEIRA DE CORREIOS|\bECT\b|\bCORREIOS\b/,
  },
  // CBTU e EBSERH estão no mapa de precatórios do CNJ como devedoras federais
  // (TRF5, 2025): pagam por precatório, não como empresa privada.
  {
    classe: 'federal',
    motivo: 'estatal federal que paga por precatório',
    re: /COMPANHIA BRASILEIRA DE TRENS URBANOS|\bCBTU\b|EMPRESA BRASILEIRA DE SERVI[ÇC]OS HOSPITALARES|\bEBSERH\b/,
  },
  {
    classe: 'estatal',
    motivo: 'estatal — executada como empresa privada, não gera precatório',
    re: /BANCO DO BRASIL|CAIXA ECON[ÔO]MICA|PETR[ÓO]LEO BRASILEIRO|\bPETROBRAS\b|ELETROBR[ÁA]S|\bINFRAERO\b|\bEMBRAPA\b|\bSERPRO\b|\bDATAPREV\b|COMPANHIA DE SANEAMENTO|\bCASAL\b/,
  },
];

/** Sufixos que marcam pessoa jurídica de direito privado com alta confiança. */
const RE_PJ_PRIVADA =
  /\b(LTDA|S\/A|S\.A\.?|SA|ME|EPP|EIRELI|MEI|CIA|COMPANHIA|ASSOCIA[ÇC][ÃA]O|SINDICATO|COOPERATIVA|CONDOM[ÍI]NIO)\b\.?$|\b(LTDA|EIRELI|EPP)\b/;

/**
 * Tira acento e normaliza espaços pra casar regex sem depender de como o
 * tribunal digitou. Os autos divergem entre si: o mesmo processo da Waldiria
 * traz "SIRQUEIRA" em primeira instância e "SIQUEIRA" na segunda.
 */
export function normalizarNome(nome: string): string {
  return nome.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

/**
 * Ministério Público e Defensoria são intimados pra fiscalizar ou representar
 * alguém, e não têm dinheiro próprio: nunca são quem paga. "Ministério Público
 * do Estado de São Paulo" numa ação contra o INSS não diz que a dívida é de SP.
 */
export function soFiscalizaOuRepresenta(nome: string | null | undefined): boolean {
  return (
    Boolean(nome) &&
    /MINISTERIO PUBLICO|DEFENSORIA PUBLICA|PROCURADORIA.GERAL DE JUSTICA|PROMOTORIA DE JUSTICA/.test(
      normalizarNome(nome!),
    )
  );
}

/**
 * Alagoas vem antes de tudo: "ESTADO DE ALAGOAS PARA" (lixo da extração) não
 * pode cair no Pará. A sigla "AL" só conta colada num separador ("DETRAN/AL",
 * "PGE-AL", "(AL)"), pra não pegar "AL" solto no meio de um nome.
 */
const RE_ALAGOAS =
  /\bALAGOAS\b|\b(UNCISAL|UNEAL|IPASEAL|FAPEAL|ITERAL|ADEAL|ARSAL)\b|\b(DER|DETRAN) AL\b|\bAL PREVIDENCIA\b|\bESTADO D[EOA] AL\b|[-/(] ?AL\b/;

/** Outros estados pelo nome, ou pela sigla colada num separador ("DER-SP"). */
const RE_OUTRO_ESTADO = new RegExp(
  [
    '\\b(ACRE|AMAPA|AMAZONAS|BAHIA|CEARA|DISTRITO FEDERAL|ESPIRITO SANTO|GOIAS|MARANHAO|MATO GROSSO|MINAS GERAIS|PARAIBA|PARANA|PERNAMBUCO|PIAUI|RIO DE JANEIRO|RIO GRANDE|RONDONIA|RORAIMA|SANTA CATARINA|SAO PAULO|SERGIPE|TOCANTINS)\\b',
    // "PARA" sozinho é preposição: o Pará só conta depois de "ESTADO DO".
    '\\bESTADO D[EOA] PARA\\b',
    '[-/(] ?(AC|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\\b',
    // "DER SP", "DETRAN BA": a sigla do órgão com espaço antes da UF.
    '\\b(DER|DETRAN) (AC|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\\b',
  ].join('|'),
);

/**
 * De qual estado é uma dívida estadual, só pelo nome do devedor. Regra do
 * Renato (17/12/2026): dívida estadual só serve se for do Estado de Alagoas
 * ou de autarquia dele; qualquer outro estado não serve.
 *
 *   - 'alagoas': o nome fala de Alagoas ("ESTADO DE ALAGOAS", "Alagoas
 *     Previdência", "DETRAN/AL", UNCISAL, UNEAL...);
 *   - 'outro':   o nome fala de outro estado ("ESTADO DE BAHIA", "DER-SP");
 *   - null:      o nome não diz o estado ("Estado", "DETRAN", "Fazenda
 *     Pública Estadual"). Quem chama decide o que fazer com a falta de prova.
 *
 * Só faz sentido quando já se sabe que o devedor é estadual: "Universidade
 * Federal de Alagoas" daria 'alagoas', mas é federal (e federal serve de
 * qualquer lugar do Brasil).
 *
 * ⚠️ A mesma conta existe no banco, dentro da função `nota_processo` (proposta
 * da migration 065, em RGT-OS/ia/triagem/065_nota_rpv_fim_da_fila.sql). Mudou
 * um padrão aqui, muda lá também.
 */
export function estadoPeloNome(nome: string | null | undefined): 'alagoas' | 'outro' | null {
  const k = normalizarNome(nome ?? '');
  if (!k) return null;
  if (RE_ALAGOAS.test(k)) return 'alagoas';
  if (RE_OUTRO_ESTADO.test(k)) return 'outro';
  return null;
}

/**
 * Devedores que a RGT não compra, embora a esfera diga que sim (Renato,
 * 30/12/2026). CASAL: não compra. Correios: hoje não, porque pagam parcelado; pode
 * virar uma frente com outros fundos, então o robô do Diário continua guardando.
 */
export const NAO_COMPRA = {
  correios: 'Dívida dos Correios: hoje a RGT não compra.',
  casal: 'Dívida da CASAL: a RGT não compra.',
} as const;

const RE_CORREIOS = /EMPRESA BRASILEIRA DE CORREIOS( E TELEGRAFOS)?|\bCORREIOS\b|\bECT\b/g;
const RE_CASAL = /COMPANHIA DE SANEAMENTO D[EO] (ESTADO DE )?ALAGOAS|\bCASAL\b/g;
const RE_DEVEDOR_QUE_COMPRA =
  /\bUNIAO\b|\bINSS\b|\bSEGURO SOCIAL\b|FAZENDA NACIONAL|\bESTADO D[EO] ALAGOAS\b/;

/**
 * Qual desses o nome diz, ou null. Com outro devedor junto ("CORREIOS e UNIÃO
 * FEDERAL"), também null: o nome sozinho não diz de quem se cobra.
 */
export function devedorQueNaoCompra(
  nome: string | null | undefined,
): keyof typeof NAO_COMPRA | null {
  const k = normalizarNome(nome ?? '');
  const resto = k.replace(RE_CORREIOS, ' ').replace(RE_CASAL, ' ');
  if (resto === k || RE_DEVEDOR_QUE_COMPRA.test(resto)) return null;
  return k.replace(RE_CORREIOS, ' ') === k ? 'casal' : 'correios';
}

/** Esferas que a RGT compra hoje. Municipal está bloqueada no banco. */
const COMPRADAS: ReadonlySet<ClasseDevedor> = new Set<ClasseDevedor>(['federal', 'estadual']);

/**
 * Classifica um nome de parte. Função pura — a decisão sai só do texto, sem
 * consultar banco, pra ser testável e rodar em lote sem round-trip.
 */
export function classificarDevedor(nome: string): DevedorClassificado {
  // "1. ESTADO DO PIAUÍ (AGRAVANTE)": a numeração da lista não faz parte do nome.
  const alvo = normalizarNome(nome).replace(/^\d+\s*[.)-]\s*/, '');

  // Regex sem acento: normalizamos o nome, então normalizamos o padrão também.
  for (const regra of REGRAS) {
    const semAcento = new RegExp(
      regra.re.source
        .normalize('NFD')
        .replace(/\[\\u0300-\\u036f\]/g, '')
        .replace(/[̀-ͯ]/g, ''),
      regra.re.flags,
    );
    if (semAcento.test(alvo)) {
      return {
        nome,
        classe: regra.classe,
        comprado: COMPRADAS.has(regra.classe),
        motivo: regra.motivo,
      };
    }
  }

  return {
    nome,
    classe: 'privado',
    comprado: false,
    motivo: RE_PJ_PRIVADA.test(alvo) ? 'empresa privada' : 'pessoa física ou parte não reconhecida',
  };
}

/**
 * Dado os destinatários de uma publicação e o nome que foi pesquisado, devolve
 * os prováveis devedores — isto é, as partes que **não** são a pessoa buscada.
 *
 * Por que não usar só `polo === 'P'`: o DJEN lista intimados, não uma relação
 * formal de partes, e em boa parte das publicações de primeira instância só o
 * advogado da parte ativa é intimado. No levantamento da RGT-95 o "ESTADO DE
 * ALAGOAS" só apareceu quando o processo subiu pra segunda instância. Então
 * usamos o polo quando ele existe e vem confiável, e caímos na exclusão por
 * nome quando não vem.
 */
export function devedoresProvaveis(
  destinatarios: ReadonlyArray<{ nome: string; polo: 'A' | 'P' | 'T' }>,
  nomeBuscado: string,
): DevedorClassificado[] {
  const buscado = normalizarNome(nomeBuscado);

  const candidatos = destinatarios.filter((d) => {
    const n = normalizarNome(d.nome);
    // Fora quem é a própria pessoa buscada (casamento por prefixo cobre
    // "MARIA SOFIA DE OLIVEIRA" vs "MARIA SOFIA DE OLIVEIRA SANTOS").
    if (n.startsWith(buscado) || buscado.startsWith(n)) return false;
    return d.polo !== 'A';
  });

  // Se o polo não ajudou (todo mundo veio como 'A', comum em 1ª instância),
  // relaxa: qualquer parte que não seja a buscada vira candidata.
  const base =
    candidatos.length > 0
      ? candidatos
      : destinatarios.filter((d) => {
          const n = normalizarNome(d.nome);
          return !(n.startsWith(buscado) || buscado.startsWith(n));
        });

  const vistos = new Set<string>();
  const saida: DevedorClassificado[] = [];
  for (const d of base) {
    const chave = normalizarNome(d.nome);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    saida.push(classificarDevedor(d.nome));
  }
  return saida;
}

/**
 * A classe que manda num processo com vários devedores: a mais "comprável"
 * ganha. Um processo contra o Estado e uma empresa é um processo contra o
 * Estado pro nosso propósito.
 */
const PRIORIDADE: Record<ClasseDevedor, number> = {
  federal: 0,
  estadual: 1,
  municipal: 2,
  estatal: 3,
  privado: 4,
};

export function classeDominante(devedores: readonly DevedorClassificado[]): ClasseDevedor {
  if (devedores.length === 0) return 'privado';
  return devedores.reduce((a, b) => (PRIORIDADE[a.classe] <= PRIORIDADE[b.classe] ? a : b)).classe;
}

export function ordemDeRelevancia(classe: ClasseDevedor): number {
  return PRIORIDADE[classe];
}
