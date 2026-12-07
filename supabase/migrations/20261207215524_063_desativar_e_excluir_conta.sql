-- =============================================================================
-- 063 · Conta desativada perde o acesso de verdade + Excluir conta
--
-- Por quê (07/12/2026): o Mateo desativou a conta de teste e ela continuou lá,
-- o que ele quer manter, mas pediu um botão pra excluir de vez. Ao olhar,
-- apareceu um furo: "Desativar" só marcava usuarios.ativo = false. Todas as
-- regras de acesso perguntam o perfil via get_user_role(), que ignorava o
-- ativo, então quem foi desativado e sabia a senha continuava vendo tudo o
-- que o perfil dele via. Só algumas ações (exigirPerfil) barravam.
--
-- 1. get_user_role() passa a devolver NULL pra conta desativada. Como toda
--    regra lista os perfis que podem, NULL = sem acesso a nada.
-- 2. A lista de "não quero mais contato" (telefones) deixa de abrir pra
--    qualquer sessão e passa a exigir conta ativa.
-- 3. Excluir conta: só admin, só conta já desativada, nunca a própria. Apaga
--    login e cadastro (e as notificações, em cascata); credores da pasta voltam
--    pra "Sem dono" com motivo "Conta excluída". Recusa se a conta já deixou
--    registro que é prova (histórico de credor, mensagem ou disparo de
--    WhatsApp, operação, passo de operação, parecer): esses ficam travados de
--    propósito (migrations 061 e anteriores) e não podem perder o autor.
--    Tudo numa transação: se algo barrar, nada muda.
-- =============================================================================

-- 1. Perfil só de conta ativa --------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_user_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.slug
  FROM usuarios u
  JOIN perfis p ON p.id = u.perfil_id
  WHERE u.id = auth.uid()
    AND u.ativo
$function$;

-- 2. Telefones de quem pediu pra não ser contatado: só equipe ativa -------------
ALTER POLICY whatsapp_optout_select_autenticado ON public.whatsapp_optout
  USING (get_user_role() IS NOT NULL);

-- 3. Excluir conta --------------------------------------------------------------

-- O que a conta tem, pra janela de confirmação mostrar antes de excluir.
CREATE OR REPLACE FUNCTION public.resumo_exclusao_usuario(p_usuario uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF coalesce(get_user_role(), '') <> 'admin' THEN
    RAISE EXCEPTION 'Só admin exclui conta' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN jsonb_build_object(
    -- Vão pra "Sem dono".
    'credores',  (SELECT count(*) FROM leads WHERE dono_id = p_usuario),
    -- Impedem a exclusão (são prova de quem fez o quê).
    'historico', (SELECT count(*) FROM lead_atividades WHERE autor_id = p_usuario),
    'mensagens', (SELECT count(*) FROM whatsapp_mensagens WHERE autor_id = p_usuario),
    'disparos',  (SELECT count(*) FROM whatsapp_conversas WHERE disparado_por_id = p_usuario),
    'operacoes', (SELECT count(*) FROM operacoes
                   WHERE p_usuario IN (dono_id, broker_id, preco_proposto_por)),
    'passos',    (SELECT count(*) FROM etapas_operacao WHERE autorizado_por_id = p_usuario),
    'pareceres', (SELECT count(*) FROM pareceres WHERE autor_id = p_usuario)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.excluir_usuario(p_usuario uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_resumo jsonb;
  v_credores integer;
BEGIN
  IF coalesce(get_user_role(), '') <> 'admin' THEN
    RAISE EXCEPTION 'Só admin exclui conta' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_usuario = auth.uid() THEN
    RAISE EXCEPTION 'Você não pode excluir a própria conta' USING ERRCODE = 'check_violation';
  END IF;
  -- Trava a linha: ninguém reativa a conta no meio da exclusão.
  PERFORM 1 FROM usuarios WHERE id = p_usuario AND NOT ativo FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Desative a conta antes de excluir' USING ERRCODE = 'check_violation';
  END IF;

  v_resumo := resumo_exclusao_usuario(p_usuario);
  IF (v_resumo->>'historico')::int + (v_resumo->>'mensagens')::int
     + (v_resumo->>'disparos')::int + (v_resumo->>'operacoes')::int
     + (v_resumo->>'passos')::int + (v_resumo->>'pareceres')::int > 0 THEN
    RAISE EXCEPTION 'Essa conta já tem registros de trabalho e não pode ser excluída'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Credores da pasta: voltam pra "Sem dono", com o motivo no histórico
  -- (lead_travar_dono exige motivo pra tirar dono; lead_registrar_atividade
  -- grava quem tirou e por quê).
  PERFORM set_config('rgt.motivo_dono', 'Conta excluída', true);
  UPDATE leads SET dono_id = NULL WHERE dono_id = p_usuario;
  GET DIAGNOSTICS v_credores = ROW_COUNT;

  -- Apaga o login; o cadastro (usuarios) e as notificações vão em cascata, e
  -- os demais vínculos (tarefas, documentos, comentários...) ficam sem autor.
  DELETE FROM auth.users WHERE id = p_usuario;

  RETURN v_credores;
END;
$function$;

REVOKE ALL ON FUNCTION public.resumo_exclusao_usuario(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.excluir_usuario(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resumo_exclusao_usuario(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.excluir_usuario(uuid) TO authenticated;
