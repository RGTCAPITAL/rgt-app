-- =============================================================================
-- 051_data_expedicao_oficio.sql
--
-- A correção do precatório não corre igual o tempo todo. Entre a inscrição do
-- precatório no orçamento e o fim do ano em que ele deve ser pago (o "período
-- de graça" do art. 100 §5º da Constituição), só vale a correção monetária,
-- sem juros de mora (Súmula Vinculante 17; Res. CNJ 303/2019, art. 21-A §5º;
-- Prov. CNJ 207/2025, art. 3º §3º).
--
-- Pra saber quando esse período começa, a conta precisa da data em que o
-- ofício requisitório foi expedido. O campo `data_autuacao` que já existe é
-- outra coisa: a autuação do PROCESSO originário (no ofício de teste,
-- 14/05/2019), anos antes do precatório.
--
-- Sem esta data a precificação corre sem o período de graça, que é o lado de
-- valor MAIOR, e a tela avisa. Conferido em 03/12/2026 contra a Lajedo: num
-- precatório estadual da LOA 2027, aplicar o período de graça é o que deixa a
-- conta a 0,08% da deles.
--
-- Coluna opcional: operações antigas ficam vazias e continuam funcionando.
-- O número 051 estava reservado à visibilidade entre brokers (decisão ainda
-- pendente); aquela passa a ser a 052.
-- =============================================================================

ALTER TABLE public.operacoes
  ADD COLUMN data_expedicao_oficio date;

COMMENT ON COLUMN public.operacoes.data_expedicao_oficio IS
  'Data de expedição do ofício requisitório. Marca o início do período de graça (art. 100 §5º CF), em que não correm juros de mora.';
