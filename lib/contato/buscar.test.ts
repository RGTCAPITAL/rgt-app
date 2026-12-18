import { describe, expect, it } from 'vitest';

import { cpfNoTexto, nomeParaCredilink } from './buscar';

// CPFs inventados com dígito verificador válido.
const CPF_A = '529.982.247-25';
const CPF_B = '111.444.777-35';

describe('nomeParaCredilink', () => {
  it('deixa maiúsculo, sem acento e só letras', () => {
    expect(nomeParaCredilink('  José da Conceição-Lúcia ')).toBe('JOSE DA CONCEICAO LUCIA');
  });
});

describe('limparNomeDoDiario', () => {
  it('tira UF, curador, espólio e parênteses', () => {
    expect(nomeParaCredilink('Nyvea Nayara da Silva Maia - Al')).toBe('NYVEA NAYARA DA SILVA MAIA');
    expect(nomeParaCredilink('Laudiano dos Santos Silva Curador')).toBe(
      'LAUDIANO DOS SANTOS SILVA',
    );
    expect(nomeParaCredilink('Espólio de José Pereira')).toBe('JOSE PEREIRA');
    expect(nomeParaCredilink('Maria Souza (falecida)')).toBe('MARIA SOUZA');
    expect(nomeParaCredilink('Ana Lima representada por João Lima')).toBe('ANA LIMA');
  });
});

describe('cpfNoTexto', () => {
  it('um CPF válido só no texto: é ele', () => {
    expect(cpfNoTexto(`Exequente: MARIA DA SILVA, CPF ${CPF_A}`, 'Maria da Silva')).toBe(
      '52998224725',
    );
  });
  it('ignora número com dígito errado', () => {
    expect(cpfNoTexto('CPF 123.456.789-00', 'Fulano')).toBeNull();
  });
  it('vários CPFs: o que vem logo depois do nome do credor', () => {
    const t = `ADVOGADO JOAO PEREIRA CPF ${CPF_A}. EXEQUENTE: ANA SOUZA LIMA, CPF ${CPF_B}`;
    expect(cpfNoTexto(t, 'Ana Souza Lima')).toBe('11144477735');
  });
  it('vários CPFs e o nome não aparece: não chuta', () => {
    expect(cpfNoTexto(`CPF ${CPF_A} e CPF ${CPF_B}`, 'Outra Pessoa')).toBeNull();
  });
});
