import { describe, expect, it } from 'vitest';
import { itensDoBloco, situacaoBloco } from '@/lib/documentos/blocos';
import type { DadosColetados } from '@/lib/whatsapp/robo/schema';
import { comResposta } from './qualificacao';
import {
  FASES,
  checklistDaFase,
  documentosDoCredor,
  mensagemPedindoDocumentos,
  type EntradaChecklist,
  type OperacaoDaFase,
} from './checklist-fase';

const HOJE = '2026-12-29';
const CERTIDOES = itensDoBloco('certidoes', { tipoAtivo: 'precatorio', hojeIso: HOJE })
  .filter((i) => i.obrigatorio)
  .map((i) => i.tipo);

const op = (extra: Partial<OperacaoDaFase> = {}): OperacaoDaFase => ({
  id: 'op1',
  etapa_atual: 'due_diligence_juridica',
  tipo: 'precatorio',
  preco_proposto: 1000.5,
  preco_aceito: true,
  juridico_id: 'adv',
  responsavel_atual_id: 'adv',
  cartorio_em: null,
  cedente_estado_civil: 'solteiro',
  cedente_data_nascimento: '1970-01-01',
  documentos: [],
  certidoesSemPapel: [],
  tarefasAbertas: [],
  ...extra,
});

const ABRIR = ['Abrir a operação', '/operacoes/op1'];

const ver = (e: Partial<EntradaChecklist>) =>
  checklistDaFase({
    leadId: 'lead1',
    nome: 'ANA TESTE MODELO',
    status: 'ganho',
    escrevemos: true,
    respondeu: true,
    dados: null,
    operacao: null,
    hojeIso: HOJE,
    ...e,
  });

function andando(e: Partial<EntradaChecklist>) {
  const c = ver(e);
  if (c?.situacao !== 'andando') throw new Error(`não está andando: ${JSON.stringify(c)}`);
  return {
    ...c,
    nome: FASES[c.fase]!.nome,
    estado: Object.fromEntries(c.itens.map((i) => [i.chave, i.estado])),
    links: c.acoes.flatMap((a) => (a.tipo === 'abrir' ? [[a.rotulo, a.href]] : [])),
  };
}

describe('fase de cada etapa', () => {
  it.each([
    [{ status: 'novo' }, 'Qualificar'],
    [{ status: 'em_contato' }, 'Qualificar'],
    [{ status: 'qualificado' }, 'Qualificar'],
    [{ status: 'proposta_enviada' }, 'Qualificar'],
    [{ operacao: op({ etapa_atual: 'precificacao', preco_aceito: null }) }, 'Proposta'],
    [{ operacao: op({ etapa_atual: 'aceite', preco_aceito: null }) }, 'Proposta'],
    [{ operacao: op({ etapa_atual: 'aceite', preco_aceito: false }) }, 'Proposta'],
    [{ operacao: op({ etapa_atual: 'aceite', preco_aceito: true }) }, 'Documentos'],
    [{ operacao: op({ etapa_atual: 'due_diligence_juridica' }) }, 'Documentos'],
    [{ operacao: op({ etapa_atual: 'due_diligence_fiscal' }) }, 'Certidões'],
    [{ operacao: op({ etapa_atual: 'analise_investimento' }) }, 'Assinatura e pagamento'],
    [{ operacao: op({ etapa_atual: 'cartorio' }) }, 'Assinatura e pagamento'],
    [{ operacao: op({ etapa_atual: 'pagamento' }) }, 'Assinatura e pagamento'],
  ])('%j fica em %s', (e, nome) => {
    expect(andando(e).nome).toBe(nome);
  });

  it('quem saiu do caminho não tem fase', () => {
    expect(ver({ status: 'perdido' })).toMatchObject({ situacao: 'encerrada', itens: [] });
    expect(ver({ operacao: op({ etapa_atual: 'finalizada' }) })?.situacao).toBe('concluida');
    expect(ver({ operacao: op({ etapa_atual: 'cancelada' }) })).toMatchObject({
      situacao: 'encerrada',
      itens: [],
    });
  });

  it('compra reprovada: falta avisar o credor enquanto a tarefa estiver aberta', () => {
    const c = ver({
      operacao: op({ etapa_atual: 'cancelada', tarefasAbertas: ['Avisar o credor: Ana'] }),
    });
    expect(c).toMatchObject({ itens: [{ chave: 'avisar', estado: 'falta' }] });
  });

  it.each([
    'precificacao',
    'aceite',
    'due_diligence_juridica',
    'due_diligence_fiscal',
    'analise_investimento',
    'cartorio',
    'pagamento',
    'finalizada',
    'cancelada',
  ])('em %s há um, e só um, Abrir a operação', (etapa_atual) => {
    const abrir = ver({ operacao: op({ etapa_atual }) })!.acoes.filter(
      (a) => a.tipo === 'abrir' && a.rotulo === 'Abrir a operação',
    );
    expect(abrir).toEqual([{ tipo: 'abrir', rotulo: ABRIR[0], href: ABRIR[1] }]);
  });

  it('operação de outra pessoa: não inventa fase', () => {
    expect(ver({ status: 'ganho', operacao: null })).toBeNull();
  });
});

describe('qualificar', () => {
  const disse = (d: Partial<DadosColetados>) =>
    comResposta({ ...comResposta(null, 'estado_civil', null)!, ...d }, 'estado_civil', null)!;
  const virar = (e: Partial<EntradaChecklist>) =>
    andando(e).acoes.find((a) => a.tipo === 'virar_operacao');

  it('marca pelo que a conversa já mostra', () => {
    expect(andando({ status: 'novo', escrevemos: false, respondeu: false }).estado).toEqual({
      falar: 'falta',
      resposta: 'falta',
    });
    // Falou por telefone e moveu no CRM: conta, mesmo sem mensagem.
    expect(andando({ status: 'em_contato', escrevemos: false, respondeu: true }).estado).toEqual({
      resposta: 'feito',
    });
    expect(andando({ status: 'em_contato', escrevemos: false, respondeu: false }).estado).toEqual({
      falar: 'feito',
      resposta: 'falta',
    });
  });

  it('conta as perguntas sem resposta', () => {
    expect(andando({ status: 'em_contato' }).faltam).toBe(5);
    expect(
      andando({
        status: 'em_contato',
        dados: disse({ titularidade_confirmada: true, cessao_anterior: false }),
      }).faltam,
    ).toBe(3);
  });

  it('virar operação leva o credor junto, e só fica pronto quando ele quer a proposta', () => {
    expect(virar({ status: 'em_contato' })).toEqual({
      tipo: 'virar_operacao',
      href: '/operacoes/nova?lead_id=lead1',
      pronto: false,
    });
    const quer = disse({ interesse_em_vender: 'sim' });
    expect(virar({ status: 'em_contato', dados: quer })).toMatchObject({ pronto: true });
    // Alguém passou para Qualificado no CRM: vale como sim.
    expect(virar({ status: 'qualificado' })).toMatchObject({ pronto: true });
  });

  it.each([
    [{ cessao_anterior: true }, 'Perguntar o que assinou'],
    [{ titularidade_confirmada: false }, 'Perguntar de quem é'],
  ])('%j troca o virar operação por “%s”, mesmo querendo a proposta', (d, rotulo) => {
    const dados = disse({ interesse_em_vender: 'sim', ...d });
    const c = andando({ status: 'qualificado', dados });
    expect(c.problema).toBeTruthy();
    expect(c.acoes).toEqual([
      { tipo: 'escrever', rotulo, mensagem: expect.stringMatching(/^Oi, Ana! /) },
    ]);
  });

  it('não quer a proposta: avisa e não oferece virar operação', () => {
    const c = andando({ status: 'em_contato', dados: disse({ interesse_em_vender: 'nao' }) });
    expect(c.problema).toBe('Não quer a proposta');
    expect(c.acoes).toEqual([]);
  });

  it('o que foi dito na conversa vale mais que a etapa do CRM', () => {
    const dados = disse({ interesse_em_vender: 'talvez' });
    expect(virar({ status: 'qualificado', dados })).toMatchObject({ pronto: false });
  });
});

describe('proposta', () => {
  it.each([
    [{ etapa_atual: 'precificacao', preco_proposto: null, preco_aceito: null }, 'Definir o preço'],
    [{ etapa_atual: 'precificacao', preco_aceito: null }, 'Mandar a proposta'],
    [{ etapa_atual: 'aceite', preco_aceito: null }, 'Registrar a resposta'],
    [{ etapa_atual: 'aceite', preco_aceito: false }, 'Mudar o preço'],
  ])('%j: o botão é %s', (extra, rotulo) => {
    expect(andando({ operacao: op(extra) }).links).toEqual([[rotulo, '/operacoes/op1'], ABRIR]);
  });
});

describe('documentos', () => {
  it('pede só o que falta e marca o que chegou', () => {
    const c = andando({ operacao: op({ documentos: ['rg', 'comprovante_bancario'] }) });
    expect(c.estado).toEqual({
      rg: 'feito',
      certidao_nascimento: 'falta',
      comprovante_bancario: 'feito',
      comprovante_residencia: 'falta',
      juridico: 'espera',
    });
    expect(c.faltam).toBe(2);
    const pedido = c.acoes.find((a) => a.tipo === 'escrever');
    expect(pedido).toMatchObject({ mensagem: expect.stringContaining('Ainda faltam:') });
    expect(JSON.stringify(pedido)).not.toMatch(/RG e CPF|conta no banco/);
  });

  it('casado pede a certidão de casamento e o documento do cônjuge', () => {
    const tipos = documentosDoCredor(op({ cedente_estado_civil: 'casado' }), HOJE).map(
      (d) => d.tipo,
    );
    expect(tipos).toContain('certidao_casamento');
    expect(tipos).toContain('documento_conjuge');
    expect(tipos).not.toContain('certidao_nascimento');
  });

  it('sem estado civil, qualquer das duas certidões serve e o pedido cita as duas', () => {
    const semEstado = op({ cedente_estado_civil: null, documentos: ['certidao_casamento'] });
    const docs = documentosDoCredor(semEstado, HOJE);
    expect(docs.find((d) => d.tipo === 'certidao_nascimento')?.feito).toBe(true);
    const vazio = documentosDoCredor(op({ cedente_estado_civil: null }), HOJE);
    expect(mensagemPedindoDocumentos('Ana', 'precatorio', vazio)).toContain(
      'Certidão de nascimento ou, se você for casado no papel, a de casamento',
    );
  });

  it.each(['divorciado', 'viuvo'])('%s: serve uma das duas certidões', (cedente_estado_civil) => {
    const falta = documentosDoCredor(op({ cedente_estado_civil }), HOJE);
    expect(mensagemPedindoDocumentos('Ana', 'precatorio', falta)).toContain(
      '• Certidão de casamento ou de nascimento',
    );
    for (const certidao of ['certidao_nascimento', 'certidao_casamento']) {
      const docs = documentosDoCredor(op({ cedente_estado_civil, documentos: [certidao] }), HOJE);
      expect(docs.filter((d) => d.feito)).toHaveLength(1);
    }
  });

  it('sem estado civil no cadastro, vale o que o credor disse na conversa', () => {
    const c = andando({
      operacao: op({ cedente_estado_civil: null }),
      dados: comResposta(null, 'estado_civil', 'casado'),
    });
    expect(c.estado).toMatchObject({ certidao_casamento: 'falta', documento_conjuge: 'falta' });
  });

  it('com tudo entregue não há o que pedir, e só o parecer segura', () => {
    const c = andando({
      operacao: op({
        documentos: ['rg', 'certidao_nascimento', 'comprovante_bancario', 'comprovante_residencia'],
      }),
    });
    expect(c.faltam).toBe(0);
    expect(c.acoes.some((a) => a.tipo === 'escrever')).toBe(false);
  });

  it('jurídico devolveu: a vez é do estagiário', () => {
    const c = andando({ operacao: op({ responsavel_atual_id: null }) });
    expect(c.estado.juridico).toBe('falta');
    expect(c.links).toEqual([['Responder o jurídico', '/operacoes/op1'], ABRIR]);
  });

  // Com o estado civil conhecido, o checklist e a trava da operação são a mesma conta.
  it.each(['solteiro', 'casado', 'uniao_estavel', 'divorciado', 'viuvo'])(
    'bate com a trava da operação (%s)',
    (estadoCivil) => {
      const todos = ['rg', 'certidao_nascimento', 'certidao_casamento', 'comprovante_bancario'];
      todos.push('comprovante_residencia', 'documento_conjuge');
      for (let mascara = 0; mascara < 2 ** todos.length; mascara++) {
        const documentos = todos.filter((_, i) => mascara & (1 << i));
        const trava = situacaoBloco(
          itensDoBloco('cedente', {
            tipoAtivo: 'precatorio',
            estadoCivil,
            dataNascimento: '1970-01-01',
            hojeIso: HOJE,
          }),
          new Set(documentos),
        );
        const docs = documentosDoCredor(
          op({ cedente_estado_civil: estadoCivil, documentos }),
          HOJE,
        );
        expect(docs.every((d) => d.feito)).toBe(trava.completo);
      }
    },
  );
});

describe('mensagem', () => {
  const docs = documentosDoCredor(op(), HOJE);

  it('primeira vez: nome, motivo, lista e o cuidado com senha', () => {
    expect(mensagemPedindoDocumentos('ANA TESTE MODELO', 'precatorio', docs)).toBe(
      [
        'Oi, Ana! Para seguir com a venda do seu precatório, preciso destes documentos:',
        [
          '• RG e CPF, ou a CNH (frente e verso)',
          '• Certidão de nascimento',
          '• Comprovante da sua conta no banco: pode ser um print do aplicativo com seu nome, agência e conta',
          '• Comprovante de residência: conta de luz, água ou telefone dos últimos 3 meses',
        ].join('\n'),
        'Pode mandar foto por aqui mesmo, com o papel inteiro aparecendo. Nunca mande senha nem código do banco.',
      ].join('\n\n'),
    );
  });

  it('um só: no singular', () => {
    const quase = docs.map((d) => ({ ...d, feito: d.tipo !== 'rg' }));
    expect(mensagemPedindoDocumentos('Ana', 'rpv', quase)).toContain('Ainda falta:');
  });
});

describe('certidões', () => {
  const cedente = ['rg', 'certidao_nascimento', 'comprovante_bancario', 'comprovante_residencia'];
  const fiscal = (extra: Partial<OperacaoDaFase>) =>
    andando({ operacao: op({ etapa_atual: 'due_diligence_fiscal', ...extra }) });

  it('conta as certidões sem o Serasa', () => {
    const c = fiscal({ documentos: [...cedente, CERTIDOES[0]!, 'serasa'] });
    expect(c.itens.find((i) => i.chave === 'certidoes')).toMatchObject({
      estado: 'falta',
      nota: `1 de ${CERTIDOES.length - 1}`,
    });
    expect(c.estado.serasa).toBe('feito');
    expect(c.estado.documentos).toBe('feito');
  });

  it('a que o órgão respondeu sem papel conta como entregue', () => {
    const c = fiscal({
      documentos: [...cedente, ...CERTIDOES.slice(1)],
      certidoesSemPapel: [CERTIDOES[0]!],
    });
    expect(c.estado.certidoes).toBe('feito');
    expect(c.links).toEqual([['Enviar para análise', '/operacoes/op1'], ABRIR]);
  });

  it('documento do credor que ficou para trás volta, com o pedido', () => {
    const c = fiscal({ documentos: cedente.slice(1) });
    expect(c.estado).toMatchObject({ rg: 'falta' });
    expect(c.estado).not.toHaveProperty('documentos');
    expect(c.acoes[0]?.tipo).toBe('escrever');
    expect(c.faltaDocumento).toBe(true);
    expect(fiscal({ documentos: cedente }).faltaDocumento).toBe(false);
  });
});

describe('assinatura e pagamento', () => {
  it('na decisão da compra ninguém da conversa tem o que fazer', () => {
    const c = andando({ operacao: op({ etapa_atual: 'analise_investimento' }) });
    expect(c.faltam).toBe(0);
    expect(new Set(Object.values(c.estado))).toEqual(new Set(['espera']));
  });

  it.each([
    [{}, 'Marcar o cartório', 2],
    [{ cartorio_em: '2027-01-12T13:00:00Z' }, 'Anexar a escritura', 1],
    [
      { cartorio_em: '2027-01-12T13:00:00Z', documentos: ['escritura_cessao'] },
      'Enviar para pagamento',
      0,
    ],
  ])('cartório %j: %s', (extra, rotulo, faltam) => {
    const c = andando({ operacao: op({ etapa_atual: 'cartorio', ...extra }) });
    expect(c.links[0]![0]).toBe(rotulo);
    expect(c.faltam).toBe(faltam);
  });

  it('mostra o dia do cartório no horário de Brasília', () => {
    const c = andando({
      operacao: op({ etapa_atual: 'cartorio', cartorio_em: '2027-01-12T13:00:00Z' }),
    });
    expect(c.itens.find((i) => i.chave === 'cartorio')?.nota).toBe('12/01, 10:00');
  });

  it('no pagamento só falta a gestão pagar', () => {
    const c = andando({ operacao: op({ etapa_atual: 'pagamento' }) });
    expect(c.estado).toEqual({
      compra: 'feito',
      cartorio: 'feito',
      escritura: 'feito',
      pagamento: 'espera',
    });
  });
});
