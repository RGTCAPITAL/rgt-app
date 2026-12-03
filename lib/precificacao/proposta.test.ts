import { describe, expect, it } from 'vitest';
import { fimDoMes, linkWhatsApp, montarTextoProposta, type DadosProposta } from './proposta';

/** Credor fictício (o mesmo da demo de 23/10). */
const BASE: DadosProposta = {
  cedenteNome: 'Marcos Antônio Ferreira Lima',
  cedenteCpf: '44385395012',
  numeroProcesso: '0711246-54.2019.8.02.0001',
  enteDevedor: 'Estado de Alagoas',
  loa: 2027,
  competencia: '2026-10-01',
  brutoAtualizado: 897578.64,
  honorarios: 0,
  pss: 45361.85,
  ir: 72656.64,
  liquido: 779560.15,
  preco: 350802.07,
  percentualAquisicao: 100,
  hojeIso: '2026-12-03',
};

describe('montarTextoProposta', () => {
  const texto = montarTextoProposta(BASE);

  it('traz processo, CPF formatado, devedor e LOA', () => {
    expect(texto).toContain('*Processo:* 0711246-54.2019.8.02.0001');
    expect(texto).toContain('CPF 443.853.950-12');
    expect(texto).toContain('Estado de Alagoas · orçamento de 2027');
  });

  it('mostra o caminho do bruto ao líquido e a proposta', () => {
    expect(texto).toMatch(/Valor bruto: R\$\s?897\.578,64/);
    expect(texto).toMatch(/\(−\) Previdência: R\$\s?45\.361,85/);
    expect(texto).toMatch(/\*Valor líquido a receber: R\$\s?779\.560,15\*/);
    expect(texto).toMatch(/\*Nossa proposta: R\$\s?350\.802,07\*/);
  });

  it('não mostra dedução zerada', () => {
    expect(texto).not.toContain('Honorários');
  });

  it('vale até o fim do mês, porque o crédito é atualizado todo mês', () => {
    expect(texto).toContain('válida até 31/12/2026');
    expect(fimDoMes('2027-02-10')).toBe('28/02/2027');
  });

  it('chama pelo primeiro nome e avisa quando a compra é parcial', () => {
    expect(texto).toContain('Olá, Marcos!');
    expect(montarTextoProposta({ ...BASE, percentualAquisicao: 80 })).toContain(
      'Referente a 80% do crédito.',
    );
  });
});

describe('linkWhatsApp', () => {
  it('põe o 55 e tira a máscara do telefone', () => {
    expect(linkWhatsApp('oi', '(82) 99999-0000')).toBe('https://wa.me/5582999990000?text=oi');
  });
  it('sem telefone, abre o WhatsApp pra escolher o contato', () => {
    expect(linkWhatsApp('oi', null)).toBe('https://wa.me/?text=oi');
  });
});
