import { describe, expect, it } from 'vitest';
import { tarefasDaTela } from './da-tela';

const EU = 'usuario-eu';
const paraMim = { id: '1', destinatario_id: EU, destinatario_perfil: null };
const paraOutro = { id: '2', destinatario_id: 'usuario-ana', destinatario_perfil: null };
const paraGestao = { id: '3', destinatario_id: null, destinatario_perfil: 'gestao' };

describe('tarefasDaTela', () => {
  it('mostra as da pessoa e as do perfil dela', () => {
    const todas = [paraMim, paraOutro, paraGestao];
    expect(tarefasDaTela({ todas, userId: EU, perfil: 'gestao', comFiltro: false })).toEqual([
      paraMim,
      paraGestao,
    ]);
    expect(tarefasDaTela({ todas, userId: EU, perfil: 'juridico', comFiltro: false })).toEqual([
      paraMim,
    ]);
  });

  it('sem nenhuma da pessoa: os outros perfis veem todas, o jurídico vê vazio', () => {
    const todas = [paraOutro];
    for (const perfil of ['admin', 'gestao', 'broker', 'comercial', '']) {
      expect(tarefasDaTela({ todas, userId: EU, perfil, comFiltro: false })).toEqual(todas);
    }
    expect(tarefasDaTela({ todas, userId: EU, perfil: 'juridico', comFiltro: false })).toEqual([]);
  });

  it('com filtro de situação, ninguém cai nas dos outros', () => {
    const p = { todas: [paraOutro], userId: EU, comFiltro: true };
    expect(tarefasDaTela({ ...p, perfil: 'gestao' })).toEqual([]);
    expect(tarefasDaTela({ ...p, perfil: 'juridico' })).toEqual([]);
  });
});
