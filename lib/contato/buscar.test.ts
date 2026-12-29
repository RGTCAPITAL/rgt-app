import { describe, expect, it } from 'vitest';

import { cpfNoTexto } from './buscar';
import { mesmoNome, nomeParaCredilink } from './nomes';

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
    expect(nomeParaCredilink('Credora Inventada de Teste - Al')).toBe('CREDORA INVENTADA DE TESTE');
    expect(nomeParaCredilink('Credor Inventado de Teste Curador')).toBe(
      'CREDOR INVENTADO DE TESTE',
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

describe('CPF de outra pessoa não passa', () => {
  it('o único CPF do texto é o do advogado: não serve', () => {
    const t = `Ofício 1: Em favor de JOSE LIMA COSTA, no valor de R$ 173.809,46; Ofício 2: Em favor do advogado PAULO REIS (OAB/MA 11.145, CPF: ${CPF_A})`;
    expect(cpfNoTexto(t, 'Jose Lima Costa')).toBeNull();
    expect(
      cpfNoTexto(`honorários ao advogado PAULO REIS (CPF ${CPF_A})`, 'Jose Lima Costa'),
    ).toBeNull();
  });
  it('mesmoNome aceita grafia e sobrenome cortado, recusa outra pessoa', () => {
    expect(mesmoNome('Thiago de Souza Lima', 'TIAGO SOUSA LIMA')).toBe(true);
    expect(mesmoNome('MARIA GOMES', 'Maria Gomes de Paula')).toBe(true);
    expect(mesmoNome('JOSE CARLOS DA SILVA', 'JOSE ALBERTO DA SILVA')).toBe(false);
    expect(mesmoNome('PAULO REIS', 'JOSE LIMA COSTA')).toBe(false);
    expect(mesmoNome('MARIA', 'MARIA GOMES')).toBe(false);
    expect(mesmoNome(null, 'MARIA GOMES')).toBe(false);
  });
});
