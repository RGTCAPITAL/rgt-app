-- =============================================================================
-- 062 · Perfil Comercial (estagiários de vendas)
--
-- Por quê: na reunião de 03/12/2026 o Renato pediu que cada estagiário tenha a
-- própria pasta e não veja o Banco de processos ("meu estagiário não vai ter
-- acesso a isso"; "isso aqui é uma coisa minha"). O perfil mais próximo, o
-- Broker/Parceiro, vê e altera o Banco inteiro. Decisão do Mateo (07/12):
-- manter o Broker/Parceiro como está e criar um perfil novo, o Comercial.
--
-- O Comercial enxerga o mesmo que o Broker/Parceiro nos credores, conversas e
-- operações (só os seus), com uma diferença: NÃO vê o Banco de processos
-- (prospeccao_precatorios), nem as consultas Judit soltas que nasceram lá.
--
-- Todas as regras de acesso do banco listam os perfis que podem (nenhuma
-- libera "todos menos X"), então um perfil novo começa sem acesso a nada.
-- Aqui ele entra só onde o Broker/Parceiro já está, tirando o Banco.
-- =============================================================================

-- 1. Os perfis válidos -----------------------------------------------------------
ALTER TABLE public.perfis DROP CONSTRAINT perfis_slug_check;
ALTER TABLE public.perfis ADD CONSTRAINT perfis_slug_check
  CHECK (slug = ANY (ARRAY['admin', 'gestao', 'juridico', 'broker', 'comercial']));

INSERT INTO public.perfis (slug, nome, descricao, permissoes)
VALUES (
  'comercial',
  'Comercial',
  'Estagiário de vendas. Vê só a própria pasta de credores, as conversas e as operações dele. Não vê o Banco de processos.',
  '{"pode_esfera_municipal": false, "pode_gerenciar_perfis": false, "pode_convidar_usuarios": false}'
);

-- Tarefa pode ser mandada pra um perfil inteiro: o Comercial também.
ALTER TABLE public.tarefas DROP CONSTRAINT tarefas_destinatario_perfil_check;
ALTER TABLE public.tarefas ADD CONSTRAINT tarefas_destinatario_perfil_check
  CHECK (destinatario_perfil IS NULL
         OR destinatario_perfil = ANY (ARRAY['admin', 'gestao', 'juridico', 'broker', 'comercial']));

-- 2. Credores: só os da própria pasta ---------------------------------------------
ALTER POLICY leads_insert_broker ON public.leads
  WITH CHECK (get_user_role() = ANY (ARRAY['broker', 'comercial']) AND dono_id = auth.uid());
ALTER POLICY leads_select_broker_proprios ON public.leads
  USING (get_user_role() = ANY (ARRAY['broker', 'comercial']) AND dono_id = auth.uid());
ALTER POLICY leads_update_broker_proprios ON public.leads
  USING (get_user_role() = ANY (ARRAY['broker', 'comercial']) AND dono_id = auth.uid())
  WITH CHECK (get_user_role() = ANY (ARRAY['broker', 'comercial']) AND dono_id = auth.uid());

-- 3. Operações: só as que cadastrou ou de que é dono -------------------------------
ALTER POLICY operacoes_insert_broker ON public.operacoes
  WITH CHECK (get_user_role() = ANY (ARRAY['broker', 'comercial'])
              AND (broker_id = auth.uid() OR dono_id = auth.uid()));
ALTER POLICY operacoes_select_broker_proprias ON public.operacoes
  USING (get_user_role() = ANY (ARRAY['broker', 'comercial'])
         AND (broker_id = auth.uid() OR dono_id = auth.uid()));
ALTER POLICY operacoes_update_broker_proprias ON public.operacoes
  USING (get_user_role() = ANY (ARRAY['broker', 'comercial'])
         AND (broker_id = auth.uid() OR dono_id = auth.uid()))
  WITH CHECK (get_user_role() = ANY (ARRAY['broker', 'comercial'])
              AND (broker_id = auth.uid() OR dono_id = auth.uid()));

-- Dados do cedente (formulário da página "Ver documentos").
ALTER POLICY operacao_cedente_insert ON public.operacao_cedente
  WITH CHECK (EXISTS (SELECT 1 FROM operacoes o WHERE o.id = operacao_cedente.operacao_id)
              AND get_user_role() = ANY (ARRAY['admin', 'gestao', 'juridico', 'broker', 'comercial']));
ALTER POLICY operacao_cedente_update ON public.operacao_cedente
  USING (EXISTS (SELECT 1 FROM operacoes o WHERE o.id = operacao_cedente.operacao_id)
         AND get_user_role() = ANY (ARRAY['admin', 'gestao', 'juridico', 'broker', 'comercial']));

-- Parecer fiscal (certidões + Serasa) quem junta é o estagiário da operação.
ALTER POLICY pareceres_insert ON public.pareceres
  WITH CHECK (
    autor_id = auth.uid()
    AND EXISTS (SELECT 1 FROM operacoes o WHERE o.id = pareceres.operacao_id)
    AND (
      (tipo = 'juridico' AND get_user_role() = ANY (ARRAY['juridico', 'admin']))
      OR (tipo = 'fiscal' AND get_user_role() = ANY (ARRAY['admin', 'gestao', 'broker', 'comercial', 'juridico']))
      OR (tipo = 'investimento' AND get_user_role() = 'admin')
    )
  );

-- 4. Conversas do WhatsApp: só as dos credores da própria pasta ---------------------
ALTER POLICY whatsapp_conversas_select_broker_proprias ON public.whatsapp_conversas
  USING (get_user_role() = ANY (ARRAY['broker', 'comercial'])
         AND lead_id IN (SELECT leads.id FROM leads WHERE leads.dono_id = auth.uid()));
ALTER POLICY whatsapp_conversas_update_broker_proprias ON public.whatsapp_conversas
  USING (get_user_role() = ANY (ARRAY['broker', 'comercial'])
         AND lead_id IN (SELECT leads.id FROM leads WHERE leads.dono_id = auth.uid()));

ALTER POLICY whatsapp_mensagens_select_broker_proprias ON public.whatsapp_mensagens
  USING (get_user_role() = ANY (ARRAY['broker', 'comercial'])
         AND conversa_id IN (SELECT c.id FROM whatsapp_conversas c JOIN leads l ON l.id = c.lead_id
                              WHERE l.dono_id = auth.uid()));
ALTER POLICY whatsapp_mensagens_insert_humano ON public.whatsapp_mensagens
  WITH CHECK (
    autor = 'humano' AND direcao = 'saida' AND autor_id = auth.uid()
    AND wa_message_id IS NULL AND lead_id IS NULL
    AND (
      get_user_role() = ANY (ARRAY['admin', 'gestao'])
      OR (get_user_role() = ANY (ARRAY['broker', 'comercial'])
          AND conversa_id IN (SELECT c.id FROM whatsapp_conversas c JOIN leads l ON l.id = c.lead_id
                               WHERE l.dono_id = auth.uid()))
    )
  );

-- "Não quero mais contato": qualquer um da linha de frente registra.
ALTER POLICY whatsapp_optout_insert_equipe ON public.whatsapp_optout
  WITH CHECK (get_user_role() = ANY (ARRAY['admin', 'gestao', 'broker', 'comercial']));

-- De fora de propósito: prospeccao_precatorios (Banco de processos) e as
-- consultas Judit sem operação (dd_judit_select). O Comercial não lê nem altera.
