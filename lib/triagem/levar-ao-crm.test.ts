import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import { devedorEValor } from './devedor-e-valor';
import { levarLeituraAoCrm } from './levar-ao-crm';

const SP = 'ESTADO DE SAO PAULO';
const INSS = 'Instituto Nacional do Seguro Social - INSS';

describe('devedorEValor', () => {
  it('outro devedor: vale o da leitura', () => {
    expect(
      devedorEValor(
        { ente_devedor_nome: SP, valor_face: null },
        { devedor: INSS, valor_do_credor: 191_475.6 },
      ),
    ).toEqual({ devedor: INSS, valor: 191_475.6, valorDoTexto: true });
  });
  it('mesmo devedor escrito de outro jeito: fica o do cadastro', () => {
    const doCadastro = 'INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS';
    for (const lido of [
      INSS,
      'Instituto Nacional do Seguro Social (INSS)',
      'INSS (autarquia federal)',
      'INSS - Instituto Nacional do Seguro Social',
    ])
      expect(
        devedorEValor(
          { ente_devedor_nome: doCadastro, valor_face: null },
          { devedor: lido, valor_do_credor: 0 },
        ).devedor,
      ).toBe(doCadastro);
  });
  it('sem leitura, ou leitura sem devedor e valor: nada muda', () => {
    const c = { ente_devedor_nome: SP, valor_face: null };
    const igual = { devedor: SP, valor: null, valorDoTexto: false };
    expect(devedorEValor(c, undefined)).toEqual(igual);
    expect(devedorEValor(c, { devedor: ' ', valor_do_credor: 0 })).toEqual(igual);
  });
  it('valor do cadastro manda', () => {
    expect(
      devedorEValor(
        { ente_devedor_nome: null, valor_face: 90_000 },
        { devedor: INSS, valor_do_credor: 120_000 },
      ),
    ).toEqual({ devedor: INSS, valor: 90_000, valorDoTexto: false });
  });
});

type Lead = { ente_devedor: string | null; valor_processo: number | null };

/** Banco falso: guarda o que seria gravado no CRM. */
function banco(leituras: object[], lead: Lead | null) {
  const updates: object[] = [];
  const sb = {
    from(tabela: string) {
      const q = {
        select: () => q,
        in: () => q,
        not: () => q,
        order: () => q,
        range: () => Promise.resolve({ data: leituras, error: null }),
        eq: () => q,
        maybeSingle: () => Promise.resolve({ data: lead, error: null }),
        update: (mudar: object) => ({
          eq: (_c: string, id: string) => {
            updates.push({ tabela, id, mudar });
            return Promise.resolve({ error: null });
          },
        }),
      };
      return q;
    },
  };
  return { sb: sb as unknown as SupabaseClient, updates };
}

const leitura = (devedor: string, valor_do_credor: number, lead_id: string | null = 'l1') => ({
  prospeccao_id: 'p1',
  resultado: { devedor, valor_do_credor },
  processo: { lead_id, ente_devedor_nome: SP, valor_face: null },
});

describe('levarLeituraAoCrm', () => {
  it('corrige devedor e valor do cartão recém-criado, pela leitura mais nova', async () => {
    const { sb, updates } = banco([leitura(INSS, 191_475.6), leitura('União Federal', 1)], {
      ente_devedor: SP,
      valor_processo: null,
    });
    expect(await levarLeituraAoCrm(sb, ['p1'])).toBe(1);
    expect(updates).toEqual([
      {
        tabela: 'leads',
        id: 'l1',
        mudar: { ente_devedor: INSS, valor_processo: 191_475.6 },
      },
    ]);
  });
  it('não troca o que alguém já editou', async () => {
    const { sb, updates } = banco([leitura(INSS, 191_475.6)], {
      ente_devedor: 'União',
      valor_processo: 200_000,
    });
    expect(await levarLeituraAoCrm(sb, ['p1'])).toBe(0);
    expect(updates).toEqual([]);
  });
  it('sem leitura, ou processo que não virou credor: nada a fazer', async () => {
    const lead = { ente_devedor: SP, valor_processo: null };
    for (const ls of [[], [leitura(INSS, 1, null)]]) {
      const { sb, updates } = banco(ls, lead);
      expect(await levarLeituraAoCrm(sb, ['p1'])).toBe(0);
      expect(updates).toEqual([]);
    }
  });
});
