import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { cpfNaJudit } from './buscar';

// CPFs e nomes fictícios (repo público).
const CPF = '52998224725';
const banco = (parties: unknown[]) => {
  const q = {
    select: () => q,
    eq: () => q,
    order: () => q,
    limit: async () => ({
      data: [{ payload_bruto: { page_data: [{ response_data: { parties } }] } }],
    }),
  };
  return { from: () => q } as unknown as SupabaseClient;
};
const parte = (side: string, person_type: string, name = 'Maria de Teste Silva') => ({
  side,
  person_type,
  name,
  main_document: CPF,
});
const achar = (p: unknown) => cpfNaJudit(banco([p]), '0', 'Maria de Teste Silva');

describe('cpfNaJudit', () => {
  it('credor do lado ativo', async () => {
    expect(await achar(parte('Active', 'EXEQUENTE'))).toBe(CPF);
  });
  it('recurso do Estado: o credor é o agravado, do lado passivo', async () => {
    expect(await achar(parte('Passive', 'AGRAVADO'))).toBe(CPF);
  });
  it('do lado ativo também não aceita advogado, representante nem perito', async () => {
    for (const papel of [
      'ADVOGADO',
      'Advogada',
      'REPRESENTANTE',
      'PROCURADOR',
      'CURADOR',
      'PERITO',
    ])
      expect(await achar(parte('Active', papel))).toBeNull();
    expect(await achar(parte('', 'ADVOGADO'))).toBeNull();
  });
  it('advogado com o papel em inglês, e defensor, também não', async () => {
    for (const papel of ['LAWYER', 'Attorney', 'DEFENSOR PÚBLICO'])
      expect(await achar(parte('Active', papel))).toBeNull();
  });
  it('dois homônimos com CPFs diferentes: não escolhe um', async () => {
    const um = parte('Active', 'EXEQUENTE');
    const sb = banco([um, { ...um, main_document: '11144477735' }]);
    expect(await cpfNaJudit(sb, '0', 'Maria de Teste Silva')).toBeNull();
    expect(await cpfNaJudit(banco([um, { ...um }]), '0', 'Maria de Teste Silva')).toBe(CPF);
  });
  it('duas pessoas de nome parecido (irmãs): não escolhe uma', async () => {
    const outra = {
      ...parte('Active', 'AUTOR', 'Maria Ana de Teste Silva'),
      main_document: '11144477735',
    };
    const irma = parte('Active', 'AUTOR', 'Maria Jose de Teste Silva');
    expect(await cpfNaJudit(banco([outra, irma]), '0', 'Maria de Teste Silva')).toBeNull();
    expect(await cpfNaJudit(banco([irma]), '0', 'Maria de Teste Silva')).toBe(CPF);
  });
  it('do lado passivo não aceita outro nome, advogado nem réu', async () => {
    expect(await achar(parte('Passive', 'AGRAVADO', 'Maria de Teste Souza'))).toBeNull();
    expect(await achar(parte('Passive', 'ADVOGADO'))).toBeNull();
    expect(await achar(parte('Passive', 'EXECUTADO'))).toBeNull();
  });
});
