import { describe, expect, it } from 'vitest';

import type { BuscaGravada } from '@/lib/contato/telefone-para-ligar';
import { montarParaLigar } from './para-ligar';

const tel = (numero: string, doCredor = true) => ({
  numero,
  tipo: 'celular',
  whatsapp: true,
  doCredor,
});
const busca = (o: object = {}, busca_por = 'cpf') =>
  ({
    busca_por,
    encontrado: true,
    resultado: {
      cpf: '52998224725',
      obito: 'nao',
      telefones: [tel('82900000001'), tel('82900000002', false)],
      emails: [{ email: 'teste@exemplo.com', fontes: [] }],
      enderecos: ['Rua Inventada, 1'],
      parentes: [{ nome: 'Parente Inventado' }],
      ...o,
    },
  }) as unknown as BuscaGravada;
const leitura = {
  motivo_em_uma_frase: 'Precatório expedido.',
  gancho_para_ligacao: 'Já saiu.',
  pendencias: ['Confirmar que não vendeu.'],
};

describe('montarParaLigar', () => {
  it('leva o contato do credor e os avisos, sem CPF nem parente', () => {
    const r = montarParaLigar(busca(), leitura)!;
    expect(r.telefones.map((t) => t.numero)).toEqual(['82900000001']);
    expect(r).toMatchObject({ jaAchou: true, confirmar: leitura.pendencias, falta: null });
    expect(JSON.stringify(r)).not.toMatch(/52998224725|Parente/);
  });
  it('homônimo ou falecido: nenhum dado de contato vai, só o motivo', () => {
    for (const b of [busca({}, 'nome'), busca({ obito: 'sim' })]) {
      const r = montarParaLigar(b, leitura)!;
      expect([r.telefones, r.emails, r.enderecos]).toEqual([[], [], []]);
      expect(r.falta).toBeTruthy();
    }
  });
  it('credor cadastrado à mão, sem leitura nem busca: nada', () => {
    expect(montarParaLigar(undefined, undefined)).toBeNull();
  });
  it('busca antiga, sem endereço gravado', () => {
    expect(montarParaLigar(busca({ enderecos: undefined }), undefined)!.enderecos).toEqual([]);
  });
});
