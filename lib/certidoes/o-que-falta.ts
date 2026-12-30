import type { ParaConferir } from './conferencia';
import { juntarNomes, type SituacaoCertidao } from './situacao';
import { motivoDaFalta } from './tipos';

/**
 * A mensagem que aparece depois de "Puxar certidões": o que ainda falta e por
 * quê (ideia do Mateo, 29/12/2026, no primeiro teste com pessoas do Banco).
 * Separa o que se resolve num clique do que alguém precisa tirar no site do
 * órgão, para ninguém ficar tentando de novo o que nunca vem.
 *
 * Puro: recebe a situação das certidões e as linhas ainda sem arquivo.
 */

export type Falta = {
  nome: string;
  porque: string;
  /** Onde tirar, quando a plataforma sabe o endereço oficial. */
  site?: string;
};

export type OQueFalta = {
  /** O papel que a pessoa anexou tem algo estranho. */
  conferir: Falta[];
  aMao: Falta[];
  deNovo: Falta[];
};

/** As do Tribunal de Justiça pedem os dados digitados no site e um captcha. */
const DO_TJ = [
  ['certidao_civel_tj_estadual', 'Cível'],
  ['certidao_fiscal_tj', 'Execução fiscal'],
  ['certidao_criminal_tj', 'Criminal'],
] as const;

export function oQueFalta(
  lista: readonly SituacaoCertidao[],
  /** Tipos de documento obrigatórios que ainda não têm arquivo. */
  semArquivo: readonly string[],
  anexadas: readonly ParaConferir[] = [],
): OQueFalta {
  const aMao: Falta[] = [];
  const deNovo: Falta[] = [];

  // A que veio e não olha tudo vem primeiro: é a que parece pronta e não está.
  const porSite = new Map<string, { nomes: string[]; porque: string }>();
  for (const c of lista) {
    if (!c.falta) continue;
    const grupo = porSite.get(c.falta.site) ?? { nomes: [], porque: motivoDaFalta(c.falta) };
    porSite.set(c.falta.site, { ...grupo, nomes: [...grupo.nomes, c.nome] });
  }
  for (const [site, { nomes, porque }] of porSite)
    aMao.push({ nome: juntarNomes(nomes), porque, site });

  for (const c of lista) {
    if (!c.falha || c.estado === 'anexada' || c.estado === 'limpa') continue;
    if (c.soNoSite)
      aMao.push({ nome: c.soNoSite, porque: c.falha, ...(c.site && { site: c.site }) });
    else deNovo.push({ nome: c.nome, porque: c.falha });
  }

  const tj = DO_TJ.filter(([tipo]) => semArquivo.includes(tipo)).map(([, nome]) => nome);
  if (tj.length)
    aMao.push({
      nome: `${juntarNomes(tj)} do Tribunal de Justiça`,
      porque: 'O tribunal só entrega no site dele.',
    });
  if (semArquivo.includes('serasa'))
    aMao.push({ nome: 'Serasa', porque: 'Ainda não sai sozinho.' });

  const conferir = anexadas
    .filter((c) => c.avisos.length > 0)
    .map((c) => ({ nome: c.nome, porque: c.avisos.join(' ') }));
  return { conferir, aMao, deNovo };
}
