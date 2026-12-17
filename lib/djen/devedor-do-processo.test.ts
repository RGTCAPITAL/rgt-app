import { describe, expect, it } from 'vitest';
import { devedorDoProcesso, triarProcesso } from './coleta-diaria';
import type { Publicacao } from './types';

// Textos inventados no formato dos tribunais; nomes fictícios (repo público).
const pub = (texto: string, nomes: string[] = ['Fulano de Teste'], classe = 'Cumprimento') =>
  ({
    texto,
    siglaTribunal: 'TJXX',
    dataDisponibilizacao: '2026-12-03',
    processo: { cnj: '00000010120268000001' },
    orgao: { nome: 'Vara' },
    classe: { nome: classe },
    destinatarios: nomes.map((nome) => ({ nome, polo: 'A', mascarado: false })),
    advogados: [],
  }) as unknown as Publicacao;
const dev = (texto: string, nomes?: string[]) => devedorDoProcesso([pub(texto, nomes)]);

describe('devedorDoProcesso', () => {
  it('o timbre do tribunal não é o devedor', () => {
    expect(dev('ESTADO DO MARANHÃO PODER JUDICIÁRIO Vara Única. Expeça-se precatório.')).toBeNull();
    expect(dev('TRIBUNAL DE JUSTIÇA DO ESTADO DO CEARÁ Comarca de Teste. Intime-se.')).toBeNull();
  });

  it('prefeitura com rótulo é municipal, mesmo com o timbre do Estado antes', () => {
    const d = dev('ESTADO DO CEARÁ PODER JUDICIÁRIO REU: MUNICIPIO DE TESTE SENTENÇA Vistos');
    expect(d).toMatchObject({ classe: 'municipal', comprado: false });
  });

  it('com mais de um devedor, vale o que a RGT compra', () => {
    const d = dev('REU: MUNICIPIO DE TESTE, ESTADO DE SÃO PAULO ADVOGADO do(a) REU: X');
    expect(d).toMatchObject({ classe: 'estadual', nome: 'ESTADO DE SAO PAULO' });
  });

  it('reconhece "Estado da"', () => {
    expect(dev('Intime-se.', ['ESTADO DA BAHIA'])?.classe).toBe('estadual');
    expect(dev('EXECUTADO: ESTADO DA PARAIBA CERTIDÃO Certifico')?.nome).toBe('ESTADO DA PARAIBA');
  });

  it('citação do Estado no meio do texto continua valendo', () => {
    expect(dev('condenou o ESTADO DE ALAGOAS ao pagamento do valor')?.classe).toBe('estadual');
  });

  it('só o timbre não tira o processo do banco: entra sem devedor', () => {
    const t = triarProcesso([
      pub('ESTADO DO PIAUÍ PODER JUDICIÁRIO. Expeça-se o precatório em favor da parte.'),
    ]);
    expect(t).toMatchObject({ entra: true, processo: { ente_devedor_nome: null } });
  });
});
