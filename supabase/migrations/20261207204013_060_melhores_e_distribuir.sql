-- =============================================================================
-- 060 · Banco de processos: "Melhores primeiro" e distribuir pra equipe
--
-- Por quê: pedido do Renato na reunião de 03/12/2026. A gestão escolhe os
-- melhores processos e manda pros estagiários ("hoje eu tenho 16 pessoas").
--
-- 1. nota_processo(): nota de 0 a 100 de cada processo, calculada no banco
--    porque são ~10 mil linhas e o Supabase não ordena por conta feita no app.
--    O PostgREST enxerga a função como uma coluna a mais da tabela
--    ("computed field"): dá pra pedir e ordenar por ela.
--    Os pesos são os mesmos de lib/prospeccao/nota.ts (que explica a nota na
--    tela). Mudou um, muda o outro.
--
-- 2. leads.distribuido_em / distribuido_por / distribuido_para: quando, quem
--    distribuiu e pra que dia (hoje ou amanhã). Base do "Hoje você tem N".
--
-- 3. distribuir_processos(): cria os credores no CRM de uma vez, cada um na
--    pasta de quem vai trabalhar, e marca o processo como "Foi pro CRM".
--    Tudo ou nada: se um processo já tinha ido pro CRM (outra pessoa
--    distribuiu ao mesmo tempo), nada é criado.
--
-- SECURITY INVOKER nas duas funções: a RLS de quem chama continua valendo.
-- =============================================================================

-- 1. Nota ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.nota_processo(p public.prospeccao_precatorios)
RETURNS smallint
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT CASE
    -- Alerta grave (vendido, fundo, pago, penhorado): nota 0, vai pro fim.
    WHEN p.red_flags && ARRAY['1','1a','1b','1c','2','3a','4','8'] THEN 0
    ELSE greatest(0, least(100,
        (CASE WHEN 'X1' = ANY(p.red_flags) OR p.tipo_requisicao = 'Precatório' THEN 25 ELSE 0 END)
      + (CASE WHEN nullif(trim(p.cedente_nome_provavel), '') IS NOT NULL THEN 20 ELSE 0 END)
      + (CASE p.esfera WHEN 'Federal' THEN 15 WHEN 'Estadual' THEN 10 ELSE 0 END)
      + (CASE WHEN p.valor_face >= 100000 THEN 15 WHEN p.valor_face >= 50000 THEN 5 ELSE 0 END)
      + (CASE WHEN p.vencimento_ano <= extract(year FROM current_date)::int + 1 THEN 10
              WHEN p.vencimento_ano  = extract(year FROM current_date)::int + 2 THEN 5 ELSE 0 END)
      + (CASE WHEN '9' = ANY(p.red_flags) THEN 5 ELSE 0 END)
      + (CASE WHEN nullif(trim(p.advogado_nome), '') IS NOT NULL THEN 5 ELSE 0 END)
      - (CASE WHEN '10' = ANY(p.red_flags) THEN 10 ELSE 0 END)
      - (CASE WHEN '5'  = ANY(p.red_flags) THEN 10 ELSE 0 END)
      - (CASE WHEN '6'  = ANY(p.red_flags) THEN 10 ELSE 0 END)
      - (CASE WHEN '7'  = ANY(p.red_flags) THEN 5 ELSE 0 END)
      - (CASE WHEN 'X4' = ANY(p.red_flags) AND NOT 'X1' = ANY(p.red_flags) THEN 5 ELSE 0 END)
    ))
  END::smallint;
$$;

COMMENT ON FUNCTION public.nota_processo(public.prospeccao_precatorios) IS
  'Nota 0-100 do processo pra "Melhores primeiro" no Banco de processos. Pesos espelhados em lib/prospeccao/nota.ts.';

REVOKE EXECUTE ON FUNCTION public.nota_processo(public.prospeccao_precatorios) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nota_processo(public.prospeccao_precatorios) TO authenticated;

-- 2. Colunas da distribuição no credor ----------------------------------------
ALTER TABLE public.leads
  ADD COLUMN distribuido_em   timestamptz,
  ADD COLUMN distribuido_por  uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  ADD COLUMN distribuido_para date;

COMMENT ON COLUMN public.leads.distribuido_em IS 'Quando a gestão mandou este credor pra pasta do dono (Banco de processos → Distribuir).';
COMMENT ON COLUMN public.leads.distribuido_por IS 'Quem distribuiu.';
COMMENT ON COLUMN public.leads.distribuido_para IS 'Dia em que o credor entra no "Hoje você tem N" do dono (hoje ou amanhã).';

-- 3. Distribuir ---------------------------------------------------------------
-- p_ids[i] vai pra p_donos[i]. Quem divide (igual ou tudo pra uma pessoa) é a
-- tela; aqui só confere e grava.
CREATE OR REPLACE FUNCTION public.distribuir_processos(
  p_ids   uuid[],
  p_donos uuid[],
  p_dia   date DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_hoje      date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_dia       date := coalesce(p_dia, v_hoje);
  v_qtd       integer := coalesce(cardinality(p_ids), 0);
  v_achados   integer;
  v_fora      integer;
  v_sem_nome  integer;
  v_par       record;
  v_lead_id   uuid;
BEGIN
  IF coalesce(get_user_role(), '') NOT IN ('admin', 'gestao') THEN
    RAISE EXCEPTION 'Só a gestão distribui processos' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_qtd = 0 THEN
    RAISE EXCEPTION 'Nenhum processo selecionado' USING ERRCODE = 'check_violation';
  END IF;
  IF v_qtd <> coalesce(cardinality(p_donos), 0) THEN
    RAISE EXCEPTION 'Cada processo precisa de um dono' USING ERRCODE = 'check_violation';
  END IF;
  IF v_qtd > 500 THEN
    RAISE EXCEPTION 'No máximo 500 processos por vez' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT count(DISTINCT x) FROM unnest(p_ids) x) <> v_qtd THEN
    RAISE EXCEPTION 'Processo repetido na seleção' USING ERRCODE = 'check_violation';
  END IF;
  IF v_dia < v_hoje OR v_dia > v_hoje + 7 THEN
    RAISE EXCEPTION 'Dia inválido: escolha entre hoje e os próximos 7 dias' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(p_donos) d
    WHERE NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.id = d AND u.ativo)
  ) THEN
    RAISE EXCEPTION 'Funcionário inexistente ou desativado' USING ERRCODE = 'check_violation';
  END IF;

  -- Trava as linhas: duas pessoas distribuindo ao mesmo tempo serializam, e a
  -- segunda enxerga o status já alterado pela primeira.
  PERFORM 1 FROM prospeccao_precatorios WHERE id = ANY(p_ids) FOR UPDATE;

  SELECT count(*),
         count(*) FILTER (WHERE status IN ('lead_criado', 'descartado')),
         count(*) FILTER (WHERE nullif(trim(cedente_nome_provavel), '') IS NULL)
    INTO v_achados, v_fora, v_sem_nome
    FROM prospeccao_precatorios
   WHERE id = ANY(p_ids);

  IF v_achados <> v_qtd THEN
    RAISE EXCEPTION 'Processo não encontrado ou sem permissão' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_fora > 0 THEN
    RAISE EXCEPTION '% processo(s) já foram pro CRM ou foram descartados. Atualize a página.', v_fora
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_sem_nome > 0 THEN
    RAISE EXCEPTION '% processo(s) sem nome do credor: não dá pra criar o credor no CRM.', v_sem_nome
      USING ERRCODE = 'check_violation';
  END IF;

  FOR v_par IN
    SELECT t.id, t.dono FROM unnest(p_ids, p_donos) WITH ORDINALITY AS t(id, dono, ord) ORDER BY t.ord
  LOOP
    INSERT INTO leads (
      nome, cpf_cnpj, origem, status, dono_id,
      numero_processo, valor_processo, ente_devedor, fonte_referencia, data_captura,
      distribuido_em, distribuido_por, distribuido_para
    )
    SELECT trim(p.cedente_nome_provavel), p.cedente_cpf_provavel, 'lista_processual', 'novo', v_par.dono,
           p.numero_processo, p.valor_face, p.ente_devedor_nome, format('Banco de processos %s', p.tribunal), now(),
           now(), auth.uid(), v_dia
      FROM prospeccao_precatorios p
     WHERE p.id = v_par.id
    RETURNING id INTO v_lead_id;

    UPDATE prospeccao_precatorios
       SET status = 'lead_criado',
           lead_id = v_lead_id,
           responsavel_id = v_par.dono
     WHERE id = v_par.id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Sem permissão para atualizar o processo' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END LOOP;

  RETURN v_qtd;
END;
$$;

COMMENT ON FUNCTION public.distribuir_processos(uuid[], uuid[], date) IS
  'Banco de processos → Distribuir: cria os credores no CRM (etapa Novo) na pasta de cada dono, tudo ou nada.';

REVOKE EXECUTE ON FUNCTION public.distribuir_processos(uuid[], uuid[], date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.distribuir_processos(uuid[], uuid[], date) TO authenticated;
