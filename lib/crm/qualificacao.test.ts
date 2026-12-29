import { describe, expect, it } from 'vitest';
import { CAMPOS_OBRIGATORIOS, coletaCompleta } from '@/lib/whatsapp/robo/schema';
import { comResposta, escolhida, perguntasDoCredor, statusPelaResposta } from './qualificacao';

const pergunta = (campo: string, p: ReturnType<typeof perguntasDoCredor>) =>
  p.find((x) => x.campo === campo)!;

describe('perguntas', () => {
  it('são as mesmas que o robô é obrigado a fazer', () => {
    const campos = perguntasDoCredor(null, 'novo').map((p) => p.campo);
    expect([...campos].sort()).toEqual([...CAMPOS_OBRIGATORIOS].sort());
  });

  it('respondidas todas, a coleta do robô também está completa', () => {
    let dados = comResposta(null, 'estado_civil', 'casado');
    for (const p of perguntasDoCredor(null, 'novo'))
      dados = comResposta(dados, p.campo, p.opcoes[0]!.valor);
    expect(coletaCompleta(dados!)).toBe(true);
    expect(perguntasDoCredor(dados, 'novo').every((p) => escolhida(p) !== null)).toBe(true);
  });

  it('“não vendeu” é resposta, não falta de resposta', () => {
    const p = perguntasDoCredor(comResposta(null, 'cessao_anterior', false), 'novo');
    expect(pergunta('cessao_anterior', p)).toMatchObject({ resposta: false });
    expect(escolhida(pergunta('cessao_anterior', p))?.dito).toBe('Não vendeu para outra empresa');
  });
});

describe('gravar resposta', () => {
  it('troca só o campo respondido e guarda o que o robô já sabia', () => {
    const antes = { ...comResposta(null, 'estado_civil', 'casado')!, motivo_da_venda: 'reforma' };
    expect(comResposta(antes, 'cessao_anterior', true)).toEqual({
      ...antes,
      cessao_anterior: true,
    });
  });

  it('null desfaz', () => {
    const antes = comResposta(null, 'estado_civil', 'casado');
    expect(comResposta(antes, 'estado_civil', null)?.estado_civil).toBeNull();
  });

  it.each([
    ['motivo_da_venda', 'qualquer texto'],
    ['estado_civil', 'enrolado'],
    ['cessao_anterior', 'true'],
    ['__proto__', true],
    ['interesse_em_vender', undefined],
  ])('recusa %s = %j', (campo, valor) => {
    expect(comResposta(null, campo, valor)).toBeNull();
  });
});

describe('etapa do CRM', () => {
  it.each([
    ['interesse_em_vender', 'sim', 'novo', 'qualificado'],
    ['interesse_em_vender', 'sim', 'em_contato', 'qualificado'],
    ['interesse_em_vender', 'sim', 'proposta_enviada', null],
    ['interesse_em_vender', 'talvez', 'qualificado', 'em_contato'],
    ['interesse_em_vender', null, 'qualificado', 'em_contato'],
    ['interesse_em_vender', 'nao', 'em_contato', null],
    ['cessao_anterior', true, 'qualificado', null],
  ])('%s = %j em %s: %j', (campo, valor, status, esperado) => {
    expect(statusPelaResposta(campo, valor, status)).toBe(esperado);
  });
});
