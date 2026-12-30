import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { soltarCertidoesDoCpfAntigo } from './cpf-mudou';
import { SEM_CADASTRO } from './tipos';

vi.mock('server-only', () => ({}));

type Linha = Record<string, unknown>;

/** Só o que esta função usa: ler com `in`, e mudar com `eq` e `neq`. */
function bancoFalso(tabelas: Record<string, Linha[]>) {
  const from = (tabela: string) => {
    let campos: Linha | null = null;
    const filtros: ((l: Linha) => boolean)[] = [];
    const q = {
      select: () => q,
      returns: () => q,
      update: (c: Linha) => ((campos = c), q),
      eq: (k: string, v: unknown) => (filtros.push((l) => l[k] === v), q),
      neq: (k: string, v: unknown) => (filtros.push((l) => l[k] !== v), q),
      in: (k: string, v: unknown[]) => (filtros.push((l) => v.includes(l[k])), q),
      then: (ok: (r: { data: Linha[]; error: null }) => unknown) => {
        const data = tabelas[tabela].filter((l) => filtros.every((f) => f(l)));
        if (campos) data.forEach((l) => Object.assign(l, campos));
        return Promise.resolve({ data, error: null }).then(ok);
      },
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

describe('o CPF do credor foi corrigido', () => {
  it('nada do CPF antigo volta: nem a que veio, nem a que falhou', async () => {
    const consulta = { operacao_id: 'op-1', resultado: null, erro: null };
    const certidao_consultas: Linha[] = [
      { ...consulta, id: 'veio', status: 'pronta', resultado: 'limpa', uid: 'u-1' },
      { ...consulta, id: 'nao-conhecia', status: 'falhou', uid: null, erro: SEM_CADASTRO },
      // Paga e não chegou a tempo: o próximo clique reabriria o pedido antigo.
      { ...consulta, id: 'demorou', status: 'falhou', uid: 'u-2', erro: 'Demorou.' },
      { ...consulta, id: 'de-outra', operacao_id: 'op-2', status: 'pronta', uid: 'u-3' },
    ];
    const sb = bancoFalso({ documentos: [], certidao_consultas });

    expect(await soltarCertidoesDoCpfAntigo('op-1', sb)).toBe(1);
    for (const l of certidao_consultas.slice(0, 3))
      expect(l).toMatchObject({
        status: 'falhou',
        resultado: null,
        uid: null,
        erro: 'O CPF do credor mudou. Puxe de novo.',
      });
    expect(certidao_consultas[3]).toMatchObject({ status: 'pronta', uid: 'u-3' });
  });
});
