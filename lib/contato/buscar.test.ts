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
  it('tabela com o CPF ANTES do nome: não pega o da pessoa seguinte', () => {
    for (const t of [
      '<tr><td>529.982.247-25</td><td>ANA SOUZA LIMA</td></tr><tr><td>111.444.777-35</td><td>PAULO REIS MOTA</td></tr>',
      'CPF: 529.982.247-25 - ANA SOUZA LIMA; CPF: 111.444.777-35 - PAULO REIS MOTA',
    ])
      expect(cpfNoTexto(t, 'ANA SOUZA LIMA')).toBeNull();
  });
  it('o nome procurado é só o fim do nome de outra pessoa', () => {
    for (const antes of ['MARIA ', 'MARIA DE '])
      expect(cpfNoTexto(`${antes}ANA SOUZA LIMA, CPF 529.982.247-25`, 'ANA SOUZA LIMA')).toBeNull();
    for (const antes of ['EM FAVOR DE ', 'BENEFICIÁRIO ', 'PAULO REIS E ', 'Nome: ', ''])
      expect(cpfNoTexto(`${antes}ANA SOUZA LIMA, CPF 529.982.247-25`, 'ANA SOUZA LIMA')).toBe(
        '52998224725',
      );
  });
  it('CPF do cônjuge, ou do campo seguinte, não é do credor', () => {
    for (const meio of [', casada com o autor, CPF ', ' REQUERENTE: CPF '])
      expect(cpfNoTexto(`ANA SOUZA LIMA${meio}529.982.247-25`, 'ANA SOUZA LIMA')).toBeNull();
    expect(cpfNoTexto('ANA SOUZA LIMA CPF DO BENEFICIÁRIO: 529.982.247-25', 'ANA SOUZA LIMA')).toBe(
      '52998224725',
    );
  });
  it('lista com o CPF DEPOIS do nome vale quando a pontuação separa as pessoas', () => {
    const lista = (sep: string) =>
      `PAULO REIS MOTA CPF: 111.444.777-35${sep}ANA SOUZA LIMA CPF: 529.982.247-25`;
    expect(cpfNoTexto(lista('; '), 'ANA SOUZA LIMA')).toBe('52998224725');
    expect(cpfNoTexto(lista(' '), 'ANA SOUZA LIMA')).toBeNull();
  });
  it.each([
    'REPRESENTANTE LEGAL: ANA SOUZA LIMA, CPF 529.982.247-25',
    'representado por ANA SOUZA LIMA, CPF 529.982.247-25',
    'por sua genitora, Sra. ANA SOUZA LIMA, CPF 529.982.247-25',
    'patrona Dra. ANA SOUZA LIMA, CPF 529.982.247-25',
    'ANA SOUZA LIMA, CPF 529.982.247-25, OAB/AL 1234',
  ])('quem o texto diz que é representante ou advogado: "%s"', (t) => {
    expect(cpfNoTexto(t, 'ANA SOUZA LIMA')).toBeNull();
  });
  it('"Advogado da autora ANA": ANA é a autora, e o CPF dela em outro trecho vale', () => {
    const t =
      'Advogado da autora ANA SOUZA LIMA presente. ANA SOUZA LIMA, enfermeira, residente em Maceió, CPF 529.982.247-25';
    expect(cpfNoTexto(t, 'ANA SOUZA LIMA')).toBe('52998224725');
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
    // Pai e filho.
    expect(mesmoNome('JOSE LIMA PRADO', 'JOSE LIMA PRADO FILHO')).toBe(false);
    expect(mesmoNome('JOSE LIMA PRADO NETO', 'JOSE LIMA PRADO JUNIOR')).toBe(false);
    expect(mesmoNome('JOSE LIMA PRADO JR', 'Jose Lima Prado Júnior')).toBe(true);
    expect(mesmoNome(null, 'MARIA GOMES')).toBe(false);
  });
});
