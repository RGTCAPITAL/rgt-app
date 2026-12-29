import { describe, expect, it } from 'vitest';
import { faixaDe } from './faixa';
import type { SituacaoIA } from './situacao';

const LIMITE = 'O limite de leituras de hoje acabou.';
const situacao = (s: Partial<SituacaoIA> = {}): SituacaoIA => ({
  temArquivo: true,
  novos: 0,
  lendo: 0,
  prontos: 0,
  limite: null,
  ...s,
});
const faixa = (
  s: Partial<SituacaoIA> | null,
  e: Partial<Omit<Parameters<typeof faixaDe>[0], 'situacao'>> = {},
) =>
  faixaDe({
    situacao: s && situacao(s),
    pessoaFisica: true,
    esperando: false,
    erro: null,
    aSalvar: false,
    resultado: null,
    recebeu: false,
    ...e,
  });

describe('a faixa "Preencher com IA"', () => {
  it('não aparece sem IA, para pessoa jurídica ou sem arquivo', () => {
    expect(faixa(null)).toBeNull();
    expect(faixa({ novos: 1 }, { pessoaFisica: false })).toBeNull();
    expect(faixa({ temArquivo: false })).toBeNull();
    // Apagaram o arquivo depois de preencher: ainda há o que salvar.
    expect(faixa({ temArquivo: false }, { aSalvar: true })).toMatchObject({
      salvar: true,
      ler: null,
    });
  });

  it('parada: diz quantos arquivos e oferece o botão', () => {
    expect(faixa({ novos: 3 })).toMatchObject({ texto: '3 arquivos para ler', ler: 'novos' });
    expect(faixa({ novos: 1 })?.texto).toBe('1 arquivo para ler');
    expect(faixa({ prontos: 1 })).toMatchObject({ texto: '1 arquivo lido', ler: 'novos' });
    expect(faixa({ prontos: 2 })?.texto).toBe('2 arquivos lidos');
  });

  it('todos os arquivos falharam: diz isso ao abrir, sem faixa em branco', () => {
    expect(faixa({})).toMatchObject({ texto: 'Não deu para ler. Envie outra foto.', ler: 'novos' });
  });

  it('lendo: sem botão de ler, e dá para salvar o que já veio', () => {
    expect(faixa({ lendo: 2 }, { esperando: true })).toMatchObject({
      texto: 'Lendo 2 arquivos…',
      lendo: true,
      ler: null,
      salvar: false,
    });
    expect(faixa({}, { esperando: true, aSalvar: true })).toMatchObject({
      texto: 'Lendo…',
      salvar: true,
    });
  });

  it('preencheu: "Confira e salve.", e o botão de ler só volta se houver o que ler', () => {
    const e = { aSalvar: true, recebeu: true };
    expect(faixa({ prontos: 3 }, e)).toMatchObject({
      texto: 'Confira e salve.',
      ler: null,
      salvar: true,
    });
    expect(faixa({ prontos: 3, novos: 2 }, e)?.ler).toBe('novos');
  });

  it('não preencheu nada: diz se há algo para ver', () => {
    expect(faixa({ prontos: 1 }, { resultado: 'nada' })?.texto).toBe('Nada novo para preencher.');
    expect(faixa({ prontos: 1 }, { resultado: 'achados' })?.texto).toBe('Veja o que a IA achou.');
    expect(faixa({ prontos: 1 }, { resultado: 'avisos' })?.texto).toBe(
      'Nada preenchido. Veja o aviso.',
    );
    // Chegou arquivo depois: isso é o que importa.
    expect(faixa({ novos: 1 }, { resultado: 'nada' })?.texto).toBe('1 arquivo para ler');
  });

  it('erro: diz qual foi e deixa tentar de novo', () => {
    const e = { erro: 'Não deu para ver a leitura. Tente de novo.' };
    expect(faixa({ prontos: 1 }, e)).toMatchObject({ texto: e.erro, alerta: true, ler: 'novos' });
    expect(faixa({ prontos: 1 }, { ...e, aSalvar: true })).toMatchObject({
      ler: 'novos',
      salvar: true,
    });
  });

  it('limite do dia: avisa, e ainda traz o que já foi lido', () => {
    const s = { novos: 2, limite: LIMITE };
    expect(faixa(s)).toMatchObject({ texto: LIMITE, alerta: true, ler: null });
    expect(faixa({ ...s, prontos: 1 })?.ler).toBe('lidos');
    expect(faixa({ ...s, prontos: 1 }, { recebeu: true })?.ler).toBeNull();
    expect(faixa(s, { aSalvar: true })).toMatchObject({
      texto: 'Confira e salve.',
      nota: LIMITE,
      ler: null,
    });
  });
});
