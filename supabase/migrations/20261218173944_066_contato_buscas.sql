-- =============================================================================
-- 066 · Cada busca de contato do credor (Credilink)
--
-- Por quê: o estagiário só liga se tiver o telefone certo. A busca custa por
-- consulta, então cada uma fica guardada: quem pediu, se foi pelo CPF ou pelo
-- nome (pelo nome a Credilink erra metade das vezes), se achou, e os contatos
-- já organizados na ordem de ligação. A resposta crua da Credilink NÃO é
-- guardada (LGPD): só o que a equipe usa.
--
-- Só cria uma tabela nova. Não altera nem apaga nada que já existe.
-- =============================================================================

CREATE TABLE public.contato_buscas (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Um dos dois: credor do CRM (botão) ou processo do Banco (leitura automática).
  lead_id        uuid REFERENCES public.leads(id) ON DELETE CASCADE,
  prospeccao_id  uuid REFERENCES public.prospeccao_precatorios(id) ON DELETE CASCADE,
  fonte          text NOT NULL CHECK (fonte IN ('credilink', 'directdata')),
  busca_por      text NOT NULL CHECK (busca_por IN ('cpf', 'nome', 'nome_telefone')),
  -- De onde veio o CPF usado: 'cadastro', 'diario', 'judit', 'credilink_nome'.
  cpf_origem     text,
  encontrado     boolean NOT NULL,
  motivo         text,
  -- Contatos consolidados (formato ContatoConsolidado em lib/contato/tipos.ts).
  resultado      jsonb,
  erro           text,
  custo_brl      numeric(10,2) NOT NULL DEFAULT 0 CHECK (custo_brl >= 0),
  ms             integer,
  criado_por     uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contato_buscas_alvo CHECK (lead_id IS NOT NULL OR prospeccao_id IS NOT NULL)
);

CREATE INDEX contato_buscas_lead_idx ON public.contato_buscas (lead_id, created_at DESC);
CREATE INDEX contato_buscas_processo_idx ON public.contato_buscas (prospeccao_id, created_at DESC);
CREATE INDEX contato_buscas_dia_idx ON public.contato_buscas (created_at);

COMMENT ON TABLE public.contato_buscas IS
  'Cada busca de contato de um credor (Credilink). A mais nova é a que vale.';

ALTER TABLE public.contato_buscas ENABLE ROW LEVEL SECURITY;

-- Broker/Parceiro é de fora: não lê. Comercial lê (é quem liga).
CREATE POLICY contato_buscas_select ON public.contato_buscas
  FOR SELECT TO authenticated
  USING (public.get_user_role() IN ('admin', 'gestao', 'juridico', 'comercial'));

-- Sem policy de escrita: só o servidor grava, depois de conferir o perfil.
REVOKE ALL ON public.contato_buscas FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.contato_buscas FROM authenticated;
