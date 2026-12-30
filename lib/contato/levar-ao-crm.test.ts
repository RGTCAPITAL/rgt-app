import { describe, expect, it } from 'vitest';

import { levarContatoAoCrm } from './levar-ao-crm';

type Lead = {
  id: string;
  telefone: string | null;
  cpf_cnpj: string | null;
  email?: string | null;
};

/** Banco falso: só o que levarContatoAoCrm usa. */
function banco(buscas: object[], leads: Lead[]) {
  const updates: { id: string; mudar: Record<string, string> }[] = [];
  const sb = {
    from(tabela: string) {
      let mudar: Record<string, string> | null = null;
      const q = {
        select: () => q,
        in: () => q,
        is: () => q,
        order: () => q,
        returns: () =>
          Promise.resolve({ data: tabela === 'contato_buscas' ? buscas : leads, error: null }),
        eq: (_c: string, v: string) => {
          if (mudar) {
            updates.push({ id: v, mudar });
            return Promise.resolve({ error: null });
          }
          return q;
        },
        maybeSingle: () => Promise.resolve({ data: { numero_processo: '123' } }),
        update: (m: Record<string, string>) => {
          mudar = m;
          return q;
        },
      };
      return q;
    },
  };
  return { sb: sb as never, updates };
}

const tel = (numero: string, doCredor: boolean) => ({ numero, doCredor });
const busca = (o: object) => ({
  prospeccao_id: 'p1',
  busca_por: 'cpf',
  encontrado: true,
  created_at: '2026-12-18',
  ...o,
  resultado: {
    obito: 'nao',
    cpf: '52998224725',
    telefones: [tel('11900000001', false), tel('11900000002', true)],
    ...((o as { resultado?: object }).resultado ?? {}),
  },
});

describe('levarContatoAoCrm', () => {
  it('achado pelo CPF: leva o 1º telefone do credor e o CPF', async () => {
    const { sb, updates } = banco([busca({})], [{ id: 'l1', telefone: null, cpf_cnpj: null }]);
    expect(await levarContatoAoCrm(sb, ['p1'])).toBe(1);
    expect(updates).toEqual([
      { id: 'l1', mudar: { telefone: '11900000002', cpf_cnpj: '52998224725' } },
    ]);
  });
  it('achado só pelo nome: não leva (pode ser homônimo)', async () => {
    const { sb, updates } = banco(
      [busca({ busca_por: 'nome' })],
      [{ id: 'l1', telefone: null, cpf_cnpj: null }],
    );
    expect(await levarContatoAoCrm(sb, ['p1'])).toBe(0);
    expect(updates).toEqual([]);
  });
  it('credor falecido: não leva', async () => {
    const { sb, updates } = banco(
      [busca({ resultado: { obito: 'sim' } })],
      [{ id: 'l1', telefone: null, cpf_cnpj: null }],
    );
    await levarContatoAoCrm(sb, ['p1']);
    expect(updates).toEqual([]);
  });
  it('não troca telefone nem CPF que alguém já pôs', async () => {
    const { sb, updates } = banco(
      [busca({})],
      [{ id: 'l1', telefone: '82999999999', cpf_cnpj: '1' }],
    );
    expect(await levarContatoAoCrm(sb, ['p1'])).toBe(0);
    expect(updates).toEqual([]);
  });
  it('só telefone de parente: não leva', async () => {
    const { sb, updates } = banco(
      [busca({ resultado: { telefones: [tel('11900000001', false)] } })],
      [{ id: 'l1', telefone: null, cpf_cnpj: null }],
    );
    await levarContatoAoCrm(sb, ['p1']);
    expect(updates).toEqual([]);
  });
  it('a busca mais nova vale (não achou agora, achou antes: não leva)', async () => {
    const { sb, updates } = banco(
      [busca({ encontrado: false, created_at: '2026-12-19' }), busca({})],
      [{ id: 'l1', telefone: null, cpf_cnpj: null }],
    );
    await levarContatoAoCrm(sb, ['p1']);
    expect(updates).toEqual([]);
  });
  describe('e-mail', () => {
    const comEmail = busca({ resultado: { emails: [{ email: 'a@x.com' }, { email: 'b@x.com' }] } });
    const lead = { id: 'l1', telefone: null, cpf_cnpj: null };

    it('vai junto com o telefone: o primeiro da busca', async () => {
      const { sb, updates } = banco([comEmail], [lead]);
      await levarContatoAoCrm(sb, ['p1']);
      expect(updates[0].mudar).toEqual({
        telefone: '11900000002',
        cpf_cnpj: '52998224725',
        email: 'a@x.com',
      });
    });
    it('não troca o que alguém já pôs', async () => {
      const { sb, updates } = banco([comEmail], [{ ...lead, email: 'certo@x.com' }]);
      await levarContatoAoCrm(sb, ['p1']);
      expect(updates[0].mudar).not.toHaveProperty('email');
    });
    it('quem mandou foi o parceiro externo: fica como sempre foi', async () => {
      const { sb, updates } = banco([comEmail], [lead]);
      await levarContatoAoCrm(sb, ['p1'], { email: false });
      expect(updates[0].mudar).toEqual({ telefone: '11900000002', cpf_cnpj: '52998224725' });
    });
  });
});
