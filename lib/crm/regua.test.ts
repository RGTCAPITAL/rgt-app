import { describe, expect, it } from 'vitest';
import { ETAPAS_FLUXO } from '@/lib/workflow';
import { checklistDaFase, FASES, type OperacaoDaFase } from './checklist-fase';
import { reguaDoCredor } from './regua';

const naEtapa = (etapa: string, precoAceito: boolean | null = true) => ({ etapa, precoAceito });
const nomeDaFase = (r: ReturnType<typeof reguaDoCredor>) =>
  r.fase === null ? null : FASES[r.fase]!.nome;

describe('reguaDoCredor', () => {
  it('antes da operação, tudo é Qualificar', () => {
    for (const status of ['novo', 'em_contato', 'qualificado', 'proposta_enviada'])
      expect(nomeDaFase(reguaDoCredor(status))).toBe('Qualificar');
    expect(reguaDoCredor('novo')).toMatchObject({ etapa: 'Novo', proxima: 'Em contato' });
    expect(reguaDoCredor('proposta_enviada')).toMatchObject({ proxima: 'Precificação' });
  });

  it('cada etapa da operação cai na sua fase', () => {
    expect(
      ETAPAS_FLUXO.filter((e) => e.value !== 'finalizada').map((e) => [
        e.label,
        nomeDaFase(reguaDoCredor('ganho', naEtapa(e.value, null))),
      ]),
    ).toEqual([
      ['Precificação', 'Proposta'],
      ['Aceite', 'Proposta'],
      ['DD Jurídica', 'Documentos'],
      ['DD Fiscal', 'Certidões'],
      ['Análise Investimento', 'Assinatura e pagamento'],
      ['Cartório', 'Assinatura e pagamento'],
      ['Pagamento', 'Assinatura e pagamento'],
    ]);
  });

  it('a etapa exata e a próxima continuam aparecendo', () => {
    expect(reguaDoCredor('ganho', naEtapa('cartorio'))).toMatchObject({
      etapa: 'Cartório',
      proxima: 'Pagamento',
      situacao: 'andando',
    });
    expect(reguaDoCredor('ganho', naEtapa('pagamento')).proxima).toBeNull();
  });

  it('operação que a pessoa não enxerga: vale o começo dela', () => {
    expect(reguaDoCredor('ganho')).toMatchObject({ etapa: 'Precificação', fase: 1 });
  });

  it('finalizada pinta as cinco', () => {
    expect(reguaDoCredor('ganho', naEtapa('finalizada'))).toMatchObject({
      etapa: 'Finalizada',
      fase: FASES.length - 1,
      situacao: 'finalizada',
    });
  });

  it('perdido e operação cancelada saem do caminho: sem barrinha', () => {
    expect(reguaDoCredor('perdido')).toMatchObject({ etapa: 'Perdido', fase: null });
    expect(reguaDoCredor('ganho', naEtapa('cancelada'))).toMatchObject({
      etapa: 'Operação cancelada',
      fase: null,
    });
  });

  it('o Hoje e as Conversas dizem a mesma fase do mesmo credor', () => {
    const operacao = (etapa_atual: string, preco_aceito: boolean | null): OperacaoDaFase => ({
      id: 'op',
      etapa_atual,
      tipo: 'precatorio',
      preco_proposto: 1000,
      preco_aceito,
      juridico_id: null,
      responsavel_atual_id: null,
      cartorio_em: null,
      cedente_estado_civil: null,
      cedente_data_nascimento: null,
      documentos: [],
      certidoesSemPapel: [],
      tarefasAbertas: [],
    });
    const emConversas = (status: string, op: OperacaoDaFase | null) => {
      const c = checklistDaFase({
        leadId: 'lead',
        nome: 'Ana Inventada',
        status,
        escrevemos: true,
        respondeu: true,
        dados: null,
        operacao: op,
        hojeIso: '2026-12-29',
      });
      return c?.situacao === 'andando' ? c.fase : null;
    };
    for (const status of ['novo', 'em_contato', 'qualificado', 'proposta_enviada'])
      expect(reguaDoCredor(status).fase).toBe(emConversas(status, null));
    for (const { value } of ETAPAS_FLUXO.filter((e) => e.value !== 'finalizada'))
      for (const aceito of [null, false, true])
        expect(reguaDoCredor('ganho', naEtapa(value, aceito)).fase, `${value} ${aceito}`).toBe(
          emConversas('ganho', operacao(value, aceito)),
        );
  });
});
