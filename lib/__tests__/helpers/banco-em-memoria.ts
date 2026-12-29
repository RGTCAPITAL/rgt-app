import type { SupabaseClient } from '@supabase/supabase-js';

export type Linha = Record<string, unknown>;
type Acao = 'select' | 'update' | 'upsert';

/**
 * Banco de mentira para teste de unidade: só o que lib/cadastro usa. Cada
 * comando espera a sua vez e roda inteiro, como no Postgres: é o que deixa testar
 * dois cliques ao mesmo tempo.
 */
export class BancoEmMemoria {
  arquivos: Record<string, Uint8Array> = {};
  /** O erro de baixar um arquivo que não está em `arquivos`. Sem isto, ele não existe. */
  quedaDoStorage: { statusCode?: string } | null = null;
  /** O valor padrão das colunas de cada tabela, para linha nova. */
  padroes: Record<string, Linha> = {
    documento_leituras: { resultado: null, escaneado: false, erro: null, custo_usd: 0 },
  };
  gravacoes: { tabela: string; acao: Acao; campos: Linha }[] = [];
  /** Devolve o erro do comando, ou nada. Também serve para mexer no banco no meio. */
  noMeio: (c: {
    tabela: string;
    acao: Acao;
    colunas: string;
    campos: Linha;
  }) => { code: string; message: string } | void = () => {};

  constructor(public tabelas: Record<string, Linha[]>) {}

  /** @param ve  o que este login enxerga; sem isto, é a chave do servidor. */
  cliente(userId: string | null = null, ve?: (tabela: string, l: Linha) => boolean) {
    return {
      auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
      from: (tabela: string) => this.consulta(tabela, ve),
      storage: {
        from: () => ({
          download: async (caminho: string) => {
            const bytes = this.arquivos[caminho];
            return bytes
              ? { data: new Blob([bytes as BlobPart]), error: null }
              : { data: null, error: this.quedaDoStorage ?? { statusCode: '404' } };
          },
        }),
      },
    } as unknown as SupabaseClient;
  }

  private consulta(tabela: string, ve?: (tabela: string, l: Linha) => boolean) {
    const filtros: ((l: Linha) => boolean)[] = [];
    let acao: Acao = 'select';
    let colunas = '';
    let campos: Linha = {};
    let conflito = { onConflict: '', ignoreDuplicates: false };
    let faixa: [number, number] = [0, Infinity];

    const rodar = async () => {
      await Promise.resolve();
      const erro = this.noMeio({ tabela, acao, colunas, campos });
      if (erro) return { data: null, error: erro };
      const linhas = (this.tabelas[tabela] ??= []);
      if (acao !== 'select') this.gravacoes.push({ tabela, acao, campos });
      if (acao === 'upsert') {
        const unica = conflito.onConflict;
        const existe = linhas.find((l) => l[unica] === campos[unica]);
        if (existe && conflito.ignoreDuplicates) return { data: [], error: null };
        if (existe) return { data: [{ ...Object.assign(existe, campos) }], error: null };
        linhas.push({ ...this.padroes[tabela], ...campos });
        return { data: [{ ...campos }], error: null };
      }
      const alvo = linhas.filter((l) => (!ve || ve(tabela, l)) && filtros.every((f) => f(l)));
      if (acao === 'update') for (const l of alvo) Object.assign(l, campos);
      return { data: alvo.slice(faixa[0], faixa[1] + 1).map((l) => ({ ...l })), error: null };
    };
    const uma = async () => {
      const r = await rodar();
      return { ...r, data: r.data?.[0] ?? null };
    };
    const filtrar = (f: (l: Linha) => boolean) => (filtros.push(f), q);
    const q = {
      select: (c = '') => ((colunas = c), q),
      update: (c: Linha) => ((acao = 'update'), (campos = c), q),
      upsert: (c: Linha, o: { onConflict: string; ignoreDuplicates?: boolean }) => (
        (acao = 'upsert'),
        (campos = c),
        (conflito = { ignoreDuplicates: false, ...o }),
        q
      ),
      eq: (c: string, v: unknown) => filtrar((l) => l[c] === v),
      in: (c: string, v: unknown[]) => filtrar((l) => v.includes(l[c])),
      gte: (c: string, v: string) => filtrar((l) => Date.parse(String(l[c])) >= Date.parse(v)),
      order: () => q,
      limit: (n: number) => ((faixa = [0, n - 1]), q),
      range: (de: number, ate: number) => ((faixa = [de, ate]), q),
      returns: () => q,
      single: uma,
      maybeSingle: uma,
      then: (ok: (v: unknown) => unknown, ruim?: (e: unknown) => unknown) => rodar().then(ok, ruim),
    };
    return q;
  }
}
