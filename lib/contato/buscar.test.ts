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
  it('o nome guardado é o do representante: o CPF dele não serve', () => {
    const t = `BENEFICIÁRIO ANA SOUZA LIMA CPF ${CPF_B} REPRESENTANTE HELENA PRADO COUTO CPF DO REPRESENTANTE ${CPF_A}`;
    expect(cpfNoTexto(t, 'Helena Prado Couto')).toBeNull();
    expect(cpfNoTexto(t, 'Ana Souza Lima')).toBe('11144477735');
  });
  it('o CPF do credor vem escondido: não pega o da pessoa seguinte', () => {
    const t = `AUTORA: ANA SOUZA LIMA, CPF ***.444.777-**, e PAULO REIS, CPF ${CPF_A}`;
    expect(cpfNoTexto(t, 'Ana Souza Lima')).toBeNull();
    expect(
      cpfNoTexto(`ANA SOUZA LIMA CPF 123.456.789-00 PAULO REIS CPF ${CPF_A}`, 'Ana Souza Lima'),
    ).toBeNull();
  });
  it('outra pessoa entre o nome e o CPF: não serve', () => {
    for (const meio of [
      'e PAULO REIS MOTA, CPF',
      'RÉU: PAULO REIS MOTA CPF',
      'por seu procurador PAULO REIS MOTA, CPF',
      'PAULO REIS MOTA CPF',
    ])
      expect(cpfNoTexto(`AUTORA: ANA SOUZA LIMA ${meio} ${CPF_A}`, 'Ana Souza Lima')).toBeNull();
  });
  it('o nome do credor é só o começo do nome de outra pessoa: não serve', () => {
    expect(cpfNoTexto(`ANA SOUZA LIMA FILHA CPF ${CPF_A}`, 'Ana Souza Lima')).toBeNull();
  });
  it('o mesmo CPF aparece no nome do advogado em outro trecho: não serve', () => {
    const t = `BENEFICIÁRIO ANA SOUZA LIMA CPF DO BENEFICIÁRIO ${CPF_A}. Pague-se ao advogado PAULO REIS, CPF ${CPF_A}`;
    expect(cpfNoTexto(t, 'Ana Souza Lima')).toBeNull();
  });
  it('dois CPFs diferentes para o mesmo nome: não chuta', () => {
    const t = `ANA SOUZA LIMA CPF ${CPF_A}. Exequente ANA SOUZA LIMA, CPF ${CPF_B}`;
    expect(cpfNoTexto(t, 'Ana Souza Lima')).toBeNull();
  });
  it('a qualificação normal entre o nome e o CPF continua valendo', () => {
    for (const meio of [
      ', brasileira, casada, aposentada, inscrita no CPF sob o nº',
      ', brasileira, viúva, RG 1234567 SSP/AL, CPF n.º',
      ' - CPF:',
      ' (CPF/MF',
      ' CPF DO BENEFICIÁRIO',
      ', portadora do RG nº 99.999-9 e do CPF nº',
    ])
      expect(cpfNoTexto(`AUTORA: ANA SOUZA LIMA${meio} ${CPF_A}`, 'Ana Souza Lima')).toBe(
        '52998224725',
      );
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
