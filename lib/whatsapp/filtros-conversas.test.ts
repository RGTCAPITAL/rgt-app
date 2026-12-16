import { describe, expect, it } from 'vitest';
import {
  aplicarFiltrosConversas,
  cabeNaVisao,
  casaBusca,
  contarVisoes,
  esperandoHaMs,
  iniciais,
  janelaDe,
  lerFiltrosConversas,
  maisAntigaEsperando,
  nomeLegivel,
  situacoesDe,
  tempoDesde,
  type ConversaFiltravel,
} from './filtros-conversas';

const AGORA = new Date('2026-12-16T15:00:00Z');
const MIN = 60_000;
const HORA = 60 * MIN;
const ha = (ms: number) => new Date(AGORA.getTime() - ms).toISOString();
const daqui = (ms: number) => new Date(AGORA.getTime() + ms).toISOString();

function conv(p: Partial<ConversaFiltravel> & { id: string }): ConversaFiltravel {
  return {
    status: 'aberta',
    bot_pausado: false,
    ultima_em: ha(HORA),
    ultima: { autor: 'contato' },
    telefone: '5582999990000',
    nome_perfil: null,
    janela_expira_em: daqui(20 * HORA),
    optout: false,
    lead: { nome: 'Credor Exemplo', dono_id: 'eu', status: 'em_contato', numero_processo: null },
    ...p,
  };
}

// Esperando a gente: humano no comando e a última palavra é da pessoa.
const esperando = conv({ id: 'a', bot_pausado: true, ultima_em: ha(30 * MIN) });
const esperandoAntiga = conv({ id: 'b', bot_pausado: true, ultima_em: ha(5 * HORA) });
const robo = conv({ id: 'c', ultima_em: ha(5 * MIN), ultima: { autor: 'bot' } });
const semDono = conv({
  id: 'd',
  ultima: { autor: 'humano' },
  bot_pausado: true,
  lead: {
    nome: 'MARIA DA SILVA',
    dono_id: null,
    status: 'novo',
    numero_processo: '0712345-88.2021.8.02.0001',
  },
});
const fora = conv({ id: 'e', lead: null, nome_perfil: 'joão', janela_expira_em: null });
const encerrada = conv({
  id: 'f',
  status: 'encerrada',
  optout: true,
  ultima_em: ha(3 * 24 * HORA),
});
const todas = [esperando, esperandoAntiga, robo, semDono, fora, encerrada];

describe('visões', () => {
  it('conta cada visão', () => {
    expect(contarVisoes(todas, 'eu')).toEqual({ esperando: 2, minhas: 4, 'sem-dono': 1, todas: 6 });
  });
  it('sem dono é só credor no CRM; número novo fica de fora', () => {
    expect(cabeNaVisao('sem-dono', fora, 'eu')).toBe(false);
    expect(cabeNaVisao('sem-dono', semDono, 'eu')).toBe(true);
  });
  it('minhas sem usuário não casa nada', () => {
    expect(cabeNaVisao('minhas', esperando, null)).toBe(false);
  });
});

describe('filtros', () => {
  const f = (q: Record<string, string>) => lerFiltrosConversas((k) => q[k]);

  it('lê padrões e ignora valor estranho', () => {
    const x = f({ visao: 'xyz', ordem: 'abc' });
    expect(x.visao).toBe('todas');
    expect(x.ordem).toBe('espera');
  });

  it('situação: robô, encerrada e pediu para sair', () => {
    expect([...situacoesDe(robo)]).toEqual(['robo']);
    expect(situacoesDe(encerrada)).toEqual(new Set(['optout', 'encerrada']));
    expect([...situacoesDe(semDono)]).toEqual(['andamento']);
    const r = aplicarFiltrosConversas(todas, f({ situacao: 'optout' }), 'eu', AGORA);
    expect(r.map((c) => c.id)).toEqual(['f']);
  });

  it('quem é: fora do CRM', () => {
    const r = aplicarFiltrosConversas(todas, f({ quem: 'fora' }), 'eu', AGORA);
    expect(r.map((c) => c.id)).toEqual(['e']);
  });

  it('janela: nunca aberta conta como fechada; menos de 2 h é fechando', () => {
    expect(janelaDe(fora, AGORA)).toBe('fechada');
    expect(janelaDe({ janela_expira_em: daqui(30 * MIN) }, AGORA)).toBe('fechando');
    expect(janelaDe(robo, AGORA)).toBe('aberta');
  });

  it('dono "sem" e etapa', () => {
    expect(
      aplicarFiltrosConversas(todas, f({ dono: 'sem' }), 'eu', AGORA).map((c) => c.id),
    ).toEqual(['d', 'e']);
    expect(
      aplicarFiltrosConversas(todas, f({ etapa: 'novo' }), 'eu', AGORA).map((c) => c.id),
    ).toEqual(['d']);
  });

  it('busca por nome sem acento, telefone e processo', () => {
    expect(casaBusca(fora, 'JOAO')).toBe(true);
    expect(casaBusca(semDono, '0712345')).toBe(true);
    expect(casaBusca(semDono, '99999')).toBe(true);
    expect(casaBusca(semDono, '12')).toBe(false);
  });
});

describe('ordem', () => {
  const f = (ordem?: string) => lerFiltrosConversas((k) => (k === 'ordem' ? ordem : null));
  it('padrão: esperando primeiro, mais recente em cima; encerrada no fim', () => {
    const ids = aplicarFiltrosConversas(todas, f(), 'eu', AGORA).map((c) => c.id);
    expect(ids.slice(0, 2)).toEqual(['a', 'b']);
    expect(ids.at(-1)).toBe('f');
  });
  it('esperando há mais tempo sobe a mais antiga', () => {
    const ids = aplicarFiltrosConversas(todas, f('antiga'), 'eu', AGORA).map((c) => c.id);
    expect(ids.slice(0, 2)).toEqual(['b', 'a']);
  });
  it('mais antiga esperando', () => {
    expect(maisAntigaEsperando(todas)?.id).toBe('b');
    expect(maisAntigaEsperando([robo])).toBeNull();
  });
});

describe('textos', () => {
  it('tempo desde', () => {
    expect(tempoDesde(ha(10_000), AGORA.getTime())).toBe('agora');
    expect(tempoDesde(ha(12 * MIN), AGORA.getTime())).toBe('12 min');
    expect(tempoDesde(ha(2.5 * HORA), AGORA.getTime())).toBe('2 h');
    expect(tempoDesde(ha(3 * 24 * HORA), AGORA.getTime())).toBe('3 d');
    expect(tempoDesde(ha(10 * 24 * HORA), AGORA.getTime())).toBe('06/12');
  });
  it('esperando há: só quando espera a gente', () => {
    expect(esperandoHaMs(esperando, AGORA.getTime())).toBe(30 * MIN);
    expect(esperandoHaMs(robo, AGORA.getTime())).toBeNull();
  });
  it('nome legível e iniciais', () => {
    expect(nomeLegivel('MARIA DA SILVA')).toBe('Maria da Silva');
    expect(nomeLegivel('joão')).toBe('João');
    expect(nomeLegivel('Dr. Carlos Menezes (advogado)')).toBe('Dr. Carlos Menezes (advogado)');
    expect(nomeLegivel('  ')).toBeNull();
    expect(iniciais('Dr. Carlos Menezes (advogado)')).toBe('CM');
    expect(iniciais('Maria da Silva')).toBe('MS');
    expect(iniciais(null)).toBe('?');
  });
});
