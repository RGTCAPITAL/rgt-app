import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  autenticarTodos,
  clienteComo,
  clienteServico,
  idDoUsuario,
  MARCA_TESTE,
  motivoSkip,
  podeRodarIntegracao,
  type PerfilTeste,
} from './helpers/clientes-teste';

/**
 * Testes das garantias que moram no BANCO — policies de RLS e triggers.
 *
 * Por que existem: todas essas barreiras foram verificadas à mão durante a
 * auditoria (RGT-75), rodando SQL com JWT simulado. Nenhuma delas quebra o
 * build se alguém as enfraquecer numa migration futura. O trigger que impede
 * um broker de virar admin é a única coisa entre a aplicação e a escalação de
 * privilégio, e sumia em silêncio.
 *
 * Cada bloco abaixo nomeia a migration que criou a garantia, pra quem quebrar
 * um teste saber onde olhar.
 *
 * Rodam contra o banco real (não há Docker aqui). São seguros porque quase todos
 * verificam BLOQUEIO: se a barreira funciona, nada foi criado. Os que escrevem
 * limpam o que criaram no afterAll.
 *
 * Nenhum teste aqui muda etapa ou aceite, comenta, nem cria tarefa para admin
 * ou gestão: os gatilhos do sino avisariam gente de verdade. A operação de
 * teste nasce já na etapa certa.
 */

/**
 * Linha mínima que satisfaz TODAS as outras constraints de `operacoes`.
 * Sem isso o insert falha por outro motivo e o teste passaria por acidente —
 * foi o que aconteceu na primeira versão: o caso da duplicata continuava
 * verde mesmo com o índice único dropado.
 */
function operacaoValida(numero_processo: string, sufixo: string, donoId: string) {
  return {
    numero_processo,
    cedente_nome: `${MARCA_TESTE} ${sufixo}`,
    cedente_cpf: '52998224725',
    tipo: 'precatorio' as const,
    natureza: 'alimentar' as const,
    especie: 'credito_total' as const,
    tribunal: 'TJAL - Tribunal de Justiça de Alagoas',
    esfera: 'estadual' as const,
    valor_total: 1000,
    valor_principal: 600,
    valor_juros: 300,
    valor_selic: 100,
    data_base: '2026-01-01',
    dono_id: donoId,
    etapa_atual: 'precificacao' as const,
  };
}

/**
 * O banco não guarda mais operação de exemplo (limpeza de 07/12/2026): quem
 * precisa de uma cria a sua, com a MARCA_TESTE, e o afterAll apaga. O ano 2099
 * no CNJ é pra nunca bater com processo de verdade.
 */
async function criarOperacaoDeTeste(
  numero_processo: string,
  sufixo: string,
  campos: { dono_id?: string; juridico_id?: string; etapa_atual?: string } = {},
): Promise<string> {
  const adminId = await idDoUsuario('admin');
  const { data, error } = await clienteServico()
    .from('operacoes')
    .insert({ ...operacaoValida(numero_processo, sufixo, adminId), ...campos })
    .select('id')
    .single<{ id: string }>();
  if (error) throw new Error(`Não consegui criar a operação de teste: ${error.message}`);
  return data.id;
}

/** Autos de teste: ficam ligados ao número do processo, só dígitos. */
const CNJ_AUTOS = {
  minha: '9999999-99.2099.9.99.0004',
  deOutro: '9999999-99.2099.9.99.0005',
} as const;
const soDigitos = (cnj: string) => cnj.replace(/\D/g, '');

/**
 * Apaga tudo o que é de teste. Roda antes também: uma rodada interrompida deixa
 * operação para trás, e a seguinte falharia por número repetido. Falha com erro
 * em vez de deixar sujeira em produção calada.
 */
async function limparTeste(): Promise<void> {
  const servico = clienteServico();
  const passos = [
    await servico.from('prospeccao_precatorios').delete().eq('fonte_lote', MARCA_TESTE),
    // Documentos e tarefas de teste saem junto com a operação (ON DELETE CASCADE);
    // os autos são ligados só ao número do processo.
    await servico.from('operacoes').delete().like('cedente_nome', `${MARCA_TESTE}%`),
    await servico
      .from('autos_leituras')
      .delete()
      .in('numero_processo', Object.values(CNJ_AUTOS).map(soDigitos)),
    await servico
      .from('dd_judit_consultas')
      .delete()
      .contains('payload_bruto', { [MARCA_TESTE]: true }),
  ];
  const erros = passos.flatMap((r) => (r.error ? [r.error.message] : []));
  if (erros.length) throw new Error(`Sobrou coisa de teste em produção: ${erros.join(' | ')}`);
}

if (!podeRodarIntegracao) console.warn(motivoSkip());

describe.skipIf(!podeRodarIntegracao)('RLS e triggers', () => {
  beforeAll(async () => {
    await limparTeste();
    await autenticarTodos();
  });

  // ─── Escalação de privilégio (migration 007) ──────────────────────────────

  describe('bloquear_escalacao_privilegio', () => {
    it('broker não consegue se promover a admin', async () => {
      const broker = await clienteComo('broker');
      const brokerId = await idDoUsuario('broker');

      const { data: perfilAdmin } = await clienteServico()
        .from('perfis')
        .select('id')
        .eq('slug', 'admin')
        .single<{ id: string }>();

      const { data, error } = await broker
        .from('usuarios')
        .update({ perfil_id: perfilAdmin!.id })
        .eq('id', brokerId)
        .select('id');

      // Passa tanto se o trigger levantar exceção quanto se a RLS zerar o
      // update — o que não pode é a linha mudar.
      expect(error ?? data?.length === 0, 'broker conseguiu mudar o próprio perfil').toBeTruthy();

      const { data: depois } = await clienteServico()
        .from('usuarios')
        .select('perfil:perfis(slug)')
        .eq('id', brokerId)
        .single<{ perfil: { slug: string } }>();
      expect(depois?.perfil.slug, 'perfil do broker foi alterado').toBe('broker');
    });

    it('broker não consegue promover outro usuário', async () => {
      const broker = await clienteComo('broker');
      const juridicoId = await idDoUsuario('juridico');

      const { data: perfilAdmin } = await clienteServico()
        .from('perfis')
        .select('id')
        .eq('slug', 'admin')
        .single<{ id: string }>();

      await broker.from('usuarios').update({ perfil_id: perfilAdmin!.id }).eq('id', juridicoId);

      const { data: depois } = await clienteServico()
        .from('usuarios')
        .select('perfil:perfis(slug)')
        .eq('id', juridicoId)
        .single<{ perfil: { slug: string } }>();
      expect(depois?.perfil.slug, 'jurídico foi promovido por um broker').toBe('juridico');
    });
  });

  // ─── Último admin (migrations 018/019) ────────────────────────────────────

  // ─── Inventário: nenhuma barreira pode sumir em silêncio ──────────────────

  describe('inventário de garantias', () => {
    it('todas as barreiras de segurança seguem no lugar', async () => {
      // Nem toda garantia pode ser exercitada aqui: provar
      // `garantir_admin_remanescente` de verdade exigiria desativar admins num
      // banco compartilhado. Para essas, verificamos a PRESENÇA — o que pega o
      // modo de falha real, que é alguém dropar numa migration futura.
      const admin = await clienteComo('admin');
      const { data, error } = await admin.rpc('inventario_garantias');
      expect(error).toBeNull();

      const itens = data as unknown as {
        categoria: string;
        nome: string;
        existe: boolean;
      }[];
      expect(itens.length).toBeGreaterThan(15);

      const ausentes = itens.filter((i) => !i.existe).map((i) => `${i.categoria}:${i.nome}`);
      expect(ausentes, `garantias ausentes no banco: ${ausentes.join(', ')}`).toEqual([]);
    });
  });

  // ─── Consulta Judit paga (migration 018) ──────────────────────────────────

  describe('dd_judit_consultas', () => {
    it('jurídico não consegue forjar a autoria de uma consulta', async () => {
      // Na operação em que ele É o advogado: fora dela a migration 072 já
      // barra, e o teste passaria sem provar nada sobre a autoria.
      const numero = '9999999-99.2099.9.99.0003';
      const juridico = await clienteComo('juridico');
      const juridicoId = await idDoUsuario('juridico');
      const outroId = await idDoUsuario('gestao');
      const operacaoId = await criarOperacaoDeTeste(numero, 'autoria judit', {
        juridico_id: juridicoId,
        etapa_atual: 'due_diligence_juridica',
      });
      const consulta = {
        operacao_id: operacaoId,
        numero_processo: soDigitos(numero),
        tipo_consulta: 'processo',
        payload_bruto: { [MARCA_TESTE]: true },
        status: 'not_found',
      };

      const { error: emNomeProprio } = await juridico
        .from('dd_judit_consultas')
        .insert({ ...consulta, criado_por: juridicoId });
      expect(emNomeProprio, 'o advogado não registrou consulta na operação dele').toBeNull();

      const { error } = await juridico
        .from('dd_judit_consultas')
        .insert({ ...consulta, criado_por: outroId }); // atribuindo a consulta a outra pessoa
      expect(error, 'conseguiu gravar consulta em nome de outro usuário').toBeTruthy();
    });

    it('broker não consegue registrar consulta Judit', async () => {
      const broker = await clienteComo('broker');
      const brokerId = await idDoUsuario('broker');

      const { error } = await broker.from('dd_judit_consultas').insert({
        operacao_id: null,
        numero_processo: '00011073320175190001',
        tipo_consulta: 'processo',
        payload_bruto: { [MARCA_TESTE]: true },
        status: 'ok',
        criado_por: brokerId,
      });

      expect(error, 'broker gravou consulta Judit').toBeTruthy();
    });
  });

  // ─── Totais do pipeline (migration 023) ───────────────────────────────────

  describe('totais_pipeline()', () => {
    it('some por perfil: broker não enxerga o total do workspace', async () => {
      // Uma operação do admin que o broker não pode ver: sem ela os dois
      // totais dão zero e o teste não prova nada.
      await criarOperacaoDeTeste('9999999-99.2099.9.99.0001', 'totais');
      const admin = await clienteComo('admin');
      const broker = await clienteComo('broker');

      const { data: totalAdmin } = await admin.rpc('totais_pipeline');
      const { data: totalBroker } = await broker.rpc('totais_pipeline');

      const linhaAdmin = (totalAdmin as unknown as { abertas: number }[])?.[0];
      const linhaBroker = (totalBroker as unknown as { abertas: number }[])?.[0];

      expect(linhaAdmin, 'admin não recebeu totais').toBeTruthy();
      expect(linhaBroker, 'broker não recebeu totais').toBeTruthy();

      // Se a função virar SECURITY DEFINER, os dois números se igualam e a
      // soma do workspace vaza pro broker.
      expect(
        Number(linhaBroker!.abertas),
        'broker enxergou o mesmo total do admin — totais_pipeline() virou SECURITY DEFINER?',
      ).toBeLessThan(Number(linhaAdmin!.abertas));
    });
  });

  // ─── Integridade do CNJ (migration 025) ───────────────────────────────────

  describe('operacoes · CNJ', () => {
    it('recusa CNJ que não tem 20 dígitos', async () => {
      const admin = await clienteComo('admin');
      const adminId = await idDoUsuario('admin');
      const { error } = await admin
        .from('operacoes')
        .insert(operacaoValida('nao-e-um-cnj', 'lixo', adminId));

      expect(error, 'CNJ inválido foi aceito').toBeTruthy();
      // 23514 = check_violation. Se vier outro código, a linha foi barrada por
      // outra razão e este teste não está provando o que diz provar.
      expect(error!.code, `barrado por ${error!.code}: ${error!.message}`).toBe('23514');
    });

    it('recusa o mesmo processo em máscara diferente', async () => {
      const admin = await clienteComo('admin');
      const adminId = await idDoUsuario('admin');
      const original = '9999999-99.2099.9.99.0002';
      await criarOperacaoDeTeste(original, 'original');

      const mesmoCnjOutraMascara = original.replace(/\D/g, '');

      const { error } = await admin
        .from('operacoes')
        .insert(operacaoValida(mesmoCnjOutraMascara, 'duplicata', adminId));

      expect(error, 'duplicata de processo foi aceita').toBeTruthy();
      // 23505 = unique_violation. Com o índice normalizado dropado, o insert
      // passaria — é exatamente essa regressão que o teste precisa pegar.
      expect(error!.code, `barrado por ${error!.code}: ${error!.message}`).toBe('23505');
    });
  });

  // ─── Ente devedor (migration 025) ─────────────────────────────────────────

  describe('entes_devedores', () => {
    it('nem admin apaga ente devedor', async () => {
      const admin = await clienteComo('admin');
      const { data: ente } = await clienteServico()
        .from('entes_devedores')
        .select('id, nome')
        .limit(1)
        .single<{ id: string; nome: string }>();

      await admin.from('entes_devedores').delete().eq('id', ente!.id);

      const { data: aindaExiste } = await clienteServico()
        .from('entes_devedores')
        .select('id')
        .eq('id', ente!.id)
        .maybeSingle();
      expect(
        aindaExiste,
        `ente ${ente!.nome} foi apagado — o histórico das operações se perde`,
      ).toBeTruthy();
    });
  });

  // ─── Visibilidade do pipeline comercial (migration 015) ───────────────────

  describe('prospeccao_precatorios', () => {
    it('broker não consegue importar lote', async () => {
      const broker = await clienteComo('broker');
      const { error } = await broker.from('prospeccao_precatorios').insert({
        numero_processo: '99999999999999999999',
        tribunal: 'TRT19',
        fonte_lote: MARCA_TESTE,
      });
      expect(error, 'broker importou prospecção').toBeTruthy();
    });
  });

  // ─── Jurídico só no que é dele (migration 072) ────────────────────────────
  //
  // Os casos marcados com [072] dependem da migration 072 (aplicada em 23/12/2026). Os outros
  // passam antes e depois: provam que ela não tirou leitura de quem precisa.

  describe('jurídico só enxerga a operação em que é o advogado', () => {
    const TABELAS = [
      { tabela: 'operacoes', coluna: 'id' },
      { tabela: 'documentos', coluna: 'operacao_id' },
      { tabela: 'tarefas', coluna: 'operacao_id' },
      { tabela: 'autos_leituras', coluna: 'numero_processo' },
    ] as const;
    type Tabela = (typeof TABELAS)[number];

    const ids = { minha: '', deOutro: '', doBroker: '' };

    /** Quais das duas operações do jurídico este perfil lê, nesta tabela. */
    async function leDe(perfil: PerfilTeste, { tabela, coluna }: Tabela) {
      const chave =
        tabela === 'autos_leituras'
          ? { minha: soDigitos(CNJ_AUTOS.minha), deOutro: soDigitos(CNJ_AUTOS.deOutro) }
          : { minha: ids.minha, deOutro: ids.deOutro };
      const cliente = await clienteComo(perfil);
      const { data, error } = await cliente
        .from(tabela)
        .select(coluna)
        .in(coluna, [chave.minha, chave.deOutro])
        .returns<Record<string, string>[]>();
      expect(error, `${perfil} não consultou ${tabela}: ${error?.message}`).toBeNull();
      const lidas = (data ?? []).map((l) => l[coluna]);
      return { minha: lidas.includes(chave.minha), deOutro: lidas.includes(chave.deOutro) };
    }

    beforeAll(async () => {
      const servico = clienteServico();
      const juridicoId = await idDoUsuario('juridico');
      const adminId = await idDoUsuario('admin');
      const brokerId = await idDoUsuario('broker');

      ids.minha = await criarOperacaoDeTeste(CNJ_AUTOS.minha, 'jurídico: minha', {
        juridico_id: juridicoId,
        etapa_atual: 'due_diligence_juridica',
      });
      ids.deOutro = await criarOperacaoDeTeste(CNJ_AUTOS.deOutro, 'jurídico: de outro', {
        juridico_id: adminId,
        etapa_atual: 'due_diligence_juridica',
      });
      ids.doBroker = await criarOperacaoDeTeste('9999999-99.2099.9.99.0006', 'do broker', {
        dono_id: brokerId,
      });

      const pares = [
        { operacao_id: ids.minha, numero: CNJ_AUTOS.minha },
        { operacao_id: ids.deOutro, numero: CNJ_AUTOS.deOutro },
      ];
      const { error: erroDocs } = await servico.from('documentos').insert(
        pares.map((p) => ({
          operacao_id: p.operacao_id,
          tipo: 'rg',
          nome_original: `${MARCA_TESTE}.pdf`,
          storage_path: `${p.operacao_id}/${MARCA_TESTE}.pdf`, // só a linha, sem arquivo
        })),
      );
      if (erroDocs) throw new Error(`Não criei os documentos de teste: ${erroDocs.message}`);

      // Do broker de teste para ele mesmo: o gatilho do sino não avisa ninguém.
      const { error: erroTarefas } = await servico.from('tarefas').insert(
        pares.map((p) => ({
          operacao_id: p.operacao_id,
          titulo: `${MARCA_TESTE} tarefa`,
          criado_por_id: brokerId,
          destinatario_id: brokerId,
        })),
      );
      if (erroTarefas) throw new Error(`Não criei as tarefas de teste: ${erroTarefas.message}`);

      const { error: erroAutos } = await servico.from('autos_leituras').insert(
        pares.map((p) => ({
          numero_processo: soDigitos(p.numero),
          arquivos: [],
          status: 'erro',
          erro: MARCA_TESTE,
        })),
      );
      if (erroAutos) throw new Error(`Não criei os autos de teste: ${erroAutos.message}`);
    });

    it.each(TABELAS)('jurídico lê $tabela da operação dele', async (t) => {
      expect((await leDe('juridico', t)).minha).toBe(true);
    });

    it.each(TABELAS)('[072] jurídico não lê $tabela da operação de outro', async (t) => {
      expect((await leDe('juridico', t)).deOutro).toBe(false);
    });

    it.each(TABELAS)('gestão continua lendo $tabela de todas', async (t) => {
      expect(await leDe('gestao', t)).toEqual({ minha: true, deOutro: true });
    });

    it.each(TABELAS)('broker continua sem ler $tabela de operação que não é dele', async (t) => {
      expect(await leDe('broker', t)).toEqual({ minha: false, deOutro: false });
    });

    it('broker continua lendo a operação que é dele', async () => {
      const broker = await clienteComo('broker');
      const { data, error } = await broker.from('operacoes').select('id').eq('id', ids.doBroker);
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
    });

    it('[072] jurídico não lê o Banco; gestão e broker continuam lendo', async (ctx) => {
      // Só leitura: procura um processo que já existe, sem criar nenhum.
      const { data: alvo } = await clienteServico()
        .from('prospeccao_precatorios')
        .select('id')
        .limit(1)
        .maybeSingle<{ id: string }>();
      if (!alvo) return ctx.skip('Banco vazio: não dá para provar o bloqueio');

      const le = async (perfil: PerfilTeste) => {
        const cliente = await clienteComo(perfil);
        const { data, error } = await cliente
          .from('prospeccao_precatorios')
          .select('id')
          .eq('id', alvo.id);
        expect(error).toBeNull();
        return data?.length ?? 0;
      };
      expect(await le('gestao'), 'gestão deixou de ler o Banco').toBe(1);
      expect(await le('broker'), 'broker deixou de ler o Banco').toBe(1);
      expect(await le('juridico'), 'jurídico leu o Banco').toBe(0);
    });

    it('[072] jurídico não lê a triagem da IA; gestão continua, broker continua sem', async (ctx) => {
      const { data: alvo } = await clienteServico()
        .from('processo_triagens')
        .select('id')
        .limit(1)
        .maybeSingle<{ id: string }>();
      if (!alvo) return ctx.skip('Nenhuma triagem no banco: não dá para provar o bloqueio');

      const le = async (perfil: PerfilTeste) => {
        const cliente = await clienteComo(perfil);
        const { data, error } = await cliente
          .from('processo_triagens')
          .select('id')
          .eq('id', alvo.id);
        expect(error).toBeNull();
        return data?.length ?? 0;
      };
      expect(await le('gestao'), 'gestão deixou de ler a triagem').toBe(1);
      expect(await le('broker'), 'broker leu a triagem').toBe(0);
      expect(await le('juridico'), 'jurídico leu a triagem').toBe(0);
    });

    it('[072] jurídico não lê consulta Judit sem operação; gestão e broker continuam lendo', async () => {
      const { data: consulta, error } = await clienteServico()
        .from('dd_judit_consultas')
        .insert({
          operacao_id: null,
          numero_processo: soDigitos(CNJ_AUTOS.deOutro),
          tipo_consulta: 'processo',
          payload_bruto: { [MARCA_TESTE]: true },
          status: 'not_found',
          criado_por: await idDoUsuario('admin'),
        })
        .select('id')
        .single<{ id: string }>();
      if (error) throw new Error(`Não criei a consulta de teste: ${error.message}`);

      const le = async (perfil: PerfilTeste) => {
        const cliente = await clienteComo(perfil);
        const r = await cliente.from('dd_judit_consultas').select('id').eq('id', consulta.id);
        expect(r.error).toBeNull();
        return r.data?.length ?? 0;
      };
      expect(await le('gestao'), 'gestão deixou de ler a consulta').toBe(1);
      expect(await le('broker'), 'broker deixou de ler a consulta').toBe(1);
      expect(await le('juridico'), 'jurídico leu consulta sem operação').toBe(0);
    });

    it('[072] jurídico não registra consulta Judit fora da operação dele', async () => {
      const juridico = await clienteComo('juridico');
      const criado_por = await idDoUsuario('juridico');
      for (const operacao_id of [null, ids.deOutro]) {
        const { error } = await juridico.from('dd_judit_consultas').insert({
          operacao_id,
          numero_processo: soDigitos(CNJ_AUTOS.deOutro),
          tipo_consulta: 'processo',
          payload_bruto: { [MARCA_TESTE]: true },
          status: 'not_found',
          criado_por,
        });
        const onde = operacao_id ? 'na operação de outro' : 'sem operação';
        expect(error, `jurídico gravou consulta ${onde}`).toBeTruthy();
      }
    });
  });

  // Rede de segurança: nada acima deveria conseguir escrever, mas se alguma
  // barreira estiver quebrada o teste falha E o resíduo é removido.
  afterAll(limparTeste);
});
