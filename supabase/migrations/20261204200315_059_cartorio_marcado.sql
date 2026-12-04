-- =============================================================================
-- 059 · Cartório marcado na operação
--
-- Por quê: na reunião de 03/12/2026 o Renato pediu que a etapa Cartório seja
-- "marcar": dia e hora, qual cartório e onde. Até aqui a etapa só pedia a
-- escritura de cessão anexada. A data também vira o prazo da tarefa do dono.
-- Só colunas novas, vazias; nada existente muda.
-- =============================================================================

ALTER TABLE public.operacoes
  ADD COLUMN cartorio_em       timestamptz,
  ADD COLUMN cartorio_nome     text,
  ADD COLUMN cartorio_endereco text;

COMMENT ON COLUMN public.operacoes.cartorio_em IS
  'Dia e hora marcados no cartório para assinar a escritura de cessão.';
COMMENT ON COLUMN public.operacoes.cartorio_nome IS
  'Qual cartório (ex.: 2º Tabelionato de Notas de Maceió).';
COMMENT ON COLUMN public.operacoes.cartorio_endereco IS
  'Endereço do cartório, opcional.';
