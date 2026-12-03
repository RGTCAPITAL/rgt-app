-- =============================================================================
-- 053_orgao_da_previdencia.sql
--
-- O desconto de previdência do servidor tem dono diferente conforme quem
-- paga: servidor federal desconta PSS (União); servidor do Estado de Alagoas
-- desconta para a Alagoas Previdência. O ofício do TJAL diz qual é
-- ("Órgão Previdência Social: ALAGOAS PREVIDENCIA"), e na reunião de
-- 03/12/2026 o Renato procurou "AL Previdência" na tela e só achou "PSS".
--
-- A conta não muda (o percentual continua em pss_pct / pss_valor); esta
-- coluna guarda o NOME do órgão como o ofício traz, pra tela e a proposta
-- chamarem o desconto pelo nome certo. Opcional: sem ela, a tela usa "PSS"
-- no federal e "Previdência" no resto.
--
-- O número 053 estava reservado à visibilidade entre brokers (ainda
-- pendente); aquela passa a ser a 054.
-- =============================================================================

ALTER TABLE public.operacoes
  ADD COLUMN previdencia_orgao text;

COMMENT ON COLUMN public.operacoes.previdencia_orgao IS
  'Órgão que recebe o desconto previdenciário do servidor, como o ofício traz (ex.: ALAGOAS PREVIDENCIA). Só rótulo; o valor fica em pss_pct/pss_valor.';
