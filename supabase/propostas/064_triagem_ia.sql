-- =============================================================================
-- 064 · Análise da IA em cada processo do Banco
--
-- PROPOSTA: ainda NÃO aplicada. Depois do ok do Mateo, aplicar e mover para
-- supabase/migrations/ com o timestamp real da aplicação.
--
-- Por quê: a IA lê as publicações de um processo e decide se vale a pena um
-- estagiário ligar. A decisão precisa ficar guardada com o motivo e as provas,
-- pra a equipe conferir, e com o custo, pra existir um limite de gasto por dia.
--
-- Só cria uma tabela nova. Não altera nem apaga nada que já existe.
-- Cada análise é uma linha: reler um processo não apaga a leitura anterior.
-- =============================================================================

CREATE TABLE public.processo_triagens (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prospeccao_id  uuid NOT NULL REFERENCES public.prospeccao_precatorios(id) ON DELETE CASCADE,
  -- Nulo quando a leitura falhou: a linha fica mesmo assim, porque custou.
  decisao        text CHECK (decisao IN ('BOM', 'DESCARTAR', 'ACOMPANHAR', 'CONFERIR')),
  -- Motivo, provas, dúvidas e pendências (formato em lib/triagem/schema.ts).
  resultado      jsonb,
  erro           text,
  modelo         text NOT NULL,
  custo_usd      numeric(10,5) NOT NULL DEFAULT 0 CHECK (custo_usd >= 0),
  criado_por     uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT processo_triagens_decisao_ou_erro CHECK (
    (decisao IS NOT NULL AND resultado IS NOT NULL) OR erro IS NOT NULL
  )
);

CREATE INDEX processo_triagens_processo_idx
  ON public.processo_triagens (prospeccao_id, created_at DESC);
-- Soma do gasto do dia.
CREATE INDEX processo_triagens_dia_idx ON public.processo_triagens (created_at);

COMMENT ON TABLE public.processo_triagens IS
  'Cada leitura que a IA de triagem fez de um processo do Banco. A mais nova é a que vale.';

ALTER TABLE public.processo_triagens ENABLE ROW LEVEL SECURITY;

-- Broker/Parceiro é de fora e o Comercial não vê o Banco: nenhum dos dois lê.
CREATE POLICY processo_triagens_select ON public.processo_triagens
  FOR SELECT TO authenticated
  USING (public.get_user_role() IN ('admin', 'gestao', 'juridico'));

-- Sem policy de escrita: só o servidor grava, depois de conferir o perfil.
REVOKE ALL ON public.processo_triagens FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.processo_triagens FROM authenticated;
