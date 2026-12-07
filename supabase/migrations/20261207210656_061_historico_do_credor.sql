-- =============================================================================
-- 061 · Histórico do credor e dono travado
--
-- Por quê: pedido do Renato na reunião de 03/12/2026.
--   - "você consegue saber o clique que o funcionário deu": registrar o que
--     cada um fez com cada credor, com hora.
--   - "preciso deixar cadastrado qual é o lead dele pra ninguém pegar": a
--     comissão do estagiário (R$ 600 + 5%) depende do dono do credor.
--
-- O que entra:
-- 1. lead_atividades: histórico de cada credor. Ninguém edita nem apaga (só
--    some junto se o próprio credor for apagado, o que só admin faz).
-- 2. Registro automático pelo banco, por qualquer caminho (tela, Distribuir,
--    robô do WhatsApp, regras): recebeu, mudou de etapa, trocou de dono,
--    achou/trocou telefone ou e-mail, mudou o valor da proposta.
-- 3. "Abriu": a tela chama registrar_abertura_lead() ao abrir o credor; conta
--    uma vez por pessoa por dia.
-- 4. Dono travado: só admin e gestão trocam; trocar de quem já tinha dono
--    exige motivo (trocar_dono_lead). O sistema (robô, sem usuário) segue livre.
-- 5. resumo_atividade_dia(): por pessoa, quantos abriu, mensagens e mudanças de
--    etapa no dia, e a hora do último movimento. Vai no cartão de cada pasta.
--
-- Mensagens de WhatsApp e retornos (tarefas) já são gravados nas tabelas
-- deles; a linha do tempo da tela junta tudo, sem copiar.
-- =============================================================================

-- 1. Tabela ---------------------------------------------------------------------
CREATE TABLE public.lead_atividades (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id    uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  tipo       text NOT NULL CHECK (tipo IN ('recebeu', 'abriu', 'etapa', 'dono', 'dados')),
  -- Quem fez. Nulo = o sistema (robô do WhatsApp, regras automáticas).
  autor_id   uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  de         text,
  para       text,
  detalhe    text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX lead_atividades_lead_idx  ON public.lead_atividades (lead_id, created_at DESC);
CREATE INDEX lead_atividades_autor_idx ON public.lead_atividades (autor_id, created_at DESC);

COMMENT ON TABLE public.lead_atividades IS
  'Histórico de cada credor (o que cada funcionário fez e quando). Imutável; escrito só pelo banco.';
COMMENT ON COLUMN public.lead_atividades.tipo IS
  'recebeu | abriu | etapa (de/para = status) | dono (de/para = id do usuário; detalhe = motivo) | dados (detalhe = telefone/email/proposta)';

ALTER TABLE public.lead_atividades ENABLE ROW LEVEL SECURITY;

-- Lê quem enxerga o credor: admin e gestão todos; o resto só os da própria pasta.
CREATE POLICY lead_atividades_select ON public.lead_atividades
  FOR SELECT TO authenticated
  USING (
    get_user_role() IN ('admin', 'gestao')
    OR EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_atividades.lead_id AND l.dono_id = auth.uid())
  );
-- Sem policy de INSERT/UPDATE/DELETE: pela API ninguém escreve. Quem grava são
-- as funções abaixo (SECURITY DEFINER).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.lead_atividades FROM anon, authenticated;

-- Imutável até pra quem tem acesso direto ao banco: não edita, e só apaga
-- quando o credor já não existe (o ON DELETE CASCADE de quando o admin apaga
-- um credor).
CREATE OR REPLACE FUNCTION public.lead_atividades_imutavel()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'O histórico do credor não pode ser editado' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM leads WHERE id = OLD.lead_id) THEN
    RAISE EXCEPTION 'O histórico do credor não pode ser apagado' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER lead_atividades_imutavel
  BEFORE UPDATE OR DELETE ON public.lead_atividades
  FOR EACH ROW EXECUTE FUNCTION public.lead_atividades_imutavel();

-- 2. Registro automático ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lead_registrar_atividade()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_autor uuid := auth.uid();
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO lead_atividades (lead_id, tipo, autor_id, para, detalhe)
    VALUES (
      NEW.id, 'recebeu', coalesce(NEW.distribuido_por, v_autor), NEW.dono_id::text,
      CASE WHEN NEW.distribuido_em IS NOT NULL THEN 'distribuido' ELSE NEW.origem::text END
    );
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO lead_atividades (lead_id, tipo, autor_id, de, para, detalhe)
    VALUES (NEW.id, 'etapa', v_autor, OLD.status::text, NEW.status::text,
            CASE WHEN NEW.status = 'perdido' THEN NEW.motivo_perda END);
  END IF;

  IF NEW.dono_id IS DISTINCT FROM OLD.dono_id THEN
    INSERT INTO lead_atividades (lead_id, tipo, autor_id, de, para, detalhe)
    VALUES (NEW.id, 'dono', v_autor, OLD.dono_id::text, NEW.dono_id::text,
            nullif(trim(current_setting('rgt.motivo_dono', true)), ''));
  END IF;

  IF NEW.telefone IS DISTINCT FROM OLD.telefone THEN
    INSERT INTO lead_atividades (lead_id, tipo, autor_id, de, para, detalhe)
    VALUES (NEW.id, 'dados', v_autor, OLD.telefone, NEW.telefone, 'telefone');
  END IF;

  IF NEW.email IS DISTINCT FROM OLD.email THEN
    INSERT INTO lead_atividades (lead_id, tipo, autor_id, de, para, detalhe)
    VALUES (NEW.id, 'dados', v_autor, OLD.email, NEW.email, 'email');
  END IF;

  IF NEW.valor_proposta_indicativa IS DISTINCT FROM OLD.valor_proposta_indicativa THEN
    INSERT INTO lead_atividades (lead_id, tipo, autor_id, de, para, detalhe)
    VALUES (NEW.id, 'dados', v_autor, OLD.valor_proposta_indicativa::text,
            NEW.valor_proposta_indicativa::text, 'proposta');
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER leads_registrar_atividade_ins
  AFTER INSERT ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.lead_registrar_atividade();

CREATE TRIGGER leads_registrar_atividade_upd
  AFTER UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.lead_registrar_atividade();

-- Os credores que já existiam ganham só o "recebeu", com a data de criação:
-- o que aconteceu antes ninguém registrou.
INSERT INTO public.lead_atividades (lead_id, tipo, para, detalhe, created_at)
SELECT id, 'recebeu', dono_id::text, 'antes_do_historico', created_at FROM public.leads;

-- 3. "Abriu" ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.registrar_abertura_lead(p_lead uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inicio_dia timestamptz :=
    date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
BEGIN
  IF auth.uid() IS NULL THEN RETURN; END IF;
  -- Só registra quem enxerga o credor (mesma regra da RLS de leads).
  IF NOT (
    coalesce(get_user_role(), '') IN ('admin', 'gestao')
    OR EXISTS (SELECT 1 FROM leads WHERE id = p_lead AND dono_id = auth.uid())
  ) THEN
    RETURN;
  END IF;
  -- Uma vez por pessoa por dia: abrir dez vezes o mesmo credor não é trabalho a mais.
  IF EXISTS (
    SELECT 1 FROM lead_atividades
     WHERE lead_id = p_lead AND autor_id = auth.uid() AND tipo = 'abriu' AND created_at >= v_inicio_dia
  ) THEN
    RETURN;
  END IF;
  INSERT INTO lead_atividades (lead_id, tipo, autor_id) VALUES (p_lead, 'abriu', auth.uid());
END;
$$;

REVOKE EXECUTE ON FUNCTION public.registrar_abertura_lead(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_abertura_lead(uuid) TO authenticated;

-- 4. Dono travado ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lead_travar_dono()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- auth.uid() nulo = o sistema (robô do WhatsApp, regras): segue livre.
  IF NEW.dono_id IS DISTINCT FROM OLD.dono_id AND auth.uid() IS NOT NULL THEN
    IF coalesce(get_user_role(), '') NOT IN ('admin', 'gestao') THEN
      RAISE EXCEPTION 'Só a gestão troca o dono do credor' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF OLD.dono_id IS NOT NULL AND nullif(trim(current_setting('rgt.motivo_dono', true)), '') IS NULL THEN
      RAISE EXCEPTION 'Diga o motivo pra trocar o dono do credor (a comissão depende do dono)'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER leads_travar_dono
  BEFORE UPDATE OF dono_id ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.lead_travar_dono();

-- Trocar o dono com motivo: o motivo vale só dentro desta chamada e vai pro
-- histórico pela função de registro.
CREATE OR REPLACE FUNCTION public.trocar_dono_lead(p_lead uuid, p_dono uuid, p_motivo text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF coalesce(get_user_role(), '') NOT IN ('admin', 'gestao') THEN
    RAISE EXCEPTION 'Só a gestão troca o dono do credor' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_dono IS NOT NULL AND NOT EXISTS (SELECT 1 FROM usuarios WHERE id = p_dono AND ativo) THEN
    RAISE EXCEPTION 'Funcionário inexistente ou desativado' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM set_config('rgt.motivo_dono', coalesce(trim(p_motivo), ''), true);
  UPDATE leads SET dono_id = p_dono WHERE id = p_lead;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Credor não encontrado ou sem permissão' USING ERRCODE = 'no_data_found';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.trocar_dono_lead(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trocar_dono_lead(uuid, uuid, text) TO authenticated;

-- 5. Resumo do dia por pessoa -----------------------------------------------------
-- { "<id do usuário>": { "abertos": 12, "mensagens": 5, "etapas": 3, "ultimo": "<hora>" } }
-- SECURITY INVOKER: admin e gestão veem todos; o resto, só o que a RLS deixa.
CREATE OR REPLACE FUNCTION public.resumo_atividade_dia(p_dia date DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH janela AS (
    SELECT (coalesce(p_dia, (now() AT TIME ZONE 'America/Sao_Paulo')::date)::timestamp
             AT TIME ZONE 'America/Sao_Paulo') AS t0
  ),
  eventos AS (
    SELECT a.autor_id, a.tipo, a.lead_id, a.created_at
      FROM lead_atividades a, janela j
     WHERE a.autor_id IS NOT NULL AND a.created_at >= j.t0 AND a.created_at < j.t0 + interval '1 day'
    UNION ALL
    SELECT m.autor_id, 'mensagem', m.lead_id, m.created_at
      FROM whatsapp_mensagens m, janela j
     WHERE m.autor_id IS NOT NULL AND m.direcao = 'saida'
       AND m.created_at >= j.t0 AND m.created_at < j.t0 + interval '1 day'
  )
  SELECT coalesce(jsonb_object_agg(autor_id, resumo), '{}'::jsonb)
    FROM (
      SELECT autor_id, jsonb_build_object(
               'abertos',   count(DISTINCT lead_id) FILTER (WHERE tipo = 'abriu'),
               'mensagens', count(*) FILTER (WHERE tipo = 'mensagem'),
               'etapas',    count(*) FILTER (WHERE tipo = 'etapa'),
               'ultimo',    max(created_at)
             ) AS resumo
        FROM eventos
       GROUP BY autor_id
    ) x;
$$;

REVOKE EXECUTE ON FUNCTION public.resumo_atividade_dia(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resumo_atividade_dia(date) TO authenticated;
