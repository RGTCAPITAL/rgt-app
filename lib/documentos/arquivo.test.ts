import { describe, expect, it } from 'vitest';
import {
  MAX_BYTES_DOCUMENTO,
  caminhoDocumento,
  caminhoEhDoDocumento,
  caminhoRascunho,
  erroDeTamanho,
  extensaoDoNome,
  lerInicio,
  rascunhoEhDoUsuario,
  tipoPelosBytes,
} from './arquivo';

const bytes = (...partes: (number[] | string)[]) =>
  new Uint8Array(
    partes.flatMap((p) => (typeof p === 'string' ? [...new TextEncoder().encode(p)] : p)),
  );

const OP = '0b7c6a52-3f1e-4c8a-9d2b-5e6f7a8b9c0d';
const USER = 'a1b2c3d4-e5f6-4789-8abc-def012345678';

describe('tipoPelosBytes', () => {
  it('PDF, JPEG e PNG pelos bytes do começo', () => {
    expect(tipoPelosBytes(bytes('%PDF-1.7\n%âãÏÓ'))).toBe('application/pdf');
    expect(tipoPelosBytes(bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]))).toBe('image/jpeg');
    expect(tipoPelosBytes(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      'image/png',
    );
  });

  it('texto renomeado para .pdf não passa', () => {
    expect(tipoPelosBytes(bytes('Ofício requisitório nº 123'))).toBeNull();
    expect(tipoPelosBytes(bytes('PDF-1.4 quase'))).toBeNull();
  });

  it('DOCX (zip), GIF e arquivo vazio não passam', () => {
    expect(tipoPelosBytes(bytes([0x50, 0x4b, 0x03, 0x04]))).toBeNull();
    expect(tipoPelosBytes(bytes('GIF89a'))).toBeNull();
    expect(tipoPelosBytes(new Uint8Array())).toBeNull();
  });

  it('assinatura cortada não engana', () => {
    expect(tipoPelosBytes(bytes([0xff, 0xd8]))).toBeNull();
    expect(tipoPelosBytes(bytes([0x89, 0x50, 0x4e]))).toBeNull();
    expect(tipoPelosBytes(bytes('%PDF'))).toBeNull();
  });

  it('PDF com lixo antes do cabeçalho passa, até o byte 1024', () => {
    expect(tipoPelosBytes(bytes([0xef, 0xbb, 0xbf], '%PDF-1.4'))).toBe('application/pdf');
    expect(tipoPelosBytes(bytes(' '.repeat(1019), '%PDF-'))).toBe('application/pdf');
    expect(tipoPelosBytes(bytes(' '.repeat(1020), '%PDF-'))).toBeNull();
  });
});

describe('erroDeTamanho', () => {
  it('dentro do limite: sem erro', () => {
    expect(erroDeTamanho(900 * 1024)).toBeNull();
    expect(erroDeTamanho(MAX_BYTES_DOCUMENTO)).toBeNull();
  });

  it('acima de 20 MB: diz o tamanho e o limite', () => {
    expect(erroDeTamanho(23.4 * 1024 * 1024)).toBe('O arquivo tem 23,4 MB; o limite é 20 MB.');
    // 20,04 MB não pode aparecer como "20 MB".
    expect(erroDeTamanho(MAX_BYTES_DOCUMENTO + 40_000)).toBe(
      'O arquivo tem 20,1 MB; o limite é 20 MB.',
    );
  });

  it('outro limite (ofício: 10 MB)', () => {
    expect(erroDeTamanho(12 * 1024 * 1024, 10 * 1024 * 1024)).toBe(
      'O arquivo tem 12 MB; o limite é 10 MB.',
    );
  });

  it('vazio', () => {
    expect(erroDeTamanho(0)).toBe('O arquivo está vazio.');
    expect(erroDeTamanho(Number.NaN)).toBe('O arquivo está vazio.');
  });
});

describe('caminhos', () => {
  it('extensão limpa', () => {
    expect(extensaoDoNome('Ofício.PDF')).toBe('pdf');
    expect(extensaoDoNome('foto.final.jpeg')).toBe('jpeg');
    expect(extensaoDoNome('sem-extensao')).toBe('bin');
    expect(extensaoDoNome('truque.pdf/../x')).toBe('bin');
  });

  it('documento: mesmo formato de antes e só vale para a operação e o tipo', () => {
    const c = caminhoDocumento(OP, 'escritura_cessao', 'Escritura.pdf', 1766300000000);
    expect(c).toBe(`${OP}/escritura_cessao_1766300000000.pdf`);
    expect(caminhoEhDoDocumento(c, OP, 'escritura_cessao')).toBe(true);
    expect(caminhoEhDoDocumento(c, OP, 'rg')).toBe(false);
    expect(caminhoEhDoDocumento(c, USER, 'escritura_cessao')).toBe(false);
    expect(
      caminhoEhDoDocumento(`${OP}/escritura_cessao_1/../../x.pdf`, OP, 'escritura_cessao'),
    ).toBe(false);
  });

  it('rascunho do ofício: só o da própria pessoa', () => {
    const id = '1f0e2d3c-4b5a-4968-8776-655443322110';
    const c = caminhoRascunho(USER, id);
    expect(c).toBe(`rascunhos/${USER}/${id}.pdf`);
    expect(rascunhoEhDoUsuario(c, USER)).toBe(true);
    expect(rascunhoEhDoUsuario(c, OP)).toBe(false);
    expect(rascunhoEhDoUsuario(`${OP}/rg_1.pdf`, USER)).toBe(false);
    expect(rascunhoEhDoUsuario(`rascunhos/${USER}/../${OP}/rg_1.pdf`, USER)).toBe(false);
  });
});

describe('lerInicio', () => {
  const fluxo = (...pedacos: Uint8Array[]) => {
    let cancelado = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        const p = pedacos.shift();
        if (p) c.enqueue(p);
        else c.close();
      },
      cancel() {
        cancelado = true;
      },
    });
    return { stream, cancelado: () => cancelado };
  };

  it('junta pedaços até o tamanho pedido e larga o resto', async () => {
    const f = fluxo(bytes('%P'), bytes('DF-1.7'), bytes('resto que não precisa'));
    const inicio = await lerInicio(f.stream, 5);
    expect(new TextDecoder().decode(inicio)).toBe('%PDF-');
    expect(f.cancelado()).toBe(true);
  });

  it('arquivo menor que o pedido devolve o que tem', async () => {
    const f = fluxo(bytes('abc'));
    expect(new TextDecoder().decode(await lerInicio(f.stream, 1024))).toBe('abc');
  });
});
