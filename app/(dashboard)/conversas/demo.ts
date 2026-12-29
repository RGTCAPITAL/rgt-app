import type { ConversaLinha, CredorContexto, MensagemLinha } from './tipos';

/**
 * Conversas de exemplo pra ver a tela antes do número da RGT existir.
 *
 * Ficam no código, não no banco, de propósito: `whatsapp_mensagens` não aceita
 * DELETE (é a prova do que foi dito), então qualquer conversa falsa gravada em
 * produção ficaria lá pra sempre. Só abre fora de produção, com `?demo=1`.
 *
 * Cada conversa mostra um caminho real do roteiro: o robô recusando preço e
 * escalando, o robô conduzindo, o advogado que cai direto com o broker, e o
 * contato frio sem resposta.
 */

const MIN = 60_000;
const HORA = 60 * MIN;

export function demoDisponivel(param: string | undefined): boolean {
  return param === '1' && process.env.NODE_ENV !== 'production';
}

export function conversasDemo(agora = Date.now()): {
  conversas: ConversaLinha[];
  mensagens: Record<string, MensagemLinha[]>;
  credores: Record<string, CredorContexto>;
} {
  const em = (ms: number) => new Date(agora - ms).toISOString();
  const ate = (ms: number) => new Date(agora + ms).toISOString();
  const dono = { nome: 'Broker de exemplo' };

  let n = 0;
  const msg = (
    autor: MensagemLinha['autor'],
    conteudo: string,
    haQuanto: number,
    extra: Partial<MensagemLinha> = {},
  ): MensagemLinha => ({
    id: `demo-m${++n}`,
    direcao: autor === 'contato' ? 'entrada' : 'saida',
    autor,
    conteudo,
    tipo: 'texto',
    template_nome: null,
    status_entrega: autor === 'contato' ? null : 'lida',
    created_at: em(haQuanto),
    autor_usuario: autor === 'humano' ? dono : null,
    ...extra,
  });

  const mensagens: Record<string, MensagemLinha[]> = {
    'demo-jose': [
      msg('contato', 'Boa tarde. Vi o site de vocês, tenho um processo contra o estado', 70 * MIN),
      msg(
        'bot',
        'Boa tarde! Eu sou o assistente automático da RGT Capital — sou um robô, e vou te passar pra uma pessoa da equipe sempre que precisar.\n\nVocê não me conhece, então é normal desconfiar. Pode conferir o CNPJ da RGT no site da Receita, e perguntar ao advogado do seu processo.',
        69 * MIN,
      ),
      msg('contato', 'entendi. e quanto vocês pagam?', 50 * MIN),
      msg(
        'bot',
        'Essa é a pergunta certa, e eu não vou fingir que sei.\n\nEu sou o robô da triagem — eu não calculo valor e não tenho autorização pra dizer número nenhum. Quem faz o cálculo é um analista aqui, olhando o seu processo, o valor atualizado e o ano previsto pra pagamento.',
        49 * MIN,
      ),
      msg('contato', 'mas mais ou menos quanto? só pra eu ter uma ideia', 30 * MIN),
    ],
    'demo-maria': [
      msg('contato', 'Oi, preenchi o formulário agora', 25 * MIN),
      msg(
        'bot',
        'Oi, Maria! Recebi sim. Sou o assistente automático da RGT Capital.\n\nVi aqui que o seu processo é contra o Estado de Alagoas, no TJAL. Bate com o seu?',
        24 * MIN,
      ),
      msg('contato', 'isso, é da época que eu era professora', 20 * MIN),
      msg(
        'bot',
        'Perfeito. Não tem resposta errada pra próxima pergunta: você tem interesse em vender esse crédito agora, ou prefere continuar esperando o pagamento?',
        19 * MIN,
      ),
    ],
    'demo-advogado': [
      msg(
        'humano',
        'Dr. Carlos, boa tarde. Sou o Broker de exemplo, da RGT Capital. Vi que você representa um credor com ofício requisitório expedido no TRT19. Temos interesse em apresentar uma proposta de cessão. Podemos conversar?',
        3 * HORA,
        { template_nome: 'abordagem_advogado' },
      ),
      msg('contato', 'Boa tarde. Pode sim. Qual o percentual que vocês trabalham?', 40 * MIN),
    ],
    'demo-antonio': [
      msg(
        'humano',
        'Sr. Antônio, boa tarde. Sou o Broker de exemplo, da RGT Capital. Podemos conversar sobre o seu precatório?',
        3 * 24 * HORA,
        { template_nome: 'abordagem_credor', status_entrega: 'entregue' },
      ),
    ],
  };

  const ultima = (id: string) => {
    const m = mensagens[id].at(-1)!;
    return { autor: m.autor, conteudo: m.conteudo, tipo: m.tipo };
  };

  const conversas: ConversaLinha[] = [
    {
      id: 'demo-jose',
      status: 'aguardando_humano',
      bot_pausado: true,
      pausado_motivo:
        'A pessoa insistiu em preço depois da recusa. Escala: o robô não repete o script nem enrola, e muito menos cede um número.',
      ultima_em: em(30 * MIN),
      dados_coletados: {
        titularidade_confirmada: true,
        interesse_em_vender: 'talvez',
        estado_civil: 'casado',
        cessao_anterior: null,
        tem_advogado_no_processo: null,
        acompanhante_familiar: null,
        motivo_da_venda: null,
        devedor_informado: null,
        tribunal_informado: null,
        numero_processo_informado: null,
      },
      telefone: '5582999990001',
      nome_perfil: 'José R.',
      janela_expira_em: ate(23.5 * HORA),
      lead: {
        id: 'demo-l1',
        nome: 'JOSÉ RIBAMAR DA SILVA',
        dono_id: null,
        status: 'em_contato',
        numero_processo: '0712345-88.2021.8.02.0001',
        dono: null,
      },
      optout: false,
      ultima: ultima('demo-jose'),
    },
    {
      id: 'demo-maria',
      status: 'aberta',
      bot_pausado: false,
      pausado_motivo: null,
      ultima_em: em(19 * MIN),
      dados_coletados: null,
      telefone: '5582999990002',
      nome_perfil: 'Maria',
      janela_expira_em: ate(23.6 * HORA),
      lead: {
        id: 'demo-l2',
        nome: 'Maria das Graças Lima',
        dono_id: 'demo-broker',
        status: 'novo',
        numero_processo: null,
        dono,
      },
      optout: false,
      ultima: ultima('demo-maria'),
    },
    {
      id: 'demo-advogado',
      status: 'aguardando_humano',
      bot_pausado: true,
      pausado_motivo: 'Contato com advogado: conversa direto com o broker, sem robô.',
      ultima_em: em(40 * MIN),
      dados_coletados: null,
      telefone: '5582999990003',
      nome_perfil: 'Carlos Adv',
      janela_expira_em: ate(80 * MIN),
      lead: {
        id: 'demo-l3',
        nome: 'Dr. Carlos Menezes (advogado)',
        dono_id: 'demo-broker',
        status: 'qualificado',
        numero_processo: '0801234-56.2022.5.19.0002',
        dono,
      },
      optout: false,
      ultima: ultima('demo-advogado'),
    },
    {
      id: 'demo-antonio',
      status: 'aberta',
      bot_pausado: true,
      pausado_motivo: null,
      ultima_em: em(3 * 24 * HORA),
      dados_coletados: null,
      telefone: '5582999990004',
      nome_perfil: null,
      janela_expira_em: null,
      lead: {
        id: 'demo-l4',
        nome: 'Antônio Ferreira',
        dono_id: 'demo-broker',
        status: 'ganho',
        numero_processo: null,
        dono,
      },
      optout: false,
      ultima: ultima('demo-antonio'),
    },
  ];

  // Painel do credor (direita). Valores fictícios, com centavos.
  const hoje = new Date(agora).toISOString().slice(0, 10);
  const credor = (c: ConversaLinha, extra: Partial<CredorContexto>): [string, CredorContexto] => [
    c.id,
    {
      id: c.lead!.id,
      nome: c.lead!.nome,
      status: c.lead!.status,
      status_desde: em(2 * 24 * HORA),
      origem: 'lista_processual',
      numero_processo: c.lead!.numero_processo,
      ente_devedor: null,
      valor_processo: null,
      valor_proposta_indicativa: null,
      operacao_id: null,
      operacao: null,
      retornos: [],
      processo: null,
      ...extra,
    },
  ];
  const credores: Record<string, CredorContexto> = Object.fromEntries([
    credor(conversas[0], {
      ente_devedor: 'ESTADO DE ALAGOAS',
      valor_processo: 231480.17,
      retornos: [{ id: 'demo-t1', titulo: 'Retornar ligação', prazo: hoje }],
      processo: { tribunal: 'TJAL', natureza_credito: 'alimentar', vencimento_ano: 2027 },
    }),
    credor(conversas[1], { origem: 'site' }),
    credor(conversas[2], {
      ente_devedor: 'UNIAO FEDERAL',
      valor_processo: 98412.5,
      valor_proposta_indicativa: 61250.33,
      processo: { tribunal: 'TRT19', natureza_credito: 'alimentar', vencimento_ano: 2026 },
    }),
    credor(conversas[3], {
      status: 'ganho',
      operacao_id: 'demo-op',
      operacao: {
        id: 'demo-op',
        etapa_atual: 'due_diligence_juridica',
        tipo: 'precatorio',
        preco_proposto: 48210.75,
        preco_aceito: true,
        juridico_id: 'demo-advogado',
        responsavel_atual_id: 'demo-advogado',
        cartorio_em: null,
        cedente_estado_civil: 'casado',
        cedente_data_nascimento: '1958-03-02',
        documentos: ['rg', 'comprovante_residencia'],
        certidoesSemPapel: [],
        tarefasAbertas: [],
        valor_total: 80351.25,
        numero_processo: '0000092-11.2026.8.02.0001',
        tribunal: 'TJAL',
        ente_devedor: { nome: 'ESTADO DE ALAGOAS' },
      },
    }),
  ]);

  return { conversas, mensagens, credores };
}
