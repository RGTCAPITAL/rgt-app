-- =============================================================================
-- 054_fluxo_pos_aceite.sql
--
-- Depois do aceite, a operação passa de mão em mão (reunião com o Renato,
-- 03/12/2026): "quando eu aceito sai do meu estagiário e vai pro meu jurídico
-- (...) e aí se aprovado volta pro estagiário com um documento de aprovação".
-- Plano completo: RGT-OS, processes/fluxo-pos-aceite.md.
--
-- O que este arquivo cria:
--   1. pareceres: a decisão de cada análise (jurídica, fiscal, investimento),
--      com texto, PDF e autor. Não se edita nem se apaga: é prova de quem
--      aprovou o quê e quando.
--   2. operacoes.juridico_id: o advogado que analisa a operação. O estagiário
--      é o dono (dono_id); a análise de investimento é do admin.
--   3. Tipos de documento que as etapas novas pedem.
--
-- O número 054 estava reservado à visibilidade entre brokers (pendente);
-- aquela passa a ser a 055.
-- =============================================================================

-- 1. Tipos de documento novos -------------------------------------------------
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'documento_conjuge';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'comprovante_bancario';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'parecer_juridico';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'certidao_trabalhista';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'serasa';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'parecer_investimento';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'escritura_cessao';
ALTER TYPE tipo_documento ADD VALUE IF NOT EXISTS 'comprovante_pagamento';

-- 2. Advogado da operação ------------------------------------------------------
ALTER TABLE public.operacoes
  ADD COLUMN juridico_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.operacoes.juridico_id IS
  'Advogado que faz a DD jurídica. Recebe a operação quando o credor aceita a proposta.';

-- 3. Pareceres -----------------------------------------------------------------
CREATE TABLE public.pareceres (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  operacao_id   uuid        NOT NULL REFERENCES public.operacoes(id) ON DELETE CASCADE,
  tipo          text        NOT NULL CHECK (tipo IN ('juridico', 'fiscal', 'investimento')),
  decisao       text        NOT NULL CHECK (decisao IN ('aprovado', 'reprovado')),
  texto         text        NOT NULL CHECK (char_length(trim(texto)) > 0),
  documento_id  uuid        REFERENCES public.documentos(id) ON DELETE SET NULL,
  autor_id      uuid        NOT NULL DEFAULT auth.uid() REFERENCES public.usuarios(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.pareceres IS
  'Decisões das análises da operação (jurídica, fiscal, investimento). Append-only: nunca se edita nem apaga.';

CREATE INDEX idx_pareceres_operacao ON public.pareceres (operacao_id, tipo, created_at DESC);

ALTER TABLE public.pareceres ENABLE ROW LEVEL SECURITY;

-- Vê quem vê a operação (a RLS de operacoes já filtra).
CREATE POLICY pareceres_select ON public.pareceres FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.operacoes o WHERE o.id = pareceres.operacao_id));

-- Cada parecer tem dono: jurídico (advogado ou admin), fiscal (quem toca a
-- operação), investimento (só admin, que é o Renato).
CREATE POLICY pareceres_insert ON public.pareceres FOR INSERT TO authenticated
  WITH CHECK (
    autor_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.operacoes o WHERE o.id = pareceres.operacao_id)
    AND (
      (tipo = 'juridico' AND get_user_role() IN ('juridico', 'admin'))
      OR (tipo = 'fiscal' AND get_user_role() IN ('admin', 'gestao', 'broker', 'juridico'))
      OR (tipo = 'investimento' AND get_user_role() = 'admin')
    )
  );
-- Sem UPDATE e sem DELETE: parecer dado é prova.
