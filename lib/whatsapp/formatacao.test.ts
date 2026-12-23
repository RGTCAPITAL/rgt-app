import { describe, expect, it } from 'vitest';
import { partesWhatsApp } from './formatacao';

describe('partesWhatsApp', () => {
  it('texto vazio não tem partes', () => {
    expect(partesWhatsApp('')).toEqual([]);
  });

  it('texto sem asterisco fica inteiro, normal', () => {
    expect(partesWhatsApp('Olá, tudo bem?')).toEqual([{ texto: 'Olá, tudo bem?', negrito: false }]);
  });

  it('a linha inteira em negrito', () => {
    expect(partesWhatsApp('*Nossa proposta: R$ 1.000,00*')).toEqual([
      { texto: 'Nossa proposta: R$ 1.000,00', negrito: true },
    ]);
  });

  it('rótulo em negrito e o resto normal', () => {
    expect(partesWhatsApp('*Processo:* 0000000-00.0000.0.00.0000')).toEqual([
      { texto: 'Processo:', negrito: true },
      { texto: ' 0000000-00.0000.0.00.0000', negrito: false },
    ]);
  });

  it('negrito no meio da frase', () => {
    expect(partesWhatsApp('Oi, *Fulano de Teste*, tudo bem?')).toEqual([
      { texto: 'Oi, ', negrito: false },
      { texto: 'Fulano de Teste', negrito: true },
      { texto: ', tudo bem?', negrito: false },
    ]);
  });

  it('asterisco entre números não vira negrito', () => {
    expect(partesWhatsApp('2*3*4')).toEqual([{ texto: '2*3*4', negrito: false }]);
  });

  it('asterisco colado em letra depois do fechamento não vira negrito', () => {
    expect(partesWhatsApp('*a*b')).toEqual([{ texto: '*a*b', negrito: false }]);
  });

  it('asterisco solto fica literal', () => {
    expect(partesWhatsApp('* solto')).toEqual([{ texto: '* solto', negrito: false }]);
    expect(partesWhatsApp('preço *')).toEqual([{ texto: 'preço *', negrito: false }]);
    expect(partesWhatsApp('*')).toEqual([{ texto: '*', negrito: false }]);
    expect(partesWhatsApp('**')).toEqual([{ texto: '**', negrito: false }]);
  });

  it('conteúdo que começa ou termina com espaço não vira negrito', () => {
    expect(partesWhatsApp('* a*')).toEqual([{ texto: '* a*', negrito: false }]);
    expect(partesWhatsApp('*a *')).toEqual([{ texto: '*a *', negrito: false }]);
  });

  it('negrito não atravessa quebra de linha', () => {
    expect(partesWhatsApp('*linha um\nlinha dois*')).toEqual([
      { texto: '*linha um\nlinha dois*', negrito: false },
    ]);
  });

  it('várias linhas, cada uma com seu negrito', () => {
    const texto = '*Credor:* Maria de Teste\n\n*Valor líquido a receber: R$ 12.345,67*';
    expect(partesWhatsApp(texto)).toEqual([
      { texto: 'Credor:', negrito: true },
      { texto: ' Maria de Teste\n\n', negrito: false },
      { texto: 'Valor líquido a receber: R$ 12.345,67', negrito: true },
    ]);
  });

  it('abre depois de pontuação e fecha antes de pontuação', () => {
    expect(partesWhatsApp('(*importante*).')).toEqual([
      { texto: '(', negrito: false },
      { texto: 'importante', negrito: true },
      { texto: ').', negrito: false },
    ]);
  });

  it('juntando as partes, só os asteriscos do negrito somem', () => {
    const texto = '*RGT — Proposta*\n*Processo:* 123 · 2*3 = 6';
    const junto = partesWhatsApp(texto)
      .map((p) => p.texto)
      .join('');
    expect(junto).toBe('RGT — Proposta\nProcesso: 123 · 2*3 = 6');
  });
});
