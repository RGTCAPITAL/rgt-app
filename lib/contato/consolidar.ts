/**
 * Junta o que cada fonte devolveu num contato só, na ordem em que o
 * estagiário deve ligar, e decide se vale pagar a próxima fonte.
 *
 * Ordem pra ligar (decidida em 16/12/2026):
 *   confirmado em 2 fontes > WhatsApp 5★ > WhatsApp > celular 5★ > celular > fixo
 * Sempre o número do próprio credor antes do número de parente.
 */

import { idadeEm } from './normalizar';
import type {
  ContatoConsolidado,
  EmailConsolidado,
  Fonte,
  Obito,
  Parente,
  ResultadoFonte,
  TelefoneConsolidado,
} from './tipos';

export const IDADE_PRIORIDADE = 60;

/** Pontos pra ordenar; maior primeiro. Exportado pra tela explicar a ordem se precisar. */
export function pesoTelefone(t: TelefoneConsolidado): number {
  let p = 0;
  if (t.doCredor) p += 1000;
  if (t.confirmado) p += 500;
  if (t.whatsapp) p += 200;
  if (t.tipo === 'celular') p += 100;
  p += (t.estrelas ?? 0) * 10; // dentro do mesmo grupo, mais estrelas primeiro
  if (t.estrelas !== null && t.estrelas <= 2) p -= 150; // nota baixa da Credilink: provavelmente não é mais dele
  return p;
}

/** Óbito: basta uma fonte dizer "sim". "Não" só se alguém verificou e nenhuma disse sim. */
function juntarObito(rs: ResultadoFonte[]): { obito: Obito; data: string | null } {
  const sim = rs.find((r) => r.obito === 'sim');
  if (sim)
    return {
      obito: 'sim',
      data: rs.find((r) => r.obito === 'sim' && r.obitoData)?.obitoData ?? null,
    };
  return { obito: rs.some((r) => r.obito === 'nao') ? 'nao' : 'nao_verificado', data: null };
}

export function consolidar(resultados: ResultadoFonte[], hoje: string): ContatoConsolidado {
  const achados = resultados.filter((r) => r.encontrado);

  const porNumero = new Map<string, TelefoneConsolidado>();
  for (const r of achados) {
    for (const t of r.telefones) {
      const ja = porNumero.get(t.numero);
      if (!ja) {
        porNumero.set(t.numero, { ...t, fontes: [r.fonte], confirmado: false });
        continue;
      }
      if (!ja.fontes.includes(r.fonte)) ja.fontes.push(r.fonte);
      // Junta o melhor de cada fonte: WhatsApp de uma, estrelas da outra.
      ja.whatsapp =
        ja.whatsapp === true || t.whatsapp === true ? true : (ja.whatsapp ?? t.whatsapp);
      ja.estrelas = ja.estrelas ?? t.estrelas;
      ja.operadora = ja.operadora ?? t.operadora;
      if (t.doCredor && !ja.doCredor) {
        ja.doCredor = true;
        ja.deQuem = null;
      }
    }
  }
  const telefones = [...porNumero.values()];
  for (const t of telefones) t.confirmado = t.fontes.length >= 2;
  telefones.sort((a, b) => pesoTelefone(b) - pesoTelefone(a) || a.numero.localeCompare(b.numero));

  const porEmail = new Map<string, EmailConsolidado>();
  for (const r of achados) {
    for (const e of r.emails) {
      const ja = porEmail.get(e);
      if (!ja) porEmail.set(e, { email: e, fontes: [r.fonte] });
      else if (!ja.fontes.includes(r.fonte)) ja.fontes.push(r.fonte);
    }
  }
  const emails = [...porEmail.values()].sort((a, b) => b.fontes.length - a.fontes.length);

  const { obito, data } = juntarObito(achados);

  const dataNascimento = achados.find((r) => r.dataNascimento)?.dataNascimento ?? null;
  const idade = dataNascimento ? idadeEm(dataNascimento, hoje) : null;

  const enderecos = [...new Set(achados.flatMap((r) => r.enderecos ?? []))];

  const parentes: Parente[] = [];
  for (const r of achados) {
    for (const p of r.parentes) {
      const ja = parentes.find((x) => x.nome.toUpperCase() === p.nome.toUpperCase());
      if (!ja) parentes.push({ ...p });
      else {
        ja.grau = ja.grau ?? p.grau;
        if (p.obito === 'sim' || (p.obito === 'nao' && ja.obito === 'nao_verificado'))
          ja.obito = p.obito;
      }
    }
  }

  const nomes: Partial<Record<Fonte, string>> = {};
  for (const r of achados) if (r.nome) nomes[r.fonte] = r.nome;

  return {
    comContato: telefones.some((t) => t.doCredor) || emails.length > 0,
    telefones,
    emails,
    enderecos,
    obito,
    obitoData: data,
    dataNascimento,
    idade,
    idoso: idade !== null && idade >= IDADE_PRIORIDADE,
    parentes,
    fontes: [...new Set(resultados.map((r) => r.fonte))],
    nomes,
  };
}

export type RegraProximaFonte = {
  /** Valor do processo a partir do qual vale pagar outra fonte atrás de e-mail. Em aberto com o Renato. */
  valorAltoEmail: number;
};

/**
 * Depois da primeira fonte: vale pagar a próxima? Sim quando falta o que faz a
 * ligação dar certo — nenhum celular do credor com WhatsApp; ou processo de
 * valor alto sem e-mail. Credor falecido também: a conversa é com herdeiros,
 * e mais telefones de parentes ajudam.
 */
export function precisaOutraFonte(
  c: ContatoConsolidado,
  valorProcesso: number | null,
  regra: RegraProximaFonte,
): { precisa: boolean; motivo: string | null } {
  if (c.obito === 'sim')
    return { precisa: true, motivo: 'credor falecido: buscar contato dos herdeiros' };
  if (!c.telefones.some((t) => t.doCredor && t.tipo === 'celular' && t.whatsapp)) {
    return { precisa: true, motivo: 'nenhum celular do credor com WhatsApp' };
  }
  if (valorProcesso !== null && valorProcesso >= regra.valorAltoEmail && c.emails.length === 0) {
    return { precisa: true, motivo: 'processo de valor alto sem e-mail' };
  }
  return { precisa: false, motivo: null };
}
