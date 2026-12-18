import { describe, expect, it } from 'vitest';
import {
  ehDigitalizada,
  emIntervalos,
  escolherPaginas,
  limparPagina,
  ondeFicam,
  type Pagina,
} from './paginas';

const p = (pagina: number, texto = 'x'.repeat(250), imagem = false, arquivo = 1): Pagina => ({
  arquivo,
  pagina,
  texto,
  imagem,
});

it('tira o carimbo do tribunal e esconde o CPF', () => {
  expect(
    limparPagina(
      'Autor: FULANO, CPF 111.222.333-44\nAssinado eletronicamente por: SERVIDOR - 01/01/2024\nhttps://pje.x.jus.br/a?b=1 Número do documento: 2401  Num. 123 - Pág. 4',
    ),
  ).toBe('Autor: FULANO, CPF [CPF oculto]');
});

it('digitalizada: folha coberta por imagem, com pouco texto ou só leitura automática', () => {
  const m = { textLength: 1000, invisibleTextLength: 0, imageCoverage: 0.9 };
  expect(ehDigitalizada('', m)).toBe(true);
  expect(ehDigitalizada('x'.repeat(900), { ...m, invisibleTextLength: 950 })).toBe(true);
  expect(ehDigitalizada('x'.repeat(900), m)).toBe(false);
  // Certidão curta, sem imagem: é texto.
  expect(ehDigitalizada('Certifico.', { ...m, imageCoverage: 0 })).toBe(false);
});

describe('escolherPaginas', () => {
  it('cabe tudo: vai tudo, na ordem', () => {
    const l = [p(1), p(2, '', true), p(3)];
    expect(escolherPaginas(l)).toEqual({ dentro: l, fora: [] });
  });
  it('não cabe: ficam as pontas e o que decide, na ordem dos autos', () => {
    const l = Array.from({ length: 200 }, (_, i) =>
      p(i + 1, i === 99 ? `Escritura de CESSÃO do crédito ${'x'.repeat(225)}` : undefined),
    );
    const { dentro, fora } = escolherPaginas(l, 115 * 70);
    const n = dentro.map((x) => x.pagina);
    expect(n).toContain(1);
    expect(n).toContain(200);
    expect(n).toContain(100);
    expect(n).toEqual([...n].sort((a, b) => a - b));
    expect(dentro.length + fora.length).toBe(200);
    expect(fora.length).toBeGreaterThan(100);
  });
  it('respeita o máximo de folhas digitalizadas', () => {
    const l = Array.from({ length: 10 }, (_, i) => p(i + 1, '', true));
    expect(escolherPaginas(l, 1e6, 4).dentro).toHaveLength(4);
  });
});

it('diz onde ficam as páginas', () => {
  expect(emIntervalos([3, 4, 5, 7, 1])).toBe('1, 3 a 5, 7');
  expect(ondeFicam([p(1), p(2)], 1)).toBe('páginas 1 a 2');
  expect(ondeFicam([p(1), p(9, '', false, 2)], 2)).toBe(
    'arquivo 1: páginas 1; arquivo 2: páginas 9',
  );
});
