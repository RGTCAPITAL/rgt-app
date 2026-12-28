import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * O número conectado hoje é o de teste da Meta: para um credor de verdade a
 * mensagem falha e fica gravada para sempre. Enquanto WHATSAPP_NUMERO_OFICIAL
 * não for ligado, o servidor recusa antes de gravar qualquer coisa.
 */
let perfil = 'comercial';
const gravou = vi.fn();

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth/roles', () => ({
  exigirPerfil: async () => ({ ok: true, userId: 'eu', role: perfil }),
}));
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => {
    gravou();
    // Parar aqui basta: o teste só quer saber se passou da trava.
    throw new Error('passou da trava');
  },
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (tabela: string) => {
      const linha =
        tabela === 'usuarios'
          ? { nome: 'Pessoa Exemplo' }
          : tabela === 'leads'
            ? {
                id: 'c1',
                nome: 'CREDORA EXEMPLO',
                telefone: '5582900000001',
                status: 'novo',
                numero_processo: '0000001-11.2020.8.02.0001',
              }
            : null;
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({ data: linha }),
        single: async () => ({ data: linha }),
      };
      return q;
    },
  }),
}));

const { dadosParaDisparo, dispararModelo } = await import('./disparo-actions');
const { mandaPeloNumeroDaRgt, numeroOficialLigado } = await import('@/lib/whatsapp/cloud-api');

const mandar = () =>
  dispararModelo({
    leadId: 'a1000000-0000-4000-8000-000000000001',
    destino: 'credor',
    nomeDestinatario: 'Credora Exemplo',
    telefone: '(82) 90000-0001',
  });
const conectadoNaTela = async () => {
  const r = await dadosParaDisparo('c1');
  return r.ok && r.dados.whatsappConectado;
};

beforeEach(() => {
  perfil = 'comercial';
  gravou.mockClear();
  vi.stubEnv('WHATSAPP_TOKEN', 'x');
  vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', '1');
  vi.stubEnv('WHATSAPP_NUMERO_OFICIAL', undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe('mandar pelo número da RGT', () => {
  it.each(['admin', 'gestao', 'comercial'])(
    '%s com o número de teste: recusa e não grava nada',
    async (p) => {
      perfil = p;
      expect(await conectadoNaTela()).toBe(false);
      expect(await mandar()).toEqual({
        ok: false,
        error: 'O número da RGT ainda não está conectado ao WhatsApp.',
      });
      expect(gravou).not.toHaveBeenCalled();
    },
  );

  it('com o número oficial ligado, volta a mandar', async () => {
    vi.stubEnv('WHATSAPP_NUMERO_OFICIAL', '1');
    expect(await conectadoNaTela()).toBe(true);
    await expect(mandar()).rejects.toThrow('passou da trava');
  });

  it('o parceiro externo continua como estava', async () => {
    perfil = 'broker';
    expect(await conectadoNaTela()).toBe(true);
    await expect(mandar()).rejects.toThrow('passou da trava');
  });

  it('sem as chaves da Meta ninguém manda, nem com a opção ligada', () => {
    vi.stubEnv('WHATSAPP_NUMERO_OFICIAL', '1');
    vi.stubEnv('WHATSAPP_TOKEN', '');
    expect(numeroOficialLigado()).toBe(false);
    for (const p of ['admin', 'broker', undefined]) expect(mandaPeloNumeroDaRgt(p)).toBe(false);
  });
});
